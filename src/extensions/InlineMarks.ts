import { Mark, markInputRule, mergeAttributes } from "@tiptap/core";
import Highlight from "@tiptap/extension-highlight";

/**
 * Enhanced Highlight (==text==) that also triggers right after CJK characters with no space required!
 */
export const HighlightEnhanced = Highlight.extend({
  addInputRules() {
    return [
      markInputRule({
        find: /(==([^=\n]+)==)$/,
        type: this.type,
      }),
    ];
  },
});

/**
 * Scheme A Subscript: ~text~ and <sub>text</sub>
 */
export const SubscriptMark = Mark.create({
  name: "subscript",
  excludes: "superscript",

  parseHTML() {
    return [{ tag: "sub" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["sub", mergeAttributes(HTMLAttributes), 0];
  },

  addInputRules() {
    return [
      markInputRule({
        find: /(?:^|[^~])(~([^~\s]+)~)$/,
        type: this.type,
      }),
    ];
  },
});

/**
 * Superscript: ^text^ and <sup>text</sup>
 */
export const SuperscriptMark = Mark.create({
  name: "superscript",
  excludes: "subscript",

  parseHTML() {
    return [{ tag: "sup" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["sup", mergeAttributes(HTMLAttributes), 0];
  },

  addInputRules() {
    return [
      markInputRule({
        find: /(?:^|[^\^])(\^([^\^\s]+)\^)$/,
        type: this.type,
      }),
    ];
  },
});

/**
 * Native HTML <kbd> keycap mark
 */
export const KbdMark = Mark.create({
  name: "kbd",

  parseHTML() {
    return [{ tag: "kbd" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["kbd", mergeAttributes(HTMLAttributes, { class: "md-kbd" }), 0];
  },
});
