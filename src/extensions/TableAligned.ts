import { Extension } from "@tiptap/core";
import Table, { TableView } from "@tiptap/extension-table";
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
import type { EditorView, ViewMutationRecord } from "@tiptap/pm/view";

let tableUidCounter = 0;

export type ColAlignValue = "left" | "center" | "right" | null;
export type ColAlignMap = Record<string, "left" | "center" | "right">;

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

class AlignedTableView extends TableView {
  private uid: string;
  private styleEl: HTMLStyleElement | null = null;

  constructor(node: PMNode, cellMinWidth: number) {
    super(node, cellMinWidth);
    this.uid = `tbl-${++tableUidCounter}`;
    this.dom.setAttribute("data-tbl-uid", this.uid);
    this.syncTableAlign(node);
    this.syncColAligns(node);
  }

  update(node: PMNode): boolean {
    const ok = super.update(node);
    if (ok) {
      this.syncTableAlign(node);
      this.syncColAligns(node);
    }
    return ok;
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    if (
      mutation.type === "attributes" &&
      "attributeName" in mutation &&
      (mutation.attributeName === "data-table-align" ||
        mutation.attributeName === "data-tbl-uid" ||
        mutation.attributeName === "data-col-aligns")
    ) {
      return true;
    }
    if (
      this.styleEl &&
      (mutation.target === this.styleEl ||
        this.styleEl.contains(mutation.target as Node))
    ) {
      return true;
    }
    return super.ignoreMutation(mutation);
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
      resizable: true,
      View: AlignedTableView,
    };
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
