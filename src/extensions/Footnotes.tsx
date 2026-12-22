import { Node, mergeAttributes } from "@tiptap/core";
import {
  ReactNodeViewRenderer,
  NodeViewWrapper,
  NodeViewContent,
  type NodeViewProps,
} from "@tiptap/react";
import React from "react";

const FootnoteRefView: React.FC<NodeViewProps> = ({ node, selected }) => {
  const id = String(node.attrs.id || "1");
  return (
    <NodeViewWrapper
      as="sup"
      className={`footnote-ref-node ${selected ? "is-selected" : ""}`}
      contentEditable={false}
    >
      <a
        href={`#fn-${id}`}
        onClick={(e) => {
          e.preventDefault();
          const target = document.querySelector(
            `[data-footnote-def-id="${CSS.escape(id)}"]`
          );
          target?.scrollIntoView({ behavior: "smooth", block: "center" });
        }}
        title={`跳转至脚注 [^${id}]`}
      >
        [{id}]
      </a>
    </NodeViewWrapper>
  );
};

export const FootnoteRef = Node.create({
  name: "footnoteRef",
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return {
      id: {
        default: "1",
        parseHTML: (el) => el.getAttribute("data-id") || "1",
        renderHTML: (attrs) => ({ "data-id": attrs.id }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="footnote-ref"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, { "data-type": "footnote-ref" }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(FootnoteRefView);
  },
});

const FootnoteDefView: React.FC<NodeViewProps> = ({ node }) => {
  const id = String(node.attrs.id || "1");
  return (
    <NodeViewWrapper
      className="footnote-def-node"
      data-footnote-def-id={id}
    >
      <span className="footnote-def-badge" contentEditable={false}>
        [^{id}]
      </span>
      <div className="footnote-def-body">
        <NodeViewContent />
      </div>
    </NodeViewWrapper>
  );
};

export const FootnoteDef = Node.create({
  name: "footnoteDef",
  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      id: {
        default: "1",
        parseHTML: (el) => el.getAttribute("data-id") || "1",
        renderHTML: (attrs) => ({ "data-id": attrs.id }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="footnote-def"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "footnote-def" }),
      0,
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(FootnoteDefView);
  },
});
