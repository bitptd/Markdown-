import { Extension } from "@tiptap/core";
import Table from "@tiptap/extension-table";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import type { Node as PMNode } from "@tiptap/pm/model";
import { TextSelection, type EditorState } from "@tiptap/pm/state";
import {
  CellSelection,
  TableMap,
  cellAround,
  isInTable,
  goToNextCell,
  selectedRect,
} from "@tiptap/pm/tables";
import type {
  EditorView,
  NodeView,
  ViewMutationRecord,
} from "@tiptap/pm/view";

let tableUidCounter = 0;

export type ColAlignValue = "left" | "center" | "right" | null;
export type ColAlignMap = Record<string, "left" | "center" | "right">;

const MIN_COL_WIDTH_PX = 36;
const RESIZE_HIT_TOLERANCE_PX = 6;

function parseColAlignsAttr(raw: string | null): ColAlignMap {
  if (!raw) return {};
  const map: ColAlignMap = {};
  const parts = raw.split(",");
  for (let i = 0; i < parts.length; i++) {
    const v = parts[i].trim().toLowerCase();
    if (v === "left" || v === "center" || v === "right") {
      map[String(i)] = v;
    }
  }
  return map;
}

function serializeColAlignsAttr(map: ColAlignMap | null | undefined): string {
  if (!map) return "";
  const indices = Object.keys(map)
    .map((k) => Number(k))
    .filter((n) => Number.isInteger(n) && n >= 0);
  if (indices.length === 0) return "";
  const maxIdx = Math.max(...indices);
  const arr: string[] = [];
  for (let i = 0; i <= maxIdx; i++) {
    arr.push(map[String(i)] || "");
  }
  return arr.join(",");
}

function parseColWidthsAttr(raw: string | null): number[] | null {
  if (!raw) return null;
  const parts = raw
    .split(",")
    .map((s) => Math.round(Number(s.trim())))
    .filter((n) => Number.isFinite(n) && n >= MIN_COL_WIDTH_PX);
  return parts.length > 0 ? parts : null;
}

function serializeColWidthsAttr(widths: number[] | null | undefined): string {
  if (!Array.isArray(widths) || widths.length === 0) return "";
  return widths
    .map((w) => Math.max(MIN_COL_WIDTH_PX, Math.round(Number(w) || 80)))
    .join(",");
}

function getTableColumnCount(node: PMNode): number {
  const firstRow = node.firstChild;
  if (!firstRow) return 0;
  let cols = 0;
  for (let i = 0; i < firstRow.childCount; i++) {
    cols += Number(firstRow.child(i).attrs.colspan) || 1;
  }
  return cols;
}

interface BorderHit {
  /** 0 = leftmost outer edge (resizes col 0); 1..colCount = right edge of col (borderIdx - 1) */
  borderIdx: number;
  xInWrapper: number;
}

/**
 * Custom O(1) Table NodeView:
 * - Zero horizontal overflow by default (auto-wraps cleanly inside page width)
 * - Fixes horizontal scrollbar drag jumping back to table start (stops wrapper mousedown propagation)
 * - Supports dragging ANY vertical border line — including leftmost & rightmost outer edges — to resize columns
 * - Preserves custom column widths seamlessly when applying whole-table Left / Center / Right alignment
 * - Renders O(1) scoped CSS column text alignment for instant 2,000+ row table alignment
 */
class AlignedTableView implements NodeView {
  node: PMNode;
  view: EditorView;
  getPos: () => number | undefined;

  dom: HTMLDivElement;
  table: HTMLTableElement;
  colgroup: HTMLTableColElement;
  contentDOM: HTMLTableSectionElement;

  private uid: string;
  private styleEl: HTMLStyleElement | null = null;
  private guideEl: HTMLDivElement;
  private hoverHit: BorderHit | null = null;
  private isDragging = false;

  constructor(
    node: PMNode,
    view: EditorView,
    getPos: () => number | undefined
  ) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    this.uid = `tbl-${++tableUidCounter}`;

    this.dom = document.createElement("div");
    this.dom.className = "tableWrapper";
    this.dom.setAttribute("data-tbl-uid", this.uid);

    this.table = document.createElement("table");
    this.colgroup = document.createElement("colgroup") as unknown as HTMLTableColElement;
    this.contentDOM = document.createElement("tbody");
    this.table.appendChild(this.colgroup);
    this.table.appendChild(this.contentDOM);
    this.dom.appendChild(this.table);

    this.guideEl = document.createElement("div");
    this.guideEl.className = "table-col-resize-guide";
    this.dom.appendChild(this.guideEl);

    this.syncTableAlign(node);
    this.syncColAligns(node);
    this.syncColWidths(node);

    this.dom.addEventListener("mousedown", this.handleWrapperMouseDown);
    this.dom.addEventListener("mousemove", this.handleMouseMove);
    this.dom.addEventListener("mouseleave", this.handleMouseLeave);
  }

  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.syncTableAlign(node);
    this.syncColAligns(node);
    if (!this.isDragging) {
      this.syncColWidths(node);
    }
    return true;
  }

  destroy(): void {
    this.dom.removeEventListener("mousedown", this.handleWrapperMouseDown);
    this.dom.removeEventListener("mousemove", this.handleMouseMove);
    this.dom.removeEventListener("mouseleave", this.handleMouseLeave);
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    if (mutation.type === "selection") return false;
    if (
      mutation.target === this.dom ||
      mutation.target === this.table ||
      mutation.target === this.colgroup ||
      mutation.target === this.guideEl ||
      this.colgroup.contains(mutation.target as Node) ||
      (this.styleEl &&
        (mutation.target === this.styleEl ||
          this.styleEl.contains(mutation.target as Node)))
    ) {
      return true;
    }
    return false;
  }

  private syncTableAlign(node: PMNode) {
    const align = String(node.attrs.tableAlign || "").toLowerCase();
    if (align === "left" || align === "center" || align === "right") {
      this.dom.setAttribute("data-table-align", align);
      this.table.setAttribute("data-table-align", align);
    } else {
      this.dom.removeAttribute("data-table-align");
      this.table.removeAttribute("data-table-align");
    }
  }

  private syncColWidths(node: PMNode) {
    const colCount = getTableColumnCount(node);
    const rawWidths = node.attrs.colWidths as number[] | null;

    if (!Array.isArray(rawWidths) || rawWidths.length === 0 || colCount <= 0) {
      this.table.removeAttribute("data-has-colwidths");
      this.table.style.width = "";
      this.table.style.minWidth = "";
      this.table.style.tableLayout = "";
      while (this.colgroup.firstChild) {
        this.colgroup.removeChild(this.colgroup.firstChild);
      }
      return;
    }

    const normalized: number[] = [];
    for (let i = 0; i < colCount; i++) {
      const w = rawWidths[i];
      normalized.push(
        typeof w === "number" && Number.isFinite(w) && w >= MIN_COL_WIDTH_PX
          ? Math.round(w)
          : 120
      );
    }
    this.applyDomColWidths(normalized);
  }

  private applyDomColWidths(widths: number[]) {
    this.table.setAttribute("data-has-colwidths", "true");
    let total = 0;
    let nextDOM = this.colgroup.firstChild as HTMLElement | null;

    for (let i = 0; i < widths.length; i++) {
      const w = Math.max(MIN_COL_WIDTH_PX, Math.round(widths[i]));
      total += w;
      const cssW = `${w}px`;
      if (!nextDOM) {
        const col = document.createElement("col");
        col.style.width = cssW;
        this.colgroup.appendChild(col);
      } else {
        if (nextDOM.style.width !== cssW) {
          nextDOM.style.width = cssW;
        }
        nextDOM = nextDOM.nextSibling as HTMLElement | null;
      }
    }
    while (nextDOM) {
      const after = nextDOM.nextSibling as HTMLElement | null;
      nextDOM.remove();
      nextDOM = after;
    }

    this.table.style.tableLayout = "fixed";
    this.table.style.width = `${total}px`;
    this.table.style.minWidth = `${total}px`;
  }

  private measureCurrentColWidths(): number[] {
    const firstRow = this.contentDOM.querySelector("tr");
    if (!firstRow) return [];
    const widths: number[] = [];
    Array.from(firstRow.children).forEach((el) => {
      const cell = el as HTMLElement;
      const colspan = Math.max(1, Number(cell.getAttribute("colspan")) || 1);
      const rectW = cell.getBoundingClientRect().width;
      const perCol = Math.max(MIN_COL_WIDTH_PX, Math.round(rectW / colspan));
      for (let i = 0; i < colspan; i++) {
        widths.push(perCol);
      }
    });
    return widths;
  }

  private detectBorderHit(clientX: number, clientY: number): BorderHit | null {
    const tableRect = this.table.getBoundingClientRect();
    if (
      clientY < tableRect.top - 2 ||
      clientY > tableRect.bottom + 2 ||
      clientX < tableRect.left - RESIZE_HIT_TOLERANCE_PX ||
      clientX > tableRect.right + RESIZE_HIT_TOLERANCE_PX
    ) {
      return null;
    }

    const firstRow = this.contentDOM.querySelector("tr");
    if (!firstRow) return null;
    const cells = Array.from(firstRow.children) as HTMLElement[];
    if (cells.length === 0) return null;

    const wrapperRect = this.dom.getBoundingClientRect();

    // Check leftmost outer border (borderIdx = 0 -> resizes col 0!)
    const firstRect = cells[0].getBoundingClientRect();
    if (Math.abs(clientX - firstRect.left) <= RESIZE_HIT_TOLERANCE_PX) {
      return {
        borderIdx: 0,
        xInWrapper: firstRect.left - wrapperRect.left + this.dom.scrollLeft,
      };
    }

    // Check every column's right border (1 .. colCount, including rightmost outer border!)
    let colCursor = 0;
    for (let i = 0; i < cells.length; i++) {
      const colspan = Math.max(
        1,
        Number(cells[i].getAttribute("colspan")) || 1
      );
      colCursor += colspan;
      const rect = cells[i].getBoundingClientRect();
      if (Math.abs(clientX - rect.right) <= RESIZE_HIT_TOLERANCE_PX) {
        return {
          borderIdx: colCursor,
          xInWrapper: rect.right - wrapperRect.left + this.dom.scrollLeft,
        };
      }
    }

    return null;
  }

  private showGuide(xInWrapper: number, dragging: boolean) {
    const tableRect = this.table.getBoundingClientRect();
    const clampedX = Math.max(
      1,
      Math.min(Math.max(1, this.dom.scrollWidth - 2), Math.round(xInWrapper))
    );
    this.guideEl.style.display = "block";
    this.guideEl.style.left = `${clampedX}px`;
    this.guideEl.style.height = `${Math.round(tableRect.height)}px`;
    this.guideEl.classList.toggle("is-dragging", dragging);
  }

  private hideGuide() {
    this.guideEl.style.display = "none";
    this.guideEl.classList.remove("is-dragging");
    this.dom.style.cursor = "";
  }

  private handleMouseMove = (e: MouseEvent) => {
    if (this.isDragging || !this.view.editable) return;
    const hit = this.detectBorderHit(e.clientX, e.clientY);
    this.hoverHit = hit;
    if (hit) {
      this.dom.style.cursor = "col-resize";
      this.showGuide(hit.xInWrapper, false);
    } else {
      this.hideGuide();
    }
  };

  private handleMouseLeave = () => {
    if (this.isDragging) return;
    this.hoverHit = null;
    this.hideGuide();
  };

  private handleWrapperMouseDown = (e: MouseEvent) => {
    // 1. Prevent clicking/dragging the horizontal scrollbar on .tableWrapper from jumping
    //    ProseMirror's cursor back to the top-left of the table!
    if (e.target === this.dom) {
      const hit = this.view.editable
        ? this.detectBorderHit(e.clientX, e.clientY)
        : null;
      if (!hit) {
        e.stopPropagation();
        return;
      }
    }

    if (e.button !== 0 || !this.view.editable) return;

    const hit = this.hoverHit || this.detectBorderHit(e.clientX, e.clientY);
    if (!hit) return;

    const startWidths = this.measureCurrentColWidths();
    if (startWidths.length === 0) return;

    e.preventDefault();
    e.stopPropagation();

    this.isDragging = true;
    const startX = e.clientX;
    const borderIdx = hit.borderIdx;
    let latestWidths = [...startWidths];
    this.showGuide(hit.xInWrapper, true);
    document.body.style.cursor = "col-resize";

    const updateGuideFromLiveBorder = () => {
      const firstRow = this.contentDOM.querySelector("tr");
      if (!firstRow) return;
      const cells = Array.from(firstRow.children) as HTMLElement[];
      const wrapperRect = this.dom.getBoundingClientRect();
      if (borderIdx === 0 && cells[0]) {
        const r = cells[0].getBoundingClientRect();
        this.showGuide(r.left - wrapperRect.left + this.dom.scrollLeft, true);
      } else {
        let colCursor = 0;
        for (const c of cells) {
          colCursor += Math.max(1, Number(c.getAttribute("colspan")) || 1);
          if (colCursor >= borderIdx) {
            const r = c.getBoundingClientRect();
            this.showGuide(
              r.right - wrapperRect.left + this.dom.scrollLeft,
              true
            );
            break;
          }
        }
      }
    };

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      const next = [...startWidths];
      if (borderIdx === 0) {
        // Dragging leftmost outer edge: drag left widens col 0, drag right narrows col 0
        next[0] = Math.max(MIN_COL_WIDTH_PX, Math.round(startWidths[0] - dx));
      } else {
        const targetCol = Math.min(next.length - 1, borderIdx - 1);
        next[targetCol] = Math.max(
          MIN_COL_WIDTH_PX,
          Math.round(startWidths[targetCol] + dx)
        );
      }
      latestWidths = next;
      this.applyDomColWidths(next);
      updateGuideFromLiveBorder();
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      this.isDragging = false;
      document.body.style.cursor = "";
      this.hideGuide();

      // Commit column widths in ONE O(1) ProseMirror transaction on the table node!
      const pos = this.getPos();
      if (typeof pos === "number") {
        const currentNode = this.view.state.doc.nodeAt(pos);
        if (currentNode && currentNode.type === this.node.type) {
          const tr = this.view.state.tr.setNodeMarkup(pos, undefined, {
            ...currentNode.attrs,
            colWidths: latestWidths,
          });
          this.view.dispatch(tr);
        }
      }
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  /**
   * O(1) column alignment rendering: updates a tiny scoped <style> rule per aligned column
   * without touching a single <tr> or <td> DOM node (instant even on 2,000+ row tables!).
   */
  private syncColAligns(node: PMNode) {
    const colAligns = (node.attrs.colAligns || {}) as ColAlignMap;
    const entries = Object.entries(colAligns).filter(
      ([, v]) => v === "left" || v === "center" || v === "right"
    );

    if (entries.length === 0) {
      if (this.styleEl) {
        this.styleEl.remove();
        this.styleEl = null;
      }
      return;
    }

    const css = entries
      .map(([colStr, align]) => {
        const nth = Number(colStr) + 1;
        return `.tiptap-editor-root .tableWrapper[data-tbl-uid="${this.uid}"] > table > tbody > tr > :nth-child(${nth}):not([data-align]) { text-align: ${align}; }`;
      })
      .join("\n");

    if (!this.styleEl) {
      this.styleEl = document.createElement("style");
      this.dom.insertBefore(this.styleEl, this.table);
    }
    if (this.styleEl.textContent !== css) {
      this.styleEl.textContent = css;
    }
  }
}

export const TableAligned = Table.extend({
  addOptions() {
    return {
      ...this.parent?.(),
      // Use our own O(1) all-border AlignedTableView resizer instead of prosemirror-tables' columnResizing
      resizable: false,
    };
  },

  addNodeView() {
    return ({ node, view, getPos }) =>
      new AlignedTableView(node, view, getPos as () => number | undefined);
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      tableAlign: {
        default: null,
        parseHTML: (el) => {
          const v = (
            el.getAttribute("data-table-align") ||
            el.getAttribute("align") ||
            ""
          ).toLowerCase();
          return v === "left" || v === "center" || v === "right" ? v : null;
        },
        renderHTML: (attrs) =>
          attrs.tableAlign ? { "data-table-align": attrs.tableAlign } : {},
      },
      colAligns: {
        default: {},
        parseHTML: (el) =>
          parseColAlignsAttr(el.getAttribute("data-col-aligns")),
        renderHTML: (attrs) => {
          const serialized = serializeColAlignsAttr(
            attrs.colAligns as ColAlignMap
          );
          return serialized ? { "data-col-aligns": serialized } : {};
        },
      },
      colWidths: {
        default: null,
        parseHTML: (el) =>
          parseColWidthsAttr(el.getAttribute("data-col-widths")),
        renderHTML: (attrs) => {
          const serialized = serializeColWidthsAttr(
            attrs.colWidths as number[] | null
          );
          return serialized ? { "data-col-widths": serialized } : {};
        },
      },
    };
  },
});

export const TableCellAligned = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      textAlign: {
        default: null,
        parseHTML: (el) =>
          el.style.textAlign ||
          el.getAttribute("data-align") ||
          el.getAttribute("align") ||
          null,
        renderHTML: (attrs) =>
          attrs.textAlign
            ? {
                style: `text-align: ${attrs.textAlign}`,
                "data-align": attrs.textAlign,
              }
            : {},
      },
    };
  },
});

export const TableHeaderAligned = TableHeader.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      textAlign: {
        default: null,
        parseHTML: (el) =>
          el.style.textAlign ||
          el.getAttribute("data-align") ||
          el.getAttribute("align") ||
          null,
        renderHTML: (attrs) =>
          attrs.textAlign
            ? {
                style: `text-align: ${attrs.textAlign}`,
                "data-align": attrs.textAlign,
              }
            : {},
      },
    };
  },
});

interface CellLocation {
  table: ReturnType<typeof selectedRect>["table"];
  tableStart: number;
  tablePos: number;
  tableEnd: number;
  map: TableMap;
  row: number;
  col: number;
  cellPos: number;
  cellNode: ReturnType<typeof cellAround> extends infer R
    ? R extends { nodeAfter: infer N }
      ? NonNullable<N>
      : never
    : never;
}

function getCellLocation(state: EditorState): CellLocation | null {
  if (!isInTable(state)) return null;
  const $cell = cellAround(state.selection.$from);
  if (!$cell || !$cell.nodeAfter) return null;

  // cellAround($from) points inside tableRow right before tableCell,
  // so walk upward from $cell.depth to locate the enclosing "table" node at any nesting depth.
  let tableDepth = -1;
  for (let d = $cell.depth; d >= 0; d--) {
    if ($cell.node(d).type.name === "table") {
      tableDepth = d;
      break;
    }
  }
  if (tableDepth < 0) return null;
  const table = $cell.node(tableDepth);

  const tableStart = $cell.start(tableDepth);
  const tablePos = $cell.before(tableDepth);
  const tableEnd = $cell.after(tableDepth);
  const map = TableMap.get(table);
  const relCellPos = $cell.pos - tableStart;
  const rect = map.findCell(relCellPos);

  return {
    table,
    tableStart,
    tablePos,
    tableEnd,
    map,
    row: rect.top,
    col: rect.left,
    cellPos: $cell.pos,
    cellNode: $cell.nodeAfter as CellLocation["cellNode"],
  };
}

function focusCellAt(
  view: EditorView,
  tableStart: number,
  map: TableMap,
  row: number,
  col: number,
  toEnd = true
): boolean {
  const clampedRow = Math.min(Math.max(0, row), map.height - 1);
  const clampedCol = Math.min(Math.max(0, col), map.width - 1);
  const cellOffset = map.map[clampedRow * map.width + clampedCol];
  if (cellOffset === undefined) return false;

  const cellPos = tableStart + cellOffset;
  const cellNode = view.state.doc.nodeAt(cellPos);
  if (!cellNode) return false;

  const targetPos = toEnd
    ? Math.max(cellPos + 1, cellPos + cellNode.nodeSize - 1)
    : cellPos + 1;
  const $target = view.state.doc.resolve(
    Math.min(targetPos, view.state.doc.content.size)
  );
  const sel = TextSelection.near($target, toEnd ? -1 : 1);
  view.dispatch(view.state.tr.setSelection(sel).scrollIntoView());
  return true;
}

function exitTableBefore(view: EditorView, tablePos: number): boolean {
  const { state } = view;
  const tr = state.tr;
  if (tablePos > 0) {
    const $before = state.doc.resolve(tablePos);
    const sel = TextSelection.near($before, -1);
    if (sel.from < tablePos) {
      view.dispatch(tr.setSelection(sel).scrollIntoView());
      return true;
    }
  }
  const p = state.schema.nodes.paragraph?.create();
  if (!p) return false;
  tr.insert(tablePos, p);
  tr.setSelection(TextSelection.create(tr.doc, tablePos + 1));
  view.dispatch(tr.scrollIntoView());
  return true;
}

function exitTableAfter(view: EditorView, tableEnd: number): boolean {
  const { state } = view;
  const tr = state.tr;
  if (tableEnd < state.doc.content.size) {
    const $after = state.doc.resolve(tableEnd);
    const sel = TextSelection.near($after, 1);
    if (sel.from >= tableEnd) {
      view.dispatch(tr.setSelection(sel).scrollIntoView());
      return true;
    }
  }
  const p = state.schema.nodes.paragraph?.create();
  if (!p) return false;
  tr.insert(tableEnd, p);
  tr.setSelection(TextSelection.create(tr.doc, tableEnd + 1));
  view.dispatch(tr.scrollIntoView());
  return true;
}

function isAtCellStart(state: EditorState, loc: CellLocation): boolean {
  const { selection } = state;
  if (!selection.empty) return false;
  const $from = selection.$from;
  // First textblock inside the cell and offset 0
  return $from.parentOffset === 0 && $from.pos <= loc.cellPos + 2;
}

function isAtCellEnd(state: EditorState, loc: CellLocation): boolean {
  const { selection } = state;
  if (!selection.empty) return false;
  const $from = selection.$from;
  const cellEnd = loc.cellPos + loc.cellNode.nodeSize;
  return (
    $from.parentOffset === $from.parent.content.size &&
    $from.pos >= cellEnd - 2
  );
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    tableExcelNavigation: {
      setTableAlign: (align: "left" | "center" | "right" | null) => ReturnType;
      resetTableColWidths: () => ReturnType;
      setCellTextAlign: (align: "left" | "center" | "right" | null) => ReturnType;
      setColumnTextAlign: (align: "left" | "center" | "right" | null) => ReturnType;
    };
  }
}

/**
 * Excel-like keyboard navigation, whole-table alignment, & cell/column text alignment inside TipTap tables:
 * - Enter: move to cell directly below (adds a new row if on last row)
 * - Shift+Enter: insert line break (<br>) inside current cell
 * - Tab / Shift+Tab: move right / left across cells
 * - ArrowUp / ArrowDown / ArrowLeft / ArrowRight: move between cells & smoothly exit table at boundaries
 */
export const TableExcelNavigation = Extension.create({
  name: "tableExcelNavigation",
  priority: 1000,

  addCommands() {
    return {
      setTableAlign:
        (align) =>
        ({ state, tr, dispatch }) => {
          const loc = getCellLocation(state);
          if (!loc) return false;
          if (dispatch) {
            tr.setNodeMarkup(loc.tablePos, undefined, {
              ...loc.table.attrs,
              tableAlign: align,
            });
            dispatch(tr);
          }
          return true;
        },

      resetTableColWidths:
        () =>
        ({ state, tr, dispatch }) => {
          const loc = getCellLocation(state);
          if (!loc) return false;
          if (dispatch) {
            tr.setNodeMarkup(loc.tablePos, undefined, {
              ...loc.table.attrs,
              colWidths: null,
            });
            dispatch(tr);
          }
          return true;
        },

      setCellTextAlign:
        (align) =>
        ({ state, tr, dispatch }) => {
          if (!isInTable(state)) return false;

          if (state.selection instanceof CellSelection) {
            if (dispatch) {
              state.selection.forEachCell((node, pos) => {
                tr.setNodeMarkup(pos, undefined, {
                  ...node.attrs,
                  textAlign: align,
                });
              });
              dispatch(tr);
            }
            return true;
          }

          const loc = getCellLocation(state);
          if (!loc) return false;
          if (dispatch) {
            tr.setNodeMarkup(loc.cellPos, undefined, {
              ...loc.cellNode.attrs,
              textAlign: align,
            });
            dispatch(tr);
          }
          return true;
        },

      setColumnTextAlign:
        (align) =>
        ({ state, tr, dispatch }) => {
          if (!isInTable(state)) return false;

          let tableNode: PMNode | null = null;
          let tablePos = -1;
          let tableStart = 0;
          let map: TableMap | null = null;
          let colStart = 0;
          let colEnd = 0;

          try {
            const rect = selectedRect(state);
            tableNode = rect.table;
            tableStart = rect.tableStart;
            tablePos = rect.tableStart - 1;
            map = rect.map;
            colStart = rect.left;
            colEnd = rect.right;
          } catch {
            const loc = getCellLocation(state);
            if (!loc) return false;
            tableNode = loc.table;
            tableStart = loc.tableStart;
            tablePos = loc.tablePos;
            map = loc.map;
            colStart = loc.col;
            colEnd = loc.col + 1;
          }

          if (!tableNode || tablePos < 0 || !map) return false;

          if (dispatch) {
            // O(1) column alignment: update table.attrs.colAligns once!
            const nextColAligns: ColAlignMap = {
              ...((tableNode.attrs.colAligns || {}) as ColAlignMap),
            };
            for (let c = colStart; c < colEnd; c++) {
              if (align) {
                nextColAligns[String(c)] = align;
              } else {
                delete nextColAligns[String(c)];
              }
            }
            tr.setNodeMarkup(tablePos, undefined, {
              ...tableNode.attrs,
              colAligns: nextColAligns,
            });

            // Only clear explicit per-cell overrides if any exist (typically 0 cells, so zero extra node updates!)
            const seen = new Set<number>();
            for (let c = colStart; c < colEnd; c++) {
              for (let r = 0; r < map.height; r++) {
                const offset = map.map[r * map.width + c];
                if (offset === undefined || seen.has(offset)) continue;
                seen.add(offset);
                const absPos = tableStart + offset;
                const cellNode = state.doc.nodeAt(absPos);
                if (cellNode && cellNode.attrs.textAlign) {
                  tr.setNodeMarkup(absPos, undefined, {
                    ...cellNode.attrs,
                    textAlign: null,
                  });
                }
              }
            }

            dispatch(tr);
          }
          return true;
        },
    };
  },

  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const loc = getCellLocation(editor.state);
        if (!loc) return false;

        if (loc.row < loc.map.height - 1) {
          return focusCellAt(
            editor.view,
            loc.tableStart,
            loc.map,
            loc.row + 1,
            loc.col,
            true
          );
        }

        // Last row -> append a new row below and jump to same column!
        const targetCol = loc.col;
        const targetRow = loc.row + 1;
        if (editor.commands.addRowAfter()) {
          const nextLoc = getCellLocation(editor.state);
          if (nextLoc) {
            focusCellAt(
              editor.view,
              nextLoc.tableStart,
              nextLoc.map,
              targetRow,
              targetCol,
              false
            );
          }
          return true;
        }
        return false;
      },

      "Shift-Enter": ({ editor }) => {
        if (!isInTable(editor.state)) return false;
        return editor.commands.setHardBreak();
      },

      Tab: ({ editor }) => {
        if (!isInTable(editor.state)) return false;
        if (goToNextCell(1)(editor.state, editor.view.dispatch)) {
          return true;
        }
        // At very last cell of table -> add a new row and move to its first cell
        const loc = getCellLocation(editor.state);
        if (loc && editor.commands.addRowAfter()) {
          const nextLoc = getCellLocation(editor.state);
          if (nextLoc) {
            focusCellAt(
              editor.view,
              nextLoc.tableStart,
              nextLoc.map,
              loc.row + 1,
              0,
              false
            );
          }
          return true;
        }
        return false;
      },

      "Shift-Tab": ({ editor }) => {
        if (!isInTable(editor.state)) return false;
        return goToNextCell(-1)(editor.state, editor.view.dispatch);
      },

      ArrowUp: ({ editor }) => {
        const loc = getCellLocation(editor.state);
        if (!loc) return false;
        if (!editor.view.endOfTextblock("up")) return false;

        if (loc.row === 0) {
          return exitTableBefore(editor.view, loc.tablePos);
        }
        return focusCellAt(
          editor.view,
          loc.tableStart,
          loc.map,
          loc.row - 1,
          loc.col,
          true
        );
      },

      ArrowDown: ({ editor }) => {
        const loc = getCellLocation(editor.state);
        if (!loc) return false;
        if (!editor.view.endOfTextblock("down")) return false;

        if (loc.row === loc.map.height - 1) {
          return exitTableAfter(editor.view, loc.tableEnd);
        }
        return focusCellAt(
          editor.view,
          loc.tableStart,
          loc.map,
          loc.row + 1,
          loc.col,
          false
        );
      },

      ArrowLeft: ({ editor }) => {
        const loc = getCellLocation(editor.state);
        if (!loc) return false;
        if (!isAtCellStart(editor.state, loc)) return false;

        if (loc.row === 0 && loc.col === 0) {
          return exitTableBefore(editor.view, loc.tablePos);
        }
        return goToNextCell(-1)(editor.state, editor.view.dispatch);
      },

      ArrowRight: ({ editor }) => {
        const loc = getCellLocation(editor.state);
        if (!loc) return false;
        if (!isAtCellEnd(editor.state, loc)) return false;

        if (loc.row === loc.map.height - 1 && loc.col === loc.map.width - 1) {
          return exitTableAfter(editor.view, loc.tableEnd);
        }
        return goToNextCell(1)(editor.state, editor.view.dispatch);
      },
    };
  },
});
