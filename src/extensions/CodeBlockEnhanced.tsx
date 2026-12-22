import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import {
  ReactNodeViewRenderer,
  NodeViewWrapper,
  NodeViewContent,
  type NodeViewProps,
} from "@tiptap/react";
import React, { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

const COMMON_LANGUAGES = [
  "",
  "javascript",
  "typescript",
  "python",
  "rust",
  "go",
  "java",
  "cpp",
  "c",
  "csharp",
  "bash",
  "powershell",
  "json",
  "yaml",
  "sql",
  "html",
  "css",
  "markdown",
  "xml",
  "diff",
  "mermaid",
];

const CodeBlockView: React.FC<NodeViewProps> = ({
  node,
  updateAttributes,
  editor,
  getPos,
}) => {
  const language = (node.attrs.language as string) || "";
  const [copied, setCopied] = useState(false);

  // Auto-convert ```mermaid code blocks typed live in WYSIWYG into MermaidBlock
  useEffect(() => {
    if (language.toLowerCase() === "mermaid" && typeof getPos === "function") {
      const pos = getPos();
      if (typeof pos === "number") {
        const codeText = node.textContent || "graph TD\n  A[开始] --> B[结束]";
        editor
          .chain()
          .command(({ tr }) => {
            const mermaidType = editor.schema.nodes.mermaidBlock;
            if (!mermaidType) return false;
            tr.replaceWith(
              pos,
              pos + node.nodeSize,
              mermaidType.create({ code: codeText })
            );
            return true;
          })
          .run();
      }
    }
  }, [language, editor, getPos, node]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(node.textContent);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleLanguageChange = (nextLang: string) => {
    if (nextLang === "mermaid" && typeof getPos === "function") {
      const pos = getPos();
      if (typeof pos === "number") {
        const codeText = node.textContent || "graph TD\n  A[开始] --> B[结束]";
        editor
          .chain()
          .focus()
          .command(({ tr }) => {
            const mermaidType = editor.schema.nodes.mermaidBlock;
            if (!mermaidType) return false;
            tr.replaceWith(
              pos,
              pos + node.nodeSize,
              mermaidType.create({ code: codeText })
            );
            return true;
          })
          .run();
        return;
      }
    }
    updateAttributes({ language: nextLang || null });
  };

  return (
    <NodeViewWrapper className="code-block-wrapper">
      <div className="code-block-header" contentEditable={false}>
        <select
          className="code-lang-select"
          value={language}
          onChange={(e) => handleLanguageChange(e.target.value)}
          aria-label="选择代码语言"
        >
          <option value="">纯文本</option>
          {COMMON_LANGUAGES.filter(Boolean).map((lang) => (
            <option key={lang} value={lang}>
              {lang}
            </option>
          ))}
          {language && !COMMON_LANGUAGES.includes(language) && (
            <option value={language}>{language}</option>
          )}
        </select>
        <button
          type="button"
          className="code-copy-btn"
          onClick={handleCopy}
          title="复制代码"
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          <span>{copied ? "已复制" : "复制"}</span>
        </button>
      </div>
      <pre>
        <NodeViewContent as="code" />
      </pre>
    </NodeViewWrapper>
  );
};

export const CodeBlockEnhanced = CodeBlockLowlight.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockView);
  },
});
