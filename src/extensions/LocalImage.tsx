import Image from "@tiptap/extension-image";
import {
  ReactNodeViewRenderer,
  NodeViewWrapper,
  type NodeViewProps,
} from "@tiptap/react";
import React, { useEffect, useRef, useState } from "react";
import { resolveImageDisplaySrc } from "../lib/tauriApi";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ImageOff,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";

const docPathListeners = new Set<() => void>();

export const activeDocPathRef: { current: string | null } = { current: null };

export function setActiveDocPath(path: string | null) {
  if (activeDocPathRef.current !== path) {
    activeDocPathRef.current = path;
    docPathListeners.forEach((fn) => fn());
  }
}

const pendingImagePromises = new Set<Promise<unknown>>();

export async function waitForAllLocalImages(): Promise<void> {
  if (pendingImagePromises.size === 0) return;
  await Promise.allSettled(Array.from(pendingImagePromises));
}

function parsePercentFromWidth(width: string | null): number {
  if (!width) return 100;
  const pctMatch = /^(\d+(?:\.\d+)?)%$/.exec(width.trim());
  if (pctMatch) {
    return Math.min(Math.max(Math.round(Number(pctMatch[1])), 5), 200);
  }
  return 100;
}

const QUICK_PRESETS = [25, 50, 75, 100];

const LocalImageView: React.FC<NodeViewProps> = ({
  node,
  selected,
  updateAttributes,
}) => {
  const mdSrc =
    (node.attrs.mdSrc as string) || (node.attrs.src as string) || "";
  const alt = (node.attrs.alt as string) || "";
  const title = (node.attrs.title as string) || "";
  const width = (node.attrs.width as string | null) || null;
  const height = (node.attrs.height as string | null) || null;
  const align =
    ((node.attrs.align as "left" | "center" | "right" | null) || "center");

  const [docPathVersion, setDocPathVersion] = useState(0);
  const [displaySrc, setDisplaySrc] = useState<string>(() =>
    mdSrc.startsWith("http://") ||
    mdSrc.startsWith("https://") ||
    mdSrc.startsWith("data:")
      ? mdSrc
      : ""
  );
  const [loading, setLoading] = useState<boolean>(
    () =>
      Boolean(mdSrc) &&
      !mdSrc.startsWith("http://") &&
      !mdSrc.startsWith("https://") &&
      !mdSrc.startsWith("data:")
  );
  const [failed, setFailed] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [percent, setPercent] = useState<number>(() =>
    parsePercentFromWidth(width)
  );
  const [percentInput, setPercentInput] = useState<string>(() =>
    String(parsePercentFromWidth(width))
  );
  const [renderedDims, setRenderedDims] = useState<{
    w: number;
    h: number;
  } | null>(null);

  const imgRef = useRef<HTMLImageElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Sync slider/input when width attr changes externally
  useEffect(() => {
    if (width && width.endsWith("%")) {
      const p = parsePercentFromWidth(width);
      setPercent(p);
      setPercentInput(String(p));
    } else if (!width) {
      setPercent(100);
      setPercentInput("100");
    } else if (imgRef.current && wrapperRef.current) {
      // Pixel width -> estimate current percentage relative to container
      const px = parseFloat(width);
      const containerW = wrapperRef.current.clientWidth || 780;
      if (px > 0 && containerW > 0) {
        const est = Math.min(Math.max(Math.round((px / containerW) * 100), 5), 200);
        setPercent(est);
        setPercentInput(String(est));
      }
    }
  }, [width]);

  // Close control popover on outside click or Escape
  useEffect(() => {
    if (!showControls) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setShowControls(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowControls(false);
    };
    window.addEventListener("mousedown", onDocMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onDocMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [showControls]);

  useEffect(() => {
    const bump = () => setDocPathVersion((v) => v + 1);
    docPathListeners.add(bump);
    return () => {
      docPathListeners.delete(bump);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);

    if (!mdSrc) {
      setDisplaySrc("");
      setLoading(false);
      return;
    }

    const isRemote =
      mdSrc.startsWith("http://") ||
      mdSrc.startsWith("https://") ||
      mdSrc.startsWith("data:");
    if (isRemote) {
      setDisplaySrc(mdSrc);
      setLoading(false);
      return;
    }

    setLoading(true);
    const p = resolveImageDisplaySrc(activeDocPathRef.current, mdSrc)
      .then((resolved) => {
        if (!cancelled) {
          setDisplaySrc(resolved);
          setLoading(false);
          if (!resolved || resolved === mdSrc) {
            setFailed(true);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoading(false);
          setFailed(true);
        }
      });

    pendingImagePromises.add(p);
    p.finally(() => pendingImagePromises.delete(p));

    return () => {
      cancelled = true;
    };
  }, [mdSrc, docPathVersion]);

  const measureImg = () => {
    if (imgRef.current) {
      setRenderedDims({
        w: Math.round(imgRef.current.clientWidth),
        h: Math.round(imgRef.current.clientHeight),
      });
    }
  };

  useEffect(() => {
    if (showControls) {
      requestAnimationFrame(measureImg);
    }
  }, [showControls, width, height]);

  const applyPercent = (nextPct: number) => {
    const clamped = Math.min(Math.max(Math.round(nextPct), 5), 200);
    setPercent(clamped);
    setPercentInput(String(clamped));
    updateAttributes({
      width: `${clamped}%`,
      height: null,
    });
  };

  const resetOriginalSize = () => {
    setPercent(100);
    setPercentInput("100");
    updateAttributes({
      width: null,
      height: null,
    });
  };

  const imgStyle: React.CSSProperties = {};
  if (width) {
    const isPct = width.trim().endsWith("%");
    imgStyle.width = /^\d+$/.test(width.trim()) ? `${width.trim()}px` : width.trim();
    if (isPct) {
      const val = parseFloat(width);
      imgStyle.height = "auto";
      if (val > 100) {
        imgStyle.maxWidth = "none";
      }
    }
  }
  if (height && !(width && width.trim().endsWith("%"))) {
    imgStyle.height = /^\d+$/.test(height.trim())
      ? `${height.trim()}px`
      : height.trim();
  }

  return (
    <NodeViewWrapper
      ref={wrapperRef}
      className={`local-image-node align-${align} ${selected || showControls ? "is-selected" : ""}`}
      contentEditable={false}
    >
      {failed ? (
        <div
          className="local-image-broken"
          onClick={() => setShowControls((v) => !v)}
        >
          <ImageOff size={18} />
          <span>图片无法加载: {mdSrc}</span>
        </div>
      ) : loading || !displaySrc ? (
        <div className="local-image-loading">正在加载图片: {mdSrc}</div>
      ) : (
        <img
          ref={imgRef}
          src={displaySrc}
          alt={alt}
          title={title ? `${title}（双击调整大小）` : "双击调整图片大小"}
          style={imgStyle}
          onLoad={measureImg}
          onError={() => setFailed(true)}
          onDoubleClick={(e) => {
            e.stopPropagation();
            setShowControls((v) => !v);
          }}
        />
      )}

      {showControls && (
        <div className="image-resize-panel" onClick={(e) => e.stopPropagation()}>
          <div className="image-resize-row">
            <span className="image-resize-label">
              <SlidersHorizontal size={13} />
              缩放比例
            </span>

            <input
              type="range"
              className="image-resize-slider"
              min={10}
              max={100}
              step={1}
              value={Math.min(Math.max(percent, 10), 100)}
              onChange={(e) => applyPercent(Number(e.target.value))}
              aria-label="图片缩放滑块"
            />

            <div className="image-percent-input-wrap">
              <input
                type="number"
                min={5}
                max={200}
                step={1}
                value={percentInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  setPercentInput(raw);
                  const num = Number(raw);
                  if (!Number.isNaN(num) && num >= 5 && num <= 200) {
                    setPercent(Math.round(num));
                    updateAttributes({
                      width: `${Math.round(num)}%`,
                      height: null,
                    });
                  }
                }}
                onBlur={() => {
                  const num = Number(percentInput);
                  if (Number.isNaN(num) || num < 5 || num > 200) {
                    setPercentInput(String(percent));
                  } else {
                    applyPercent(num);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const num = Number(percentInput);
                    if (!Number.isNaN(num)) applyPercent(num);
                    setShowControls(false);
                  }
                }}
                aria-label="图片比例百分比"
              />
              <span className="image-percent-suffix">%</span>
            </div>

            <div className="image-preset-btns">
              {QUICK_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`image-preset-btn ${width === `${p}%` ? "active" : ""}`}
                  onClick={() => applyPercent(p)}
                >
                  {p}%
                </button>
              ))}
              <button
                type="button"
                className={`image-preset-btn ${!width && !height ? "active" : ""}`}
                onClick={resetOriginalSize}
                title="恢复原始尺寸"
              >
                <RotateCcw size={11} /> 原始
              </button>
            </div>

            {renderedDims && renderedDims.w > 0 && (
              <span className="image-dims-badge">
                {renderedDims.w} × {renderedDims.h} px
              </span>
            )}
          </div>

          <div className="image-align-row">
            <span className="image-resize-label">对齐方式</span>
            <div className="image-preset-btns">
              <button
                type="button"
                className={`image-preset-btn ${align === "left" ? "active" : ""}`}
                onClick={() => updateAttributes({ align: "left" })}
                title="图片左对齐"
              >
                <AlignLeft size={12} /> 左对齐
              </button>
              <button
                type="button"
                className={`image-preset-btn ${align === "center" ? "active" : ""}`}
                onClick={() => updateAttributes({ align: "center" })}
                title="图片居中对齐"
              >
                <AlignCenter size={12} /> 居中
              </button>
              <button
                type="button"
                className={`image-preset-btn ${align === "right" ? "active" : ""}`}
                onClick={() => updateAttributes({ align: "right" })}
                title="图片右对齐"
              >
                <AlignRight size={12} /> 右对齐
              </button>
            </div>
          </div>

          <div className="local-image-meta-bar">
            <input
              type="text"
              value={alt}
              placeholder="图片说明 (alt)"
              onChange={(e) => updateAttributes({ alt: e.target.value })}
            />
            <input
              type="text"
              value={mdSrc}
              placeholder="图片路径或 URL"
              onChange={(e) =>
                updateAttributes({ mdSrc: e.target.value, src: e.target.value })
              }
            />
            <button type="button" onClick={() => setShowControls(false)}>
              完成
            </button>
          </div>
        </div>
      )}
    </NodeViewWrapper>
  );
};

export const LocalImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      mdSrc: {
        default: null,
        parseHTML: (el) =>
          el.getAttribute("data-md-src") || el.getAttribute("src") || "",
        renderHTML: (attrs) => ({
          "data-md-src": attrs.mdSrc || attrs.src || "",
        }),
      },
      width: {
        default: null,
        parseHTML: (el) => el.getAttribute("width") || null,
        renderHTML: (attrs) => (attrs.width ? { width: attrs.width } : {}),
      },
      height: {
        default: null,
        parseHTML: (el) => el.getAttribute("height") || null,
        renderHTML: (attrs) => (attrs.height ? { height: attrs.height } : {}),
      },
      align: {
        default: "center",
        parseHTML: (el) => {
          const raw =
            el.getAttribute("data-align") ||
            el.parentElement?.getAttribute("align") ||
            "center";
          return ["left", "center", "right"].includes(raw.toLowerCase())
            ? raw.toLowerCase()
            : "center";
        },
        renderHTML: (attrs) =>
          attrs.align && attrs.align !== "center"
            ? { "data-align": attrs.align }
            : {},
      },
      obsidianEmbed: {
        default: false,
        parseHTML: (el) => el.getAttribute("data-obsidian-embed") === "true",
        renderHTML: (attrs) =>
          attrs.obsidianEmbed ? { "data-obsidian-embed": "true" } : {},
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(LocalImageView);
  },
});
