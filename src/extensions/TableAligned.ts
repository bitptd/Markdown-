import { Extension } from "@tiptap/core";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import { TextSelection, type EditorState } from "@tiptap/pm/state";
import {
  TableMap,
  cellAround,
  isInTable,
  goToNextCell,
  selectedRect,
} from "@tiptap/pm/tables";
import type { EditorView } from "@tiptap/pm/view";

export const TableCellAligned = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      textAlign: {
        default: null,
        parseHTML: (el) =>
          el.style.textAlign || el.getAttribute("align") || null,
        renderHTML: (attrs) =>
          attrs.textAlign ? { style: `text-align: ${attrs.textAlign}` } : {},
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
          el.style.textAlign || el.getAttribute("align") || null,
        renderHTML: (attrs) =>
          attrs.textAlign ? { style: `text-align: ${attrs.textAlign}` } : {},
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

  const tableDepth = $cell.depth - 2;
  if (tableDepth < 0) return null;
  const table = $cell.node(tableDepth);
  if (table.type.name !== "table") return null;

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
      setColumnTextAlign: (align: "left" | "center" | "right" | null) => ReturnType;
    };
  }
}

/**
 * Excel-like keyboard navigation & column alignment inside TipTap tables:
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
      setColumnTextAlign:
        (align) =>
        ({ state, tr, dispatch }) => {
          const loc = getCellLocation(state);
          if (!loc) return false;
          if (dispatch) {
            const seen = new Set<number>();
            for (let r = 0; r < loc.map.height; r++) {
              const offset = loc.map.map[r * loc.map.width + loc.col];
              if (offset === undefined || seen.has(offset)) continue;
              seen.add(offset);
              const absPos = loc.tableStart + offset;
              const node = state.doc.nodeAt(absPos);
              if (node) {
                tr.setNodeMarkup(absPos, undefined, {
                  ...node.attrs,
                  textAlign: align,
                });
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
