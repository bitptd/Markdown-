import { Node, mergeAttributes } from "@tiptap/core";
import {
  ReactNodeViewRenderer,
  NodeViewWrapper,
  NodeViewContent,
  type NodeViewProps,
} from "@tiptap/react";
import React, { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

const DetailsView: React.FC<NodeViewProps> = ({ node, updateAttributes }) => {
  const summary = String(node.attrs.summary || "详情");
  const [open, setOpen] = useState(true);

  return (
    <NodeViewWrapper className="details-block-node">
      <div
        className="details-summary-bar"
        contentEditable={false}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="details-chevron">
          {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </span>
        <input
          type="text"
          className="details-summary-input"
          value={summary}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => updateAttributes({ summary: e.target.value })}
        />
      </div>
      <div className="details-body" style={{ display: open ? "block" : "none" }}>
        <NodeViewContent />
      </div>
    </NodeViewWrapper>
  );
};

export const DetailsBlock = Node.create({
  name: "detailsBlock",
  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      summary: {
        default: "详情",
        parseHTML: (el) => el.getAttribute("data-summary") || "详情",
        renderHTML: (attrs) => ({ "data-summary": attrs.summary }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="details-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "details-block" }),
      0,
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(DetailsView);
  },
});
