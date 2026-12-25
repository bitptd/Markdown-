import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import katex from "katex";
import mermaid from "mermaid";
import { Code2, Edit3, Table2, Zap } from "lucide-react";
import {
  VIRTUAL_TABLE_HEADER_HEIGHT,
  VIRTUAL_TABLE_ROW_HEIGHT,
  findChunkIndexForLine,
  parseGfmTableRowCells,
  searchChunkedMarkdown,
  splitMarkdownIntoChunks,
  type VirtualChunk,
  type VirtualMarkdownChunk,
  type VirtualSearchMatch,
  type VirtualTableChunk,
} from "../lib/virtualMarkdownChunker";
import { markdownToTiptapHtml } from "../lib/markdownParser";
import { resolveImageDisplaySrc } from "../lib/tauriApi";
import type { OutlineItem, ThemeId, ViewAnchor } from "../types/editor";
import type { SearchMatchSummary } from "./WysiwygEditor";

export interface VirtualMarkdownViewerHandle {
  getViewAnchor: () => ViewAnchor;
  scrollToHeading: (index: number, outlineItem?: OutlineItem) => void;
  scrollToLine: (line: number, viewportOffsetPx?: number) => void;
  setSearch: (params: {
    query: string;
    caseSensitive: boolean;
    useRegex: boolean;
    wholeWord: boolean;
  }) => SearchMatchSummary;
  nextMatch: () => SearchMatchSummary;
  prevMatch: () => SearchMatchSummary;
  clearSearch: () => void;
}

interface VirtualMarkdownViewerProps {
  tabId: string;
  content: string;
  lineCount: number;
  docPath: string | null;
  theme: ThemeId;
  initialAnchor?: ViewAnchor;
  onSwitchToSourceAtLine: (line: number) => void;
  onForceEditableWysiwyg: () => void;
  onSearchSummaryChange: (summary: SearchMatchSummary) => void;
}

const OVERSCAN_PX = 900;
const MAX_HTML_CACHE_SIZE = 48;

interface ActiveSearchState {
  query: string;
  caseSensitive: boolean;
  useRegex: boolean;
  wholeWord: boolean;
  matches: VirtualSearchMatch[];
  total: number;
  activeIndex: number;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildSearchRegex(
  search: ActiveSearchState | null
): RegExp | null {
  if (!search || !search.query) return null;
  let pattern = search.useRegex ? search.query : escapeRegExp(search.query);
  if (search.wholeWord) pattern = `\\b(?:${pattern})\\b`;
  try {
    return new RegExp(pattern, search.caseSensitive ? "g" : "gi");
  } catch {
    return null;
  }
}

/** Lightweight inline markdown renderer for VirtualTable cells (< 0.05ms per row) */
function renderInlineCellHtml(
  raw: string,
  searchRe: RegExp | null,
  isActiveRow: boolean
): string {
  if (!raw) return "";
  let html = escapeHtml(raw);
  // Inline code
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  // Bold + italic
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  html = html.replace(/==([^=]+)==/g, "<mark>$1</mark>");
  html = html.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  // Markdown links [text](url)
  html = html.replace(
    /\[([^\]]+)\]\(([^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noreferrer">$1</a>'
  );
  // Line breaks
  html = html.replace(/&lt;br\s*\/?&gt;/gi, "<br>");

  if (searchRe) {
    // Highlight only text outside HTML tags
    const parts = html.split(/(<[^>]+>)/g);
    for (let i = 0; i < parts.length; i += 2) {
      if (!parts[i]) continue;
      searchRe.lastIndex = 0;
      parts[i] = parts[i].replace(searchRe, (m) =>
        m
          ? `<mark class="virtual-search-hit ${isActiveRow ? "is-active" : ""}">${m}</mark>`
          : m
      );
    }
    html = parts.join("");
  }

  return html;
}

/** Post-process rendered chunk DOM: KaTeX, Mermaid, Local Images, Callouts, Table ColAligns, Search Hits */
function enhanceChunkDom(
  container: HTMLElement,
  docPath: string | null,
  theme: ThemeId,
  searchRe: RegExp | null,
  isActiveMatchChunk: boolean,
  cancelledRef: { current: boolean }
) {
  // 1. Hide HTML comments
  container
    .querySelectorAll('[data-type="html-comment"], [data-type="html-comment-inline"]')
    .forEach((el) => {
      (el as HTMLElement).style.display = "none";
    });

  // 2. Front matter
  container.querySelectorAll('[data-type="front-matter"]').forEach((el) => {
    const yaml = el.getAttribute("data-yaml") || "";
    const details = document.createElement("details");
    details.className = "vp-front-matter";
    const summary = document.createElement("summary");
    summary.textContent = "YAML Front Matter";
    const pre = document.createElement("pre");
    pre.textContent = yaml;
    details.append(summary, pre);
    el.replaceWith(details);
  });

  // 3. Callouts
  container.querySelectorAll('[data-type="callout-block"]').forEach((el) => {
    const type = (el.getAttribute("data-callout-type") || "note").toLowerCase();
    const title = el.getAttribute("data-title") || type.toUpperCase();
    el.className = `callout-block callout-${type}`;
    const header = document.createElement("div");
    header.className = "callout-header";
    header.innerHTML = `<span class="callout-title">${escapeHtml(title)}</span>`;
    el.prepend(header);
  });

  // 4. Details blocks
  container.querySelectorAll('[data-type="details-block"]').forEach((el) => {
    const summaryText = el.getAttribute("data-summary") || "详情";
    const details = document.createElement("details");
    details.className = "vp-details";
    const summary = document.createElement("summary");
    summary.textContent = summaryText;
    details.append(summary);
    while (el.firstChild) details.append(el.firstChild);
    el.replaceWith(details);
  });

  // 5. Footnotes, Wiki links, Tags, Block IDs, Priority & DDL badges
  container.querySelectorAll('[data-type="footnote-ref"]').forEach((el) => {
    const id = el.getAttribute("data-id") || "1";
    el.innerHTML = `<sup>[${escapeHtml(id)}]</sup>`;
  });
  container.querySelectorAll('[data-type="footnote-def"]').forEach((el) => {
    const id = el.getAttribute("data-id") || "1";
    const strong = document.createElement("strong");
    strong.textContent = `[^${id}] `;
    el.prepend(strong);
  });
  container.querySelectorAll('[data-type="wiki-link"]').forEach((el) => {
    el.className = "wiki-link-node";
    el.textContent =
      el.getAttribute("data-alias") || el.getAttribute("data-target") || "";
  });
  container.querySelectorAll('[data-type="obsidian-tag"]').forEach((el) => {
    el.className = "obsidian-tag-node";
    el.textContent = `#${el.getAttribute("data-tag") || ""}`;
  });
  container.querySelectorAll('[data-type="block-id"]').forEach((el) => {
    el.className = "block-id-node";
    el.textContent = `^${el.getAttribute("data-id") || ""}`;
  });
  container.querySelectorAll('[data-type="priority-badge"]').forEach((el) => {
    const lvl = (el.getAttribute("data-level") || "P1").toUpperCase();
    el.className = `priority-badge-node priority-${lvl.toLowerCase()}`;
    el.textContent = lvl;
  });
  container.querySelectorAll('[data-type="ddl-badge"]').forEach((el) => {
    const d = el.getAttribute("data-date") || "";
    el.className = "ddl-badge-node ddl-normal";
    el.textContent = `DDL ${d}`;
  });

  // 6. Task list checkboxes (read-only)
  container.querySelectorAll('li[data-type="taskItem"]').forEach((li) => {
    const checked = li.getAttribute("data-checked") === "true";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = checked;
    cb.disabled = true;
    cb.className = "vp-task-cb";
    li.prepend(cb);
  });

  // 7. Table column alignments (data-col-aligns), custom widths (data-col-widths) & horizontal scroll wrapper
  container.querySelectorAll("table").forEach((tbl) => {
    const raw = tbl.getAttribute("data-col-aligns") || "";
    if (raw) {
      const aligns = raw.split(",").map((s) => s.trim().toLowerCase());
      tbl.querySelectorAll("tr").forEach((tr) => {
        Array.from(tr.children).forEach((cell, idx) => {
          const a = aligns[idx];
          if (a === "left" || a === "center" || a === "right") {
            (cell as HTMLElement).style.textAlign = a;
          }
        });
      });
    }
    const rawWidths = tbl.getAttribute("data-col-widths") || "";
    if (rawWidths) {
      const widths = rawWidths
        .split(",")
        .map((s) => Math.round(Number(s.trim())))
        .filter((n) => n >= 36);
      if (widths.length > 0) {
        const total = widths.reduce((a, b) => a + b, 0);
        tbl.setAttribute("data-has-colwidths", "true");
        (tbl as HTMLElement).style.width = `${total}px`;
        (tbl as HTMLElement).style.tableLayout = "fixed";
        const cg = document.createElement("colgroup");
        widths.forEach((w) => {
          const col = document.createElement("col");
          col.style.width = `${w}px`;
          cg.appendChild(col);
        });
        tbl.prepend(cg);
      }
    }
    if (!tbl.parentElement?.classList.contains("tableWrapper")) {
      const wrap = document.createElement("div");
      wrap.className = "tableWrapper";
      tbl.parentNode?.insertBefore(wrap, tbl);
      wrap.appendChild(tbl);
    }
  });

  // 8. KaTeX math inline & block
  container.querySelectorAll('[data-type="math-inline"]').forEach((el) => {
    const latex = el.getAttribute("data-latex") || "";
    try {
      el.innerHTML = katex.renderToString(latex, {
        displayMode: false,
        throwOnError: false,
      });
    } catch {
      el.textContent = `$${latex}$`;
    }
  });
  container.querySelectorAll('[data-type="math-block"]').forEach((el) => {
    const latex = el.getAttribute("data-latex") || "";
    el.className = "math-block-node";
    try {
      el.innerHTML = katex.renderToString(latex, {
        displayMode: true,
        throwOnError: false,
      });
    } catch {
      el.textContent = `$$${latex}$$`;
    }
  });

  // 9. Mermaid diagrams (lazy async render only when scrolled into view!)
  const mermaidEls = Array.from(
    container.querySelectorAll('[data-type="mermaid-block"]')
  );
  if (mermaidEls.length > 0) {
    mermaid.initialize({
      startOnLoad: false,
      theme: theme === "night" ? "dark" : "default",
      securityLevel: "loose",
    });
    mermaidEls.forEach((el, idx) => {
      const code = el.getAttribute("data-code") || "";
      el.className = "mermaid-block-node vp-mermaid";
      const renderId = `vp-mmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${idx}`;
      mermaid
        .render(renderId, code)
        .then(({ svg }) => {
          if (!cancelledRef.current) {
            el.innerHTML = svg;
          }
        })
        .catch(() => {
          if (!cancelledRef.current) {
            el.innerHTML = `<pre><code>${escapeHtml(code)}</code></pre>`;
          }
        });
    });
  }

  // 10. Resolve local images lazily
  container.querySelectorAll("img").forEach((img) => {
    const mdSrc = img.getAttribute("data-md-src") || img.getAttribute("src") || "";
    const align = img.getAttribute("data-align");
    if (align === "left" || align === "center" || align === "right") {
      img.style.display = "block";
      if (align === "center") {
        img.style.marginLeft = "auto";
        img.style.marginRight = "auto";
      } else if (align === "right") {
        img.style.marginLeft = "auto";
        img.style.marginRight = "0";
      }
    }
    if (
      mdSrc &&
      !mdSrc.startsWith("http://") &&
      !mdSrc.startsWith("https://") &&
      !mdSrc.startsWith("data:")
    ) {
      resolveImageDisplaySrc(docPath, mdSrc)
        .then((resolved) => {
          if (!cancelledRef.current && resolved) {
            img.setAttribute("src", resolved);
          }
        })
        .catch(() => {});
    }
  });

  // 11. Highlight search matches in visible chunk text nodes
  if (searchRe) {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const textNodes: Text[] = [];
    let n: Node | null;
    while ((n = walker.nextNode())) {
      const parentTag = n.parentElement?.tagName;
      if (parentTag === "SCRIPT" || parentTag === "STYLE") continue;
      if (n.textContent && n.textContent.trim().length > 0) {
        textNodes.push(n as Text);
      }
    }
    for (const tn of textNodes) {
      const text = tn.textContent || "";
      searchRe.lastIndex = 0;
      if (!searchRe.test(text)) continue;
      searchRe.lastIndex = 0;

      const frag = document.createDocumentFragment();
      let lastIdx = 0;
      let m: RegExpExecArray | null;
      while ((m = searchRe.exec(text)) !== null) {
        if (m[0].length === 0) {
          searchRe.lastIndex++;
          continue;
        }
        if (m.index > lastIdx) {
          frag.appendChild(document.createTextNode(text.slice(lastIdx, m.index)));
        }
        const mark = document.createElement("mark");
        mark.className = `virtual-search-hit ${isActiveMatchChunk ? "is-active" : ""}`;
        mark.textContent = m[0];
        frag.appendChild(mark);
        lastIdx = m.index + m[0].length;
      }
      if (lastIdx < text.length) {
        frag.appendChild(document.createTextNode(text.slice(lastIdx)));
      }
      tn.parentNode?.replaceChild(frag, tn);
    }
  }
}

const VirtualMarkdownChunkView: React.FC<{
  chunk: VirtualMarkdownChunk;
  top: number;
  html: string;
  docPath: string | null;
  theme: ThemeId;
  searchRe: RegExp | null;
  isActiveMatchChunk: boolean;
  onMeasured: (chunkIndex: number, height: number) => void;
  chunkIndex: number;
  onDoubleClickLine: (line: number) => void;
}> = React.memo(
  ({
    chunk,
    top,
    html,
    docPath,
    theme,
    searchRe,
    isActiveMatchChunk,
    onMeasured,
    chunkIndex,
    onDoubleClickLine,
  }) => {
    const hostRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
      const el = hostRef.current;
      if (!el) return;
      const cancelledRef = { current: false };
      el.innerHTML = html;
      enhanceChunkDom(
        el,
        docPath,
        theme,
        searchRe,
        isActiveMatchChunk,
        cancelledRef
      );

      const report = () => {
        if (cancelledRef.current || !hostRef.current) return;
        const h = Math.ceil(hostRef.current.getBoundingClientRect().height);
        if (h > 0) onMeasured(chunkIndex, h);
      };
      report();

      let ro: ResizeObserver | null = null;
      if (typeof ResizeObserver !== "undefined") {
        ro = new ResizeObserver(report);
        ro.observe(el);
      }

      return () => {
        cancelledRef.current = true;
        if (ro) ro.disconnect();
      };
    }, [html, docPath, theme, searchRe, isActiveMatchChunk, chunkIndex, onMeasured]);

    const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
      const rect = hostRef.current?.getBoundingClientRect();
      if (!rect || rect.height <= 0) {
        onDoubleClickLine(chunk.startLine);
        return;
      }
      const ratio = Math.min(
        1,
        Math.max(0, (e.clientY - rect.top) / rect.height)
      );
      const targetLine = Math.round(
        chunk.startLine + ratio * (chunk.endLine - chunk.startLine)
      );
      onDoubleClickLine(targetLine);
    };

    return (
      <div
        className="vp-chunk-slot"
        style={{ transform: `translateY(${top}px)` }}
        onDoubleClick={handleDoubleClick}
        title="双击任意位置跳转至该行源码编辑"
      >
        <div ref={hostRef} className="markdown-body tiptap-editor-root vp-chunk-body" />
      </div>
    );
  }
);

const VirtualTableChunkView: React.FC<{
  chunk: VirtualTableChunk;
  content: string;
  top: number;
  scrollTop: number;
  viewportHeight: number;
  searchRe: RegExp | null;
  activeMatchLine: number | null;
  onMeasured: (chunkIndex: number, height: number) => void;
  chunkIndex: number;
  onDoubleClickLine: (line: number) => void;
}> = React.memo(
  ({
    chunk,
    content,
    top,
    scrollTop,
    viewportHeight,
    searchRe,
    activeMatchLine,
    onMeasured,
    chunkIndex,
    onDoubleClickLine,
  }) => {
    const totalRows = chunk.rowStartOffsets.length;
    const bodyHeight = totalRows * VIRTUAL_TABLE_ROW_HEIGHT;
    const blockHeight = VIRTUAL_TABLE_HEADER_HEIGHT + bodyHeight + 36;

    useEffect(() => {
      onMeasured(chunkIndex, blockHeight);
    }, [chunkIndex, blockHeight, onMeasured]);

    // Compute visible row range relative to viewport!
    const tableBodyTop = top + VIRTUAL_TABLE_HEADER_HEIGHT + 28;
    const relTop = scrollTop - tableBodyTop;
    const overscanRows = 12;
    const startRow = Math.max(
      0,
      Math.floor(relTop / VIRTUAL_TABLE_ROW_HEIGHT) - overscanRows
    );
    const endRow = Math.min(
      totalRows - 1,
      Math.ceil((relTop + viewportHeight) / VIRTUAL_TABLE_ROW_HEIGHT) +
        overscanRows
    );

    const colCount = chunk.headers.length;
    const topSpacerH = startRow * VIRTUAL_TABLE_ROW_HEIGHT;
    const bottomSpacerH = Math.max(
      0,
      (totalRows - 1 - endRow) * VIRTUAL_TABLE_ROW_HEIGHT
    );

    const visibleRows: {
      rowIdx: number;
      lineNum: number;
      cells: string[];
    }[] = [];

    for (let r = startRow; r <= endRow; r++) {
      const rawLine = content.slice(
        chunk.rowStartOffsets[r],
        chunk.rowEndOffsets[r]
      );
      const parsed = parseGfmTableRowCells(rawLine);
      while (parsed.length < colCount) parsed.push("");
      visibleRows.push({
        rowIdx: r,
        lineNum: chunk.rowLineNumbers[r],
        cells: parsed,
      });
    }

    return (
      <div
        className="vp-chunk-slot vp-table-slot"
        style={{ transform: `translateY(${top}px)`, height: `${blockHeight}px` }}
      >
        <div className="vp-table-meta-bar">
          <Table2 size={13} />
          <span>
            虚拟化大表格（共 {totalRows.toLocaleString()} 行 × {colCount} 列）·
            双击任意行跳转源码编辑
          </span>
        </div>
        <div className="markdown-body tiptap-editor-root">
          <div className="tableWrapper vp-virtual-table-wrap">
            <table
              className="vp-virtual-table"
              data-table-align={chunk.tableAlign || undefined}
            >
              <thead>
                <tr style={{ height: `${VIRTUAL_TABLE_HEADER_HEIGHT}px` }}>
                  {chunk.headers.map((h, ci) => (
                    <th
                      key={ci}
                      style={{
                        textAlign: chunk.alignments[ci] || "left",
                      }}
                      dangerouslySetInnerHTML={{
                        __html: renderInlineCellHtml(h, searchRe, false),
                      }}
                    />
                  ))}
                </tr>
              </thead>
              <tbody>
                {topSpacerH > 0 && (
                  <tr className="vp-spacer-row" aria-hidden="true">
                    <td colSpan={colCount} style={{ height: `${topSpacerH}px` }} />
                  </tr>
                )}
                {visibleRows.map((row) => {
                  const isActiveRow = activeMatchLine === row.lineNum;
                  return (
                    <tr
                      key={row.rowIdx}
                      className={isActiveRow ? "vp-table-row-hit" : undefined}
                      style={{ height: `${VIRTUAL_TABLE_ROW_HEIGHT}px` }}
                      onDoubleClick={() => onDoubleClickLine(row.lineNum)}
                      title={`第 ${row.lineNum} 行（双击跳转源码编辑）`}
                    >
                      {row.cells.slice(0, colCount).map((cellText, ci) => (
                        <td
                          key={ci}
                          style={{
                            textAlign: chunk.alignments[ci] || undefined,
                          }}
                          dangerouslySetInnerHTML={{
                            __html: renderInlineCellHtml(
                              cellText,
                              searchRe,
                              isActiveRow
                            ),
                          }}
                        />
                      ))}
                    </tr>
                  );
                })}
                {bottomSpacerH > 0 && (
                  <tr className="vp-spacer-row" aria-hidden="true">
                    <td
                      colSpan={colCount}
                      style={{ height: `${bottomSpacerH}px` }}
                    />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }
);

export const VirtualMarkdownViewer = forwardRef<
  VirtualMarkdownViewerHandle,
  VirtualMarkdownViewerProps
>(
  (
    {
      tabId,
      content,
      lineCount,
      docPath,
      theme,
      initialAnchor,
      onSwitchToSourceAtLine,
      onForceEditableWysiwyg,
      onSearchSummaryChange,
    },
    ref
  ) => {
    const scrollerRef = useRef<HTMLDivElement>(null);
    const chunked = useMemo(() => splitMarkdownIntoChunks(content), [content]);
    const htmlCacheRef = useRef<Map<number, string>>(new Map());
    const heightsRef = useRef<number[]>([]);
    const [layoutVersion, setLayoutVersion] = useState(0);
    const [scrollTop, setScrollTop] = useState(0);
    const [viewportHeight, setViewportHeight] = useState(760);
    const [searchState, setSearchState] = useState<ActiveSearchState | null>(
      null
    );
    const appliedAnchorTabRef = useRef<string | null>(null);

    // Reset caches when tab or content changes
    useMemo(() => {
      htmlCacheRef.current = new Map();
      heightsRef.current = chunked.chunks.map((c) => c.estimatedHeight);
    }, [chunked]);

    const { offsets, totalHeight } = useMemo(() => {
      void layoutVersion;
      const hs = heightsRef.current;
      const offs = new Array<number>(chunked.chunks.length);
      let acc = 0;
      for (let i = 0; i < chunked.chunks.length; i++) {
        offs[i] = acc;
        acc += hs[i] || chunked.chunks[i].estimatedHeight;
      }
      return { offsets: offs, totalHeight: Math.max(acc, 200) };
    }, [chunked, layoutVersion]);

    const offsetsRef = useRef(offsets);
    offsetsRef.current = offsets;
    const totalHeightRef = useRef(totalHeight);
    totalHeightRef.current = totalHeight;

    const getChunkHtml = useCallback(
      (chunk: VirtualMarkdownChunk): string => {
        const cache = htmlCacheRef.current;
        const existing = cache.get(chunk.id);
        if (existing !== undefined) {
          // Refresh LRU order
          cache.delete(chunk.id);
          cache.set(chunk.id, existing);
          return existing;
        }
        const slice = content.slice(chunk.startOffset, chunk.endOffset);
        const rendered = markdownToTiptapHtml(slice);
        cache.set(chunk.id, rendered);
        if (cache.size > MAX_HTML_CACHE_SIZE) {
          const oldestKey = cache.keys().next().value;
          if (oldestKey !== undefined) cache.delete(oldestKey);
        }
        return rendered;
      },
      [content]
    );

    const handleMeasured = useCallback((chunkIndex: number, height: number) => {
      const prev = heightsRef.current[chunkIndex] || 0;
      if (Math.abs(height - prev) >= 3) {
        heightsRef.current[chunkIndex] = height;
        setLayoutVersion((v) => v + 1);
      }
    }, []);

    // Measure viewport height on mount & resize
    useEffect(() => {
      const el = scrollerRef.current;
      if (!el) return;
      const updateSize = () => setViewportHeight(el.clientHeight || 760);
      updateSize();
      const ro =
        typeof ResizeObserver !== "undefined"
          ? new ResizeObserver(updateSize)
          : null;
      if (ro) ro.observe(el);
      return () => {
        if (ro) ro.disconnect();
      };
    }, []);

    const scrollToLineImpl = useCallback(
      (line: number, viewportOffsetPx = 64) => {
        const scroller = scrollerRef.current;
        if (!scroller || chunked.chunks.length === 0) return;
        const clampedLine = Math.min(
          Math.max(1, line),
          Math.max(1, chunked.lineCount)
        );
        const idx = findChunkIndexForLine(chunked.chunks, clampedLine);
        if (idx < 0) return;

        const chunk = chunked.chunks[idx];
        const chunkTop = offsetsRef.current[idx] || 0;
        let targetY = chunkTop;

        if (chunk.kind === "virtual-table") {
          const rowOffset = Math.max(0, clampedLine - chunk.startLine - 2);
          targetY =
            chunkTop +
            VIRTUAL_TABLE_HEADER_HEIGHT +
            28 +
            rowOffset * VIRTUAL_TABLE_ROW_HEIGHT;
        } else {
          const span = Math.max(1, chunk.endLine - chunk.startLine);
          const ratio = (clampedLine - chunk.startLine) / span;
          const h = heightsRef.current[idx] || chunk.estimatedHeight;
          targetY = chunkTop + ratio * h;
        }

        const nextScrollTop = Math.max(0, Math.round(targetY - viewportOffsetPx));
        scroller.scrollTop = nextScrollTop;
        setScrollTop(nextScrollTop);
      },
      [chunked]
    );

    // Restore initialAnchor when switching from Source mode to Virtual Preview!
    useEffect(() => {
      const key = `${tabId}:${initialAnchor?.line ?? ""}`;
      if (appliedAnchorTabRef.current === key) return;
      appliedAnchorTabRef.current = key;
      if (initialAnchor && initialAnchor.line > 1) {
        requestAnimationFrame(() => {
          scrollToLineImpl(
            initialAnchor.line,
            initialAnchor.viewportOffsetPx || 64
          );
        });
      }
    }, [tabId, initialAnchor, scrollToLineImpl]);

    // Scroll handler throttled via rAF
    const rafScrollRef = useRef<number | null>(null);
    const handleScroll = useCallback(() => {
      if (rafScrollRef.current !== null) return;
      rafScrollRef.current = requestAnimationFrame(() => {
        rafScrollRef.current = null;
        if (scrollerRef.current) {
          setScrollTop(scrollerRef.current.scrollTop);
        }
      });
    }, []);

    useEffect(() => {
      return () => {
        if (rafScrollRef.current !== null) {
          cancelAnimationFrame(rafScrollRef.current);
        }
      };
    }, []);

    // Binary search visible chunk index range
    const { visibleStart, visibleEnd } = useMemo(() => {
      const count = chunked.chunks.length;
      if (count === 0) return { visibleStart: 0, visibleEnd: -1 };
      const minY = Math.max(0, scrollTop - OVERSCAN_PX);
      const maxY = scrollTop + viewportHeight + OVERSCAN_PX;

      // Find first chunk whose bottom >= minY
      let lo = 0;
      let hi = count - 1;
      let start = count - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        const bottom =
          offsets[mid] +
          (heightsRef.current[mid] || chunked.chunks[mid].estimatedHeight);
        if (bottom >= minY) {
          start = mid;
          hi = mid - 1;
        } else {
          lo = mid + 1;
        }
      }

      let end = start;
      while (end + 1 < count && offsets[end + 1] <= maxY) {
        end++;
      }
      return { visibleStart: start, visibleEnd: end };
    }, [chunked, offsets, scrollTop, viewportHeight]);

    const searchRe = useMemo(() => buildSearchRegex(searchState), [searchState]);
    const activeMatch =
      searchState &&
      searchState.activeIndex >= 0 &&
      searchState.activeIndex < searchState.matches.length
        ? searchState.matches[searchState.activeIndex]
        : null;
    const activeMatchChunkIdx = activeMatch
      ? findChunkIndexForLine(chunked.chunks, activeMatch.line)
      : -1;

    useImperativeHandle(
      ref,
      () => ({
        getViewAnchor: (): ViewAnchor => {
          const scroller = scrollerRef.current;
          const st = scroller ? scroller.scrollTop : 0;
          const maxScroll = Math.max(
            1,
            totalHeightRef.current - (scroller?.clientHeight || 760)
          );
          const scrollRatio = Math.min(1, Math.max(0, st / maxScroll));

          // Find chunk at viewport top + 36px
          const probeY = st + 36;
          const offs = offsetsRef.current;
          let lo = 0;
          let hi = chunked.chunks.length - 1;
          let idx = 0;
          while (lo <= hi) {
            const mid = (lo + hi) >>> 1;
            if (offs[mid] <= probeY) {
              idx = mid;
              lo = mid + 1;
            } else {
              hi = mid - 1;
            }
          }

          const chunk = chunked.chunks[idx];
          if (!chunk) {
            return {
              line: 1,
              scrollRatio,
              viewportOffsetPx: 36,
              hasCursor: false,
            };
          }

          let line = chunk.startLine;
          if (chunk.kind === "virtual-table") {
            const rel = Math.max(
              0,
              probeY - (offs[idx] + VIRTUAL_TABLE_HEADER_HEIGHT + 28)
            );
            const rowIdx = Math.min(
              chunk.rowLineNumbers.length - 1,
              Math.floor(rel / VIRTUAL_TABLE_ROW_HEIGHT)
            );
            line = chunk.rowLineNumbers[Math.max(0, rowIdx)] || chunk.startLine;
          } else {
            const h = Math.max(1, heightsRef.current[idx] || chunk.estimatedHeight);
            const ratio = Math.min(1, Math.max(0, (probeY - offs[idx]) / h));
            line = Math.round(
              chunk.startLine + ratio * (chunk.endLine - chunk.startLine)
            );
          }

          return {
            line: Math.max(1, line),
            scrollRatio,
            viewportOffsetPx: 36,
            hasCursor: false,
          };
        },

        scrollToHeading: (_index: number, outlineItem?: OutlineItem) => {
          if (outlineItem?.line) {
            scrollToLineImpl(outlineItem.line, 40);
          }
        },

        scrollToLine: (line: number, viewportOffsetPx = 64) => {
          scrollToLineImpl(line, viewportOffsetPx);
        },

        setSearch: (params) => {
          if (!params.query) {
            setSearchState(null);
            const empty = { activeIndex: -1, total: 0 };
            onSearchSummaryChange(empty);
            return empty;
          }
          const res = searchChunkedMarkdown(content, chunked.lineStarts, params);
          const nextIdx = res.matches.length > 0 ? 0 : -1;
          setSearchState({
            ...params,
            matches: res.matches,
            total: res.total,
            activeIndex: nextIdx,
          });
          if (nextIdx >= 0) {
            scrollToLineImpl(res.matches[0].line, 120);
          }
          const summary = { activeIndex: nextIdx, total: res.total };
          onSearchSummaryChange(summary);
          return summary;
        },

        nextMatch: () => {
          if (!searchState || searchState.matches.length === 0) {
            return { activeIndex: -1, total: 0 };
          }
          const nextIdx =
            (searchState.activeIndex + 1) % searchState.matches.length;
          const next = { ...searchState, activeIndex: nextIdx };
          setSearchState(next);
          scrollToLineImpl(next.matches[nextIdx].line, 120);
          const summary = { activeIndex: nextIdx, total: next.total };
          onSearchSummaryChange(summary);
          return summary;
        },

        prevMatch: () => {
          if (!searchState || searchState.matches.length === 0) {
            return { activeIndex: -1, total: 0 };
          }
          const nextIdx =
            (searchState.activeIndex - 1 + searchState.matches.length) %
            searchState.matches.length;
          const next = { ...searchState, activeIndex: nextIdx };
          setSearchState(next);
          scrollToLineImpl(next.matches[nextIdx].line, 120);
          const summary = { activeIndex: nextIdx, total: next.total };
          onSearchSummaryChange(summary);
          return summary;
        },

        clearSearch: () => {
          setSearchState(null);
          onSearchSummaryChange({ activeIndex: -1, total: 0 });
        },
      }),
      [chunked, content, onSearchSummaryChange, scrollToLineImpl, searchState]
    );

    const visibleItems: React.ReactNode[] = [];
    for (let idx = visibleStart; idx <= visibleEnd; idx++) {
      const chunk: VirtualChunk = chunked.chunks[idx];
      if (!chunk) continue;
      if (chunk.kind === "virtual-table") {
        visibleItems.push(
          <VirtualTableChunkView
            key={`vt-${chunk.id}`}
            chunk={chunk}
            content={content}
            top={offsets[idx]}
            scrollTop={scrollTop}
            viewportHeight={viewportHeight}
            searchRe={searchRe}
            activeMatchLine={activeMatch ? activeMatch.line : null}
            onMeasured={handleMeasured}
            chunkIndex={idx}
            onDoubleClickLine={onSwitchToSourceAtLine}
          />
        );
      } else {
        visibleItems.push(
          <VirtualMarkdownChunkView
            key={`md-${chunk.id}`}
            chunk={chunk}
            top={offsets[idx]}
            html={getChunkHtml(chunk)}
            docPath={docPath}
            theme={theme}
            searchRe={searchRe}
            isActiveMatchChunk={activeMatchChunkIdx === idx}
            onMeasured={handleMeasured}
            chunkIndex={idx}
            onDoubleClickLine={onSwitchToSourceAtLine}
          />
        );
      }
    }

    return (
      <div className="vp-shell">
        <div className="vp-banner" role="status">
          <div className="vp-banner-left">
            <Zap size={14} className="vp-banner-icon" />
            <span>
              <strong>极速只读渲染模式</strong>（共{" "}
              {lineCount.toLocaleString()} 行）· 双击任意段落/表格行或按{" "}
              <kbd>Ctrl+/</kbd> 直达对应行源码编辑
            </span>
          </div>
          <div className="vp-banner-actions">
            <button
              type="button"
              className="vp-banner-btn primary"
              onClick={() => {
                const anchor =
                  scrollerRef.current && offsetsRef.current.length > 0
                    ? (() => {
                        const probeY = scrollerRef.current.scrollTop + 36;
                        let best = 0;
                        for (let i = 0; i < offsetsRef.current.length; i++) {
                          if (offsetsRef.current[i] <= probeY) best = i;
                          else break;
                        }
                        return chunked.chunks[best]?.startLine || 1;
                      })()
                    : 1;
                onSwitchToSourceAtLine(anchor);
              }}
              title="切换到 CodeMirror 6 极速源码模式编辑（保持当前行位置）"
            >
              <Code2 size={13} />
              <span>源码编辑</span>
            </button>
            <button
              type="button"
              className="vp-banner-btn ghost"
              onClick={onForceEditableWysiwyg}
              title="强制切换为可编辑的所见即所得模式（超过 1 万行的文档可能会明显卡顿）"
            >
              <Edit3 size={13} />
              <span>切换可编辑模式（可能卡顿）</span>
            </button>
          </div>
        </div>

        <div
          ref={scrollerRef}
          className="editor-scroll-container vp-scroll-container"
          onScroll={handleScroll}
        >
          <div
            className="editor-page-canvas vp-virtual-canvas"
            style={{ height: `${totalHeight}px` }}
          >
            {visibleItems}
          </div>
        </div>
      </div>
    );
  }
);

VirtualMarkdownViewer.displayName = "VirtualMarkdownViewer";
