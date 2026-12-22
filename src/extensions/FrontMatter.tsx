import { Node, mergeAttributes } from "@tiptap/core";
import {
  ReactNodeViewRenderer,
  NodeViewWrapper,
  type NodeViewProps,
} from "@tiptap/react";
import React, { useState } from "react";
import { ChevronDown, ChevronRight, FileJson } from "lucide-react";

const FrontMatterView: React.FC<NodeViewProps> = ({
  node,
  updateAttributes,
  selected,
}) => {
  const yaml = String(node.attrs.yaml || "");
  const [expanded, setExpanded] = useState(true);
  const [editing, setEditing] = useState(false);

  const lines = yaml.split("\n").filter((l) => l.trim().length > 0);

  return (
    <NodeViewWrapper
      className={`front-matter-node ${selected ? "is-selected" : ""}`}
      contentEditable={false}
    >
      <div
        className="front-matter-header"
        onClick={() => setExpanded((v) => !v)}
      >
        <span className="front-matter-title">
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <FileJson size={13} />
          <span>YAML Front Matter ({lines.length} 行)</span>
        </span>
        <button
          type="button"
          className="front-matter-edit-btn"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded(true);
            setEditing((v) => !v);
          }}
        >
          {editing ? "完成" : "编辑"}
        </button>
      </div>

      {expanded && (
        <div className="front-matter-body">
          {editing ? (
            <textarea
              className="front-matter-textarea"
              value={yaml}
              rows={Math.min(Math.max(yaml.split("\n").length, 3), 18)}
              onChange={(e) => updateAttributes({ yaml: e.target.value })}
            />
          ) : (
            <pre className="front-matter-pre">{yaml}</pre>
          )}
        </div>
      )}
    </NodeViewWrapper>
  );
};

export const FrontMatter = Node.create({
  name: "frontMatter",
  group: "block",
  atom: true,
  defining: true,

  addAttributes() {
    return {
      yaml: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-yaml") || "",
        renderHTML: (attrs) => ({ "data-yaml": attrs.yaml }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="front-matter"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "front-matter" }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(FrontMatterView);
  },
});
