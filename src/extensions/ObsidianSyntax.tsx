import { Node, mergeAttributes } from "@tiptap/core";
import {
  ReactNodeViewRenderer,
  NodeViewWrapper,
  type NodeViewProps,
} from "@tiptap/react";
import React, { useEffect, useRef, useState } from "react";
import { FileText, Link2, FileCode } from "lucide-react";

const WikiLinkView: React.FC<NodeViewProps> = ({
  node,
  selected,
  updateAttributes,
  editor,
  getPos,
}) => {
  const target = String(node.attrs.target || "");
  const alias = String(node.attrs.alias || "");
  const embed = Boolean(node.attrs.embed);
  const label = alias || target;
  const isPdf = /\.pdf(?:#|$)/i.test(target);
  const rawValue = `${target}${alias ? `|${alias}` : ""}`;

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(rawValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(rawValue);
  }, [rawValue]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const commit = () => {
    const trimmed = draft.trim();
    const pipeIdx = trimmed.indexOf("|");
    const nextTarget = (pipeIdx >= 0 ? trimmed.slice(0, pipeIdx) : trimmed).trim();
    const nextAlias = (pipeIdx >= 0 ? trimmed.slice(pipeIdx + 1) : "").trim();
    updateAttributes({ target: nextTarget || target, alias: nextAlias });
    setEditing(false);
    if (typeof getPos === "function") {
      const pos = getPos();
      if (typeof pos === "number") {
        editor.commands.focus(pos + node.nodeSize);
      }
    }
  };

  if (editing) {
    return (
      <NodeViewWrapper as="span" className="math-inline-editor" contentEditable={false}>
        <span className="math-delim">{embed ? "![[" : "[["}</span>
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "Escape") {
              e.preventDefault();
              commit();
            }
          }}
          style={{ width: `${Math.max(draft.length + 2, 8)}ch` }}
        />
        <span className="math-delim">]]</span>
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper
      as="span"
      className={`wiki-link-node ${embed ? "is-embed" : ""} ${selected ? "is-selected" : ""}`}
      contentEditable={false}
      title={`${embed ? "!" : ""}[[${rawValue}]]（点击编辑）`}
      onClick={(e: React.MouseEvent) => {
        e.stopPropagation();
        setEditing(true);
      }}
    >
      {embed ? (
        isPdf ? <FileCode size={12} /> : <FileText size={12} />
      ) : (
        <Link2 size={12} />
      )}
      <span>{label}</span>
    </NodeViewWrapper>
  );
};

export const WikiLink = Node.create({
  name: "wikiLink",
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return {
      target: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-target") || "",
        renderHTML: (attrs) => ({ "data-target": attrs.target }),
      },
      alias: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-alias") || "",
        renderHTML: (attrs) => ({ "data-alias": attrs.alias }),
      },
      embed: {
        default: false,
        parseHTML: (el) => el.getAttribute("data-embed") === "true",
        renderHTML: (attrs) => ({ "data-embed": attrs.embed ? "true" : "false" }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="wiki-link"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, { "data-type": "wiki-link" }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(WikiLinkView);
  },
});

const ObsidianTagView: React.FC<NodeViewProps> = ({ node, selected }) => {
  const tag = String(node.attrs.tag || "");
  return (
    <NodeViewWrapper
      as="span"
      className={`obsidian-tag-node ${selected ? "is-selected" : ""}`}
      contentEditable={false}
    >
      #{tag}
    </NodeViewWrapper>
  );
};

export const ObsidianTag = Node.create({
  name: "obsidianTag",
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return {
      tag: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-tag") || "",
        renderHTML: (attrs) => ({ "data-tag": attrs.tag }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="obsidian-tag"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, { "data-type": "obsidian-tag" }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ObsidianTagView);
  },
});

const BlockIdView: React.FC<NodeViewProps> = ({ node, selected }) => {
  const id = String(node.attrs.id || "");
  return (
    <NodeViewWrapper
      as="span"
      className={`block-id-node ${selected ? "is-selected" : ""}`}
      contentEditable={false}
      title={`块引用 ID: ^${id}`}
    >
      ^{id}
    </NodeViewWrapper>
  );
};

export const BlockId = Node.create({
  name: "blockId",
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return {
      id: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-id") || "",
        renderHTML: (attrs) => ({ "data-id": attrs.id }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="block-id"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, { "data-type": "block-id" }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(BlockIdView);
  },
});

/**
 * Hidden Block Comment node (<!-- ... -->, %% ... %%, and sanitized <script>)
 * Completely hidden in PDF print and HTML export, preserved cleanly for round-trip!
 */
const HtmlCommentBlockView: React.FC<NodeViewProps> = ({ node }) => {
  const syntax = String(node.attrs.syntax || "html");
  const comment = String(node.attrs.comment || "");
  // Silently hide any internal planner system comments if present in older docs
  if (/^\s*PLANNER_[A-Z_]+\s*$/.test(comment)) {
    return (
      <NodeViewWrapper
        className="html-comment-inline-hidden"
        contentEditable={false}
      />
    );
  }
  const label =
    syntax === "sanitized-script"
      ? "已安全拦截 <script> 标签（不会执行）"
      : syntax === "obsidian"
        ? `Obsidian 注释: %%${comment.trim()}%%`
        : `HTML 注释: <!--${comment}-->`;

  return (
    <NodeViewWrapper
      className={`html-comment-block-node syntax-${syntax}`}
      contentEditable={false}
      title={label}
    >
      <span className="html-comment-pill">{label}</span>
    </NodeViewWrapper>
  );
};

export const HtmlComment = Node.create({
  name: "htmlComment",
  group: "block",
  atom: true,

  addAttributes() {
    return {
      comment: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-comment") || "",
        renderHTML: (attrs) => ({ "data-comment": attrs.comment }),
      },
      syntax: {
        default: "html",
        parseHTML: (el) => el.getAttribute("data-syntax") || "html",
        renderHTML: (attrs) => ({ "data-syntax": attrs.syntax }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="html-comment"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "html-comment" }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(HtmlCommentBlockView);
  },
});

export const HtmlCommentInline = Node.create({
  name: "htmlCommentInline",
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return {
      comment: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-comment") || "",
        renderHTML: (attrs) => ({ "data-comment": attrs.comment }),
      },
      syntax: {
        default: "html",
        parseHTML: (el) => el.getAttribute("data-syntax") || "html",
        renderHTML: (attrs) => ({ "data-syntax": attrs.syntax }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="html-comment-inline"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-type": "html-comment-inline",
        class: "html-comment-inline-hidden",
      }),
    ];
  },
});
