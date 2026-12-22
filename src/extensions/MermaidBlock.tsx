import { Node, mergeAttributes } from "@tiptap/core";
import {
  ReactNodeViewRenderer,
  NodeViewWrapper,
  type NodeViewProps,
} from "@tiptap/react";
import mermaid from "mermaid";
import React, { useEffect, useState } from "react";
import { Code2, Eye } from "lucide-react";

// Cache rendered SVGs by theme + code so scrolling or editing other paragraphs is zero-cost
const svgCache = new Map<string, string>();
let lastMermaidTheme: string | null = null;
let renderCounter = 0;

// Serialized async render queue so concurrent Mermaid v11 renders never collide
let renderQueueChain: Promise<unknown> = Promise.resolve();
let activeQueueTasks = 0;
const idleWaiters = new Set<() => void>();

function enqueueMermaidRender<T>(task: () => Promise<T>): Promise<T> {
  activeQueueTasks++;
  const next = renderQueueChain.then(
    () => task(),
    () => task()
  );
  renderQueueChain = next.then(
    () => {
      activeQueueTasks = Math.max(0, activeQueueTasks - 1);
      if (activeQueueTasks === 0) {
        idleWaiters.forEach((fn) => fn());
        idleWaiters.clear();
      }
    },
    () => {
      activeQueueTasks = Math.max(0, activeQueueTasks - 1);
      if (activeQueueTasks === 0) {
        idleWaiters.forEach((fn) => fn());
        idleWaiters.clear();
      }
    }
  );
  return next;
}

export async function waitForAllMermaidRenders(): Promise<void> {
  // Yield a couple frames so any newly mounted MermaidBlock effects enqueue first
  await new Promise((r) => setTimeout(r, 120));
  if (activeQueueTasks === 0) return;
  await new Promise<void>((resolve) => {
    idleWaiters.add(resolve);
    // Safety timeout so printing can never hang forever
    setTimeout(resolve, 6000);
  });
}

function ensureMermaidTheme(isDark: boolean) {
  const targetTheme = isDark ? "dark" : "default";
  if (lastMermaidTheme !== targetTheme) {
    mermaid.initialize({
      startOnLoad: false,
      theme: targetTheme,
      securityLevel: "loose",
      fontFamily: "inherit",
    });
    lastMermaidTheme = targetTheme;
  }
}

const MermaidBlockView: React.FC<NodeViewProps> = ({
  node,
  updateAttributes,
  selected,
}) => {
  const code = (node.attrs.code as string) || "";
  const [showCode, setShowCode] = useState(!code.trim());
  const [svg, setSvg] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [isDarkTheme, setIsDarkTheme] = useState(
    () => document.documentElement.dataset.theme === "night"
  );

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDarkTheme(document.documentElement.dataset.theme === "night");
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const trimmed = code.trim();
    if (!trimmed) {
      setSvg("");
      setError(null);
      return;
    }

    const cacheKey = `${isDarkTheme ? "dark" : "light"}::${trimmed}`;
    const cached = svgCache.get(cacheKey);
    if (cached) {
      setSvg(cached);
      setError(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void enqueueMermaidRender(async () => {
        if (cancelled) return;
        try {
          ensureMermaidTheme(isDarkTheme);
          const id = `mmd-svg-${++renderCounter}`;
          const result = await mermaid.render(id, trimmed);
          if (!cancelled) {
            svgCache.set(cacheKey, result.svg);
            if (svgCache.size > 200) {
              const firstKey = svgCache.keys().next().value;
              if (firstKey) svgCache.delete(firstKey);
            }
            setSvg(result.svg);
            setError(null);
          }
        } catch (err) {
          if (!cancelled) {
            setError(
              err instanceof Error ? err.message : "Mermaid 语法解析失败"
            );
          }
        }
      });
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [code, isDarkTheme]);

  return (
    <NodeViewWrapper
      className={`mermaid-block-node ${selected ? "is-selected" : ""}`}
      contentEditable={false}
    >
      <div className="mermaid-block-toolbar">
        <span className="mermaid-badge">Mermaid 图表</span>
        <button
          type="button"
          className="mermaid-toggle-btn"
          onClick={() => setShowCode((v) => !v)}
        >
          {showCode ? (
            <>
              <Eye size={13} /> 仅看预览
            </>
          ) : (
            <>
              <Code2 size={13} /> 编辑源码
            </>
          )}
        </button>
      </div>

      {showCode && (
        <textarea
          className="mermaid-code-input"
          value={code}
          rows={Math.min(Math.max(code.split("\n").length, 3), 16)}
          placeholder={"graph TD\n  A[开始] --> B[结束]"}
          onChange={(e) => updateAttributes({ code: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Tab") {
              e.preventDefault();
              const target = e.currentTarget;
              const start = target.selectionStart;
              const end = target.selectionEnd;
              const next = code.slice(0, start) + "  " + code.slice(end);
              updateAttributes({ code: next });
              requestAnimationFrame(() => {
                target.selectionStart = target.selectionEnd = start + 2;
              });
            }
          }}
        />
      )}

      <div
        className="mermaid-preview-area"
        onDoubleClick={() => setShowCode(true)}
        title="双击编辑 Mermaid 源码"
      >
        {error ? (
          <div className="mermaid-error">{error}</div>
        ) : svg ? (
          <div
            className="mermaid-svg-host"
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        ) : (
          <div className="mermaid-placeholder">
            {code.trim()
              ? "正在渲染图表..."
              : "点击上方「编辑源码」输入 Mermaid 图表"}
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const MermaidBlock = Node.create({
  name: "mermaidBlock",
  group: "block",
  atom: true,
  defining: true,

  addAttributes() {
    return {
      code: {
        default: "graph TD\n  A[开始] --> B[完成]",
        parseHTML: (el) => el.getAttribute("data-code") || "",
        renderHTML: (attrs) => ({ "data-code": attrs.code }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="mermaid-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "mermaid-block" }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MermaidBlockView);
  },
});
