import { Node, mergeAttributes, textblockTypeInputRule } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import katex from "katex";
import React, { useEffect, useMemo, useRef, useState } from "react";

const MathBlockView: React.FC<NodeViewProps> = ({
  node,
  updateAttributes,
  selected,
  editor,
  getPos,
}) => {
  const latex = (node.attrs.latex as string) || "";
  const [editing, setEditing] = useState(!latex.trim());
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [editing]);

  const html = useMemo(() => {
    if (!latex.trim()) {
      return '<div class="math-empty">点击输入块级 LaTeX 公式（如 \\int_0^1 x^2 dx）</div>';
    }
    try {
      return katex.renderToString(latex, {
        displayMode: true,
        throwOnError: false,
      });
    } catch {
      return `<div class="math-error">${latex}</div>`;
    }
  }, [latex]);

  const exitEdit = () => {
    setEditing(false);
    if (typeof getPos === "function") {
      const pos = getPos();
      if (typeof pos === "number") {
        editor.commands.focus(pos + node.nodeSize);
      }
    }
  };

  return (
    <NodeViewWrapper
      className={`math-block-node ${selected ? "is-selected" : ""}`}
      contentEditable={false}
    >
      <div
        className="math-block-preview"
        onClick={() => setEditing(true)}
        title="点击编辑数学公式"
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {editing && (
        <div className="math-block-editor">
          <div className="math-block-editor-bar">
            <span>LaTeX 块级公式 (KaTeX)</span>
            <button type="button" onClick={exitEdit}>
              完成 (Ctrl+Enter)
            </button>
          </div>
          <textarea
            ref={textareaRef}
            value={latex}
            rows={Math.min(Math.max(latex.split("\n").length, 2), 10)}
            placeholder="输入 LaTeX 公式，例如：\sum_{i=1}^{n} i = \frac{n(n+1)}{2}"
            onChange={(e) => updateAttributes({ latex: e.target.value })}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                exitEdit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                exitEdit();
              }
            }}
          />
        </div>
      )}
    </NodeViewWrapper>
  );
};

export const MathBlock = Node.create({
  name: "mathBlock",
  group: "block",
  atom: true,
  defining: true,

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
    return [{ tag: 'div[data-type="math-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "math-block" }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathBlockView);
  },

  addInputRules() {
    return [
      textblockTypeInputRule({
        find: /^\$\$\s$/,
        type: this.type,
      }),
    ];
  },
});
