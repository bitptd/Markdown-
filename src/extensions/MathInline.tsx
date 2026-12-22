import { Node, mergeAttributes, InputRule } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import katex from "katex";
import React, { useEffect, useMemo, useRef, useState } from "react";

const MathInlineView: React.FC<NodeViewProps> = ({
  node,
  updateAttributes,
  selected,
  editor,
  getPos,
}) => {
  const latex = (node.attrs.latex as string) || "";
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(latex);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(latex);
  }, [latex]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const html = useMemo(() => {
    if (!latex.trim()) {
      return '<span class="math-empty">空公式</span>';
    }
    try {
      return katex.renderToString(latex, {
        displayMode: false,
        throwOnError: false,
      });
    } catch {
      return `<span class="math-error">${latex}</span>`;
    }
  }, [latex]);

  const commit = () => {
    updateAttributes({ latex: draft });
    setEditing(false);
    // Return focus right after the inline math node
    if (typeof getPos === "function") {
      const pos = getPos();
      if (typeof pos === "number") {
        editor.commands.focus(pos + node.nodeSize);
      }
    }
  };

  return (
    <NodeViewWrapper
      as="span"
      className={`math-inline-node ${selected ? "is-selected" : ""}`}
      contentEditable={false}
    >
      {editing ? (
        <span className="math-inline-editor">
          <span className="math-delim">$</span>
          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              updateAttributes({ latex: e.target.value });
            }}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === "Escape") {
                e.preventDefault();
                commit();
              }
            }}
            style={{ width: `${Math.max(draft.length + 2, 6)}ch` }}
            placeholder="LaTeX"
          />
          <span className="math-delim">$</span>
        </span>
      ) : (
        <span
          className="math-inline-render"
          title="点击编辑行内公式"
          onClick={(e) => {
            e.stopPropagation();
            setEditing(true);
          }}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
    </NodeViewWrapper>
  );
};

export const MathInline = Node.create({
  name: "mathInline",
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return {
      latex: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-latex") || "",
        renderHTML: (attrs) => ({ "data-latex": attrs.latex }),
      },
      delim: {
        default: "dollar",
        parseHTML: (el) => el.getAttribute("data-delim") || "dollar",
        renderHTML: (attrs) => ({ "data-delim": attrs.delim }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="math-inline"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, { "data-type": "math-inline" }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathInlineView);
  },

  addInputRules() {
    return [
      new InputRule({
        find: /(?:^|[^$\\])\$([^$\n]+?)\$$/,
        handler: ({ state, range, match }) => {
          const full = match[0];
          const latex = match[1].trim();
          if (!latex) return;
          const prefixLen = full.startsWith("$") ? 0 : 1;
          const from = range.from + prefixLen;
          const to = range.to;
          state.tr.replaceWith(from, to, this.type.create({ latex }));
        },
      }),
    ];
  },
});
