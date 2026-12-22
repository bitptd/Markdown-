import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";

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
