import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import { EditorState } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import {
  defaultHighlightStyle,
  syntaxHighlighting,
  bracketMatching,
} from "@codemirror/language";
import {
  SearchQuery,
  setSearchQuery,
  findNext,
  findPrevious,
  replaceNext,
  replaceAll,
  search,
} from "@codemirror/search";
import {
  computeDocStats,
  extractOutlineFromMarkdown,
} from "../lib/outlineAndStats";
import { isTauriEnv, saveImageFromBase64 } from "../lib/tauriApi";
import type { DocStats, OutlineItem, ViewAnchor } from "../types/editor";
import type { SearchMatchSummary } from "./WysiwygEditor";

export interface SourceEditorHandle {
  getMarkdown: () => string;
  getViewAnchor: () => ViewAnchor;
  scrollToLine: (line: number) => void;
  setSearch: (params: {
    query: string;
    caseSensitive: boolean;
    useRegex: boolean;
    wholeWord: boolean;
  }) => SearchMatchSummary;
  nextMatch: () => SearchMatchSummary;
  prevMatch: () => SearchMatchSummary;
  replaceCurrent: (replacement: string) => SearchMatchSummary;
  replaceAll: (replacement: string) => SearchMatchSummary;
  clearSearch: () => void;
  insertImage: (mdSrc: string, alt?: string) => void;
  insertMarkdownSnippet: (markdown: string) => void;
  runAction: (action: string, payload?: unknown) => void;
  focus: () => void;
}

interface SourceEditorProps {
  tabId: string;
  revision: number;
  initialContent: string;
  initialAnchor?: ViewAnchor;
  docPath: string | null;
  typewriterMode: boolean;
  onDirty: () => void;
  onOutlineChange: (outline: OutlineItem[]) => void;
  onStatsChange: (stats: DocStats) => void;
  onSearchSummaryChange: (summary: SearchMatchSummary) => void;
  onCursorLineChange: (line: number, col: number) => void;
  onToast: (message: string) => void;
}

function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function countMatchesInState(
  state: EditorState,
  query: SearchQuery
): SearchMatchSummary {
  if (!query.search || !query.valid) {
    return { activeIndex: -1, total: 0 };
  }
  const cursor = query.getCursor(state);
  const selFrom = state.selection.main.from;
  let total = 0;
  let activeIndex = -1;
  const MAX_COUNT = 10000;

  let step = cursor.next();
  while (!step.done && total < MAX_COUNT) {
    if (activeIndex === -1 && step.value.from >= selFrom) {
      activeIndex = total;
    }
    total++;
    step = cursor.next();
  }
  if (total > 0 && activeIndex === -1) {
    activeIndex = 0;
  }
  return { activeIndex, total };
}

export const SourceEditor = forwardRef<SourceEditorHandle, SourceEditorProps>(
  (
    {
      tabId,
      revision,
      initialContent,
      initialAnchor,
      docPath,
      typewriterMode,
      onDirty,
      onOutlineChange,
      onStatsChange,
      onSearchSummaryChange,
      onCursorLineChange,
      onToast,
    },
    ref
  ) => {
    const hostRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const suppressRef = useRef(false);
    const debounceRef = useRef<number | null>(null);
    const currentQueryRef = useRef<SearchQuery | null>(null);
    const docPathRef = useRef(docPath);
    const typewriterRef = useRef(typewriterMode);
    const callbacksRef = useRef({
      onDirty,
      onOutlineChange,
      onStatsChange,
      onSearchSummaryChange,
      onCursorLineChange,
      onToast,
    });

    docPathRef.current = docPath;
    typewriterRef.current = typewriterMode;
    callbacksRef.current = {
      onDirty,
      onOutlineChange,
      onStatsChange,
      onSearchSummaryChange,
      onCursorLineChange,
      onToast,
    };

    useEffect(() => {
      if (!hostRef.current) return;

      const updateListener = EditorView.updateListener.of((update) => {
        if (update.selectionSet) {
          const head = update.state.selection.main.head;
          const line = update.state.doc.lineAt(head);
          callbacksRef.current.onCursorLineChange(line.number, head - line.from + 1);

          if (typewriterRef.current) {
            update.view.dispatch({
              effects: EditorView.scrollIntoView(head, { y: "center" }),
            });
          }
        }

        if (update.docChanged && !suppressRef.current) {
          callbacksRef.current.onDirty();
          if (debounceRef.current) window.clearTimeout(debounceRef.current);
          debounceRef.current = window.setTimeout(() => {
            const text = update.state.doc.toString();
            callbacksRef.current.onOutlineChange(extractOutlineFromMarkdown(text));
            callbacksRef.current.onStatsChange(computeDocStats(text));
            if (currentQueryRef.current?.search) {
              callbacksRef.current.onSearchSummaryChange(
                countMatchesInState(update.state, currentQueryRef.current)
              );
            }
          }, 300);
        }
      });

      const pasteImageHandler = EditorView.domEventHandlers({
        paste: (event, view) => {
          const items = event.clipboardData?.items;
          if (!items) return false;
          for (const item of Array.from(items)) {
            if (item.type.startsWith("image/")) {
              const file = item.getAsFile();
              if (file) {
                event.preventDefault();
                const ext =
                  item.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
                void (async () => {
                  try {
                    const b64 = await fileToBase64(file);
                    let mdSrc = b64;
                    if (isTauriEnv()) {
                      const saved = await saveImageFromBase64(
                        docPathRef.current,
                        b64,
                        ext
                      );
                      mdSrc = saved.relativePath;
                      onToast(`图片已保存到 ${saved.relativePath}`);
                    }
                    const snippet = `![image](${mdSrc})`;
                    const { from, to } = view.state.selection.main;
                    view.dispatch({
                      changes: { from, to, insert: snippet },
                      selection: { anchor: from + snippet.length },
                    });
                  } catch (err) {
                    onToast(`图片保存失败: ${String(err)}`);
                  }
                })();
                return true;
              }
            }
          }
          return false;
        },
      });

      const state = EditorState.create({
        doc: initialContent,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          drawSelection(),
          history(),
          bracketMatching(),
          EditorView.lineWrapping,
          markdown({ base: markdownLanguage, codeLanguages: languages }),
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          search({ top: true }),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          updateListener,
          pasteImageHandler,
          EditorView.theme({
            "&": {
              height: "100%",
              fontSize: "15px",
              backgroundColor: "transparent",
              color: "var(--fg)",
            },
            ".cm-scroller": {
              fontFamily:
                '"Cascadia Code", "JetBrains Mono", Consolas, "PingFang SC", "Microsoft YaHei", monospace',
              lineHeight: "1.75",
              padding: "24px 0 120px",
            },
            ".cm-content": {
              maxWidth: "920px",
              margin: "0 auto",
              padding: "0 32px",
              caretColor: "var(--accent)",
            },
            ".cm-gutters": {
              backgroundColor: "transparent",
              color: "var(--muted)",
              borderRight: "1px solid var(--border)",
              paddingRight: "8px",
            },
            ".cm-activeLine": {
              backgroundColor: "var(--active-line)",
            },
            ".cm-activeLineGutter": {
              backgroundColor: "transparent",
              color: "var(--fg)",
              fontWeight: "600",
            },
            ".cm-searchMatch": {
              backgroundColor: "rgba(250, 204, 21, 0.35)",
              borderRadius: "2px",
            },
            ".cm-searchMatch.cm-searchMatch-selected": {
              backgroundColor: "rgba(249, 115, 22, 0.55)",
              outline: "1px solid rgba(234, 88, 12, 0.9)",
            },
            // Hide built-in CM search panel since we use our unified SearchBar
            ".cm-panels": {
              display: "none !important",
            },
          }),
        ],
      });

      const view = new EditorView({ state, parent: hostRef.current });
      viewRef.current = view;

      // Initial outline & stats
      onOutlineChange(extractOutlineFromMarkdown(initialContent));
      onStatsChange(computeDocStats(initialContent));

      // Restore exact line, cursor, and vertical scroll alignment when switching from WYSIWYG or returning to tab
      if (initialAnchor) {
        requestAnimationFrame(() => {
          if (viewRef.current !== view) return;
          const totalLines = view.state.doc.lines;
          const clampedLine = Math.min(
            Math.max(1, initialAnchor.line || 1),
            totalLines
          );
          const lineInfo = view.state.doc.line(clampedLine);
          const desiredOffset = Math.min(
            Math.max(initialAnchor.viewportOffsetPx, 20),
            Math.max(20, view.scrollDOM.clientHeight - 80)
          );

          view.dispatch({
            selection: { anchor: lineInfo.from },
            effects: EditorView.scrollIntoView(lineInfo.from, {
              y: "start",
              yMargin: desiredOffset,
            }),
          });

          // Fine-tune exact pixel offset using real measured viewport coordinates
          requestAnimationFrame(() => {
            if (viewRef.current !== view) return;
            const coords = view.coordsAtPos(lineInfo.from);
            if (coords) {
              const scrollerRect = view.scrollDOM.getBoundingClientRect();
              const delta = coords.top - (scrollerRect.top + desiredOffset);
              if (Math.abs(delta) > 2) {
                view.scrollDOM.scrollTop += delta;
              }
            }
          });
        });
      }

      return () => {
        if (debounceRef.current) window.clearTimeout(debounceRef.current);
        view.destroy();
        viewRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tabId, revision]);

    const wrapSelection = (before: string, after = before, placeholder = "文本") => {
      const view = viewRef.current;
      if (!view) return;
      const { from, to } = view.state.selection.main;
      const selected = view.state.sliceDoc(from, to) || placeholder;
      const insert = `${before}${selected}${after}`;
      view.dispatch({
        changes: { from, to, insert },
        selection: {
          anchor: from + before.length,
          head: from + before.length + selected.length,
        },
      });
      view.focus();
    };

    const insertAtCursor = (snippet: string) => {
      const view = viewRef.current;
      if (!view) return;
      const { from, to } = view.state.selection.main;
      view.dispatch({
        changes: { from, to, insert: snippet },
        selection: { anchor: from + snippet.length },
      });
      view.focus();
    };

    useImperativeHandle(
      ref,
      () => ({
        getMarkdown: () => viewRef.current?.state.doc.toString() ?? initialContent,

        getViewAnchor: (): ViewAnchor => {
          const view = viewRef.current;
          if (!view) {
            return {
              line: 1,
              scrollRatio: 0,
              viewportOffsetPx: 36,
              hasCursor: false,
            };
          }

          const scroller = view.scrollDOM;
          const scrollRatio =
            scroller.scrollTop /
            Math.max(1, scroller.scrollHeight - scroller.clientHeight);
          const scrollerRect = scroller.getBoundingClientRect();

          // 1. Prefer cursor line if cursor is currently visible in the viewport
          const head = view.state.selection.main.head;
          const cursorCoords = view.coordsAtPos(head);
          if (
            cursorCoords &&
            cursorCoords.top >= scrollerRect.top - 10 &&
            cursorCoords.top <= scrollerRect.bottom - 10
          ) {
            const lineNum = view.state.doc.lineAt(head).number;
            return {
              line: lineNum,
              scrollRatio,
              viewportOffsetPx: Math.max(20, cursorCoords.top - scrollerRect.top),
              hasCursor: true,
            };
          }

          // 2. Otherwise use the topmost visible line in CodeMirror's virtualized viewport
          const topBlock = view.lineBlockAtHeight(scroller.scrollTop + 24);
          const topLine = view.state.doc.lineAt(topBlock.from).number;
          return {
            line: topLine,
            scrollRatio,
            viewportOffsetPx: 24,
            hasCursor: false,
          };
        },

        scrollToLine: (lineNumber: number) => {
          const view = viewRef.current;
          if (!view) return;
          const clamped = Math.min(
            Math.max(1, lineNumber),
            view.state.doc.lines
          );
          const line = view.state.doc.line(clamped);
          view.dispatch({
            selection: { anchor: line.from },
            effects: EditorView.scrollIntoView(line.from, { y: "center" }),
          });
          view.focus();
        },

        setSearch: (params) => {
          const view = viewRef.current;
          if (!view) return { activeIndex: -1, total: 0 };
          const sq = new SearchQuery({
            search: params.query,
            caseSensitive: params.caseSensitive,
            regexp: params.useRegex,
            wholeWord: params.wholeWord,
          });
          currentQueryRef.current = sq;
          view.dispatch({ effects: setSearchQuery.of(sq) });
          if (params.query && sq.valid) {
            findNext(view);
          }
          const summary = countMatchesInState(view.state, sq);
          onSearchSummaryChange(summary);
          return summary;
        },

        nextMatch: () => {
          const view = viewRef.current;
          if (!view || !currentQueryRef.current) {
            return { activeIndex: -1, total: 0 };
          }
          findNext(view);
          const summary = countMatchesInState(
            view.state,
            currentQueryRef.current
          );
          onSearchSummaryChange(summary);
          return summary;
        },

        prevMatch: () => {
          const view = viewRef.current;
          if (!view || !currentQueryRef.current) {
            return { activeIndex: -1, total: 0 };
          }
          findPrevious(view);
          const summary = countMatchesInState(
            view.state,
            currentQueryRef.current
          );
          onSearchSummaryChange(summary);
          return summary;
        },

        replaceCurrent: (replacement: string) => {
          const view = viewRef.current;
          const cur = currentQueryRef.current;
          if (!view || !cur) return { activeIndex: -1, total: 0 };
          const updated = new SearchQuery({
            search: cur.search,
            replace: replacement,
            caseSensitive: cur.caseSensitive,
            regexp: cur.regexp,
            wholeWord: cur.wholeWord,
          });
          currentQueryRef.current = updated;
          view.dispatch({ effects: setSearchQuery.of(updated) });
          replaceNext(view);
          const summary = countMatchesInState(view.state, updated);
          onSearchSummaryChange(summary);
          return summary;
        },

        replaceAll: (replacement: string) => {
          const view = viewRef.current;
          const cur = currentQueryRef.current;
          if (!view || !cur) return { activeIndex: -1, total: 0 };
          const updated = new SearchQuery({
            search: cur.search,
            replace: replacement,
            caseSensitive: cur.caseSensitive,
            regexp: cur.regexp,
            wholeWord: cur.wholeWord,
          });
          currentQueryRef.current = updated;
          view.dispatch({ effects: setSearchQuery.of(updated) });
          replaceAll(view);
          const summary = countMatchesInState(view.state, updated);
          onSearchSummaryChange(summary);
          return summary;
        },

        clearSearch: () => {
          const view = viewRef.current;
          if (!view) return;
          const empty = new SearchQuery({ search: "" });
          currentQueryRef.current = empty;
          const mainSel = view.state.selection.main;
          view.dispatch({
            effects: setSearchQuery.of(empty),
            // Collapse match selection highlight while keeping cursor position
            selection: mainSel.empty ? undefined : { anchor: mainSel.head },
          });
          onSearchSummaryChange({ activeIndex: -1, total: 0 });
        },

        insertImage: (mdSrc: string, alt = "image") => {
          insertAtCursor(`![${alt}](${mdSrc})`);
        },

        insertMarkdownSnippet: (snippet: string) => {
          insertAtCursor(`\n${snippet}\n`);
        },

        runAction: (action: string, payload?: unknown) => {
          switch (action) {
            case "bold":
              wrapSelection("**", "**", "加粗文本");
              break;
            case "italic":
              wrapSelection("*", "*", "斜体文本");
              break;
            case "strike":
              wrapSelection("~~", "~~", "删除线");
              break;
            case "code":
              wrapSelection("`", "`", "code");
              break;
            case "highlight":
              wrapSelection("==", "==", "高亮文本");
              break;
            case "heading": {
              const lvl = Number(payload) || 1;
              insertAtCursor(`\n${"#".repeat(lvl)} `);
              break;
            }
            case "bulletList":
              insertAtCursor("\n- ");
              break;
            case "orderedList":
              insertAtCursor("\n1. ");
              break;
            case "taskList":
              insertAtCursor("\n- [ ] ");
              break;
            case "blockquote":
              insertAtCursor("\n> ");
              break;
            case "codeBlock":
              insertAtCursor("\n```ts\n\n```\n");
              break;
            case "hr":
              insertAtCursor("\n---\n");
              break;
            case "table":
              insertAtCursor(
                "\n| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |\n"
              );
              break;
            case "mathInline":
              wrapSelection("$", "$", "E = mc^2");
              break;
            case "mathBlock":
              insertAtCursor("\n$$\n\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}\n$$\n");
              break;
            case "mermaid":
              insertAtCursor(
                "\n```mermaid\ngraph LR\n  A[输入] --> B[处理]\n  B --> C[输出]\n```\n"
              );
              break;
          }
        },

        focus: () => {
          viewRef.current?.focus();
        },
      }),
      [initialContent, onSearchSummaryChange]
    );

    return <div ref={hostRef} className="source-editor-host" />;
  }
);

SourceEditor.displayName = "SourceEditor";
