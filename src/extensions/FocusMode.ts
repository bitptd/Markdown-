import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

const focusModeKey = new PluginKey("focusMode");

export const FocusMode = Extension.create({
  name: "focusMode",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: focusModeKey,
        props: {
          decorations(state) {
            const { selection, doc } = state;
            const $from = selection.$from;
            if ($from.depth < 1) return DecorationSet.empty;

            const start = $from.before(1);
            const end = $from.after(1);
            if (start < 0 || end > doc.content.size) {
              return DecorationSet.empty;
            }
            return DecorationSet.create(doc, [
              Decoration.node(start, end, { class: "is-active-block" }),
            ]);
          },
        },
      }),
    ];
  },
});
