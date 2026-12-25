import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  Check,
  Columns3,
  FastForward,
  RotateCcw,
  Rows3,
  Trash2,
  X,
} from "lucide-react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TableRow from "@tiptap/extension-table-row";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import Typography from "@tiptap/extension-typography";
import { common, createLowlight } from "lowlight";

import { MathInline } from "../extensions/MathInline";
import { MathBlock } from "../extensions/MathBlock";
import { MermaidBlock } from "../extensions/MermaidBlock";
import { LocalImage, setActiveDocPath } from "../extensions/LocalImage";
import {
  SearchHighlight,
  searchHighlightPluginKey,
} from "../extensions/SearchHighlight";
import { FocusMode } from "../extensions/FocusMode";
import { LiveSyntaxReveal } from "../extensions/LiveSyntaxReveal";
import { CodeBlockEnhanced } from "../extensions/CodeBlockEnhanced";
import { FrontMatter } from "../extensions/FrontMatter";
import { CalloutBlock } from "../extensions/CalloutBlock";
import { DetailsBlock } from "../extensions/DetailsBlock";
import { FootnoteRef, FootnoteDef } from "../extensions/Footnotes";
import {
  DefinitionList,
  DefinitionTerm,
  DefinitionDesc,
} from "../extensions/DefinitionList";
import {
  HighlightEnhanced,
  SubscriptMark,
  SuperscriptMark,
  KbdMark,
} from "../extensions/InlineMarks";
import {
  WikiLink,
  ObsidianTag,
  BlockId,
  HtmlComment,
  HtmlCommentInline,
} from "../extensions/ObsidianSyntax";
import {
  TableAligned,
  TableCellAligned,
  TableHeaderAligned,
  TableExcelNavigation,
} from "../extensions/TableAligned";
import { PriorityBadge, DdlBadge } from "../extensions/TodoMeta";
import { TodoPlannerBlock } from "../extensions/TodoPlannerBlock";
import {
  TodoExtend,
  type PullForwardPromptDetail,
} from "../extensions/TodoExtend";
import {
  findPlannerNodeInDoc,
  regeneratePlannerInEditor,
} from "../lib/plannerEditorSync";
import { markdownToTiptapHtml } from "../lib/markdownParser";
import {
  findProseMirrorBlockForLine,
  serializeProseMirrorToMarkdown,
  serializeProseMirrorWithLineMap,
} from "../lib/markdownSerializer";
import {
  computeDocStats,
  extractOutlineFromProseMirror,
} from "../lib/outlineAndStats";
import { isTauriEnv, saveImageFromBase64 } from "../lib/tauriApi";
import type { DocStats, OutlineItem, ViewAnchor } from "../types/editor";
import { TextSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";

const lowlight = createLowlight(common);

export interface SearchMatchSummary {
  activeIndex: number;
  total: number;
}

export interface WysiwygEditorHandle {
  getMarkdown: () => string;
  getViewAnchor: () => ViewAnchor;
  collapseActiveSyntax: () => void;
  scrollToHeading: (index: number) => void;
  jumpToSearchQuery: (query: string) => void;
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

interface WysiwygEditorProps {
  tabId: string;
  revision: number;
  initialContent: string;
  initialAnchor?: ViewAnchor;
  docPath: string | null;
  focusMode: boolean;
  typewriterMode: boolean;
  onDirty: () => void;
  onOutlineChange: (outline: OutlineItem[]) => void;
  onStatsChange: (stats: DocStats) => void;
  onSearchSummaryChange: (summary: SearchMatchSummary) => void;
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

export const WysiwygEditor = forwardRef<WysiwygEditorHandle, WysiwygEditorProps>(
  (
    {
      tabId,
      revision,
      initialContent,
      initialAnchor,
      docPath,
      focusMode,
      typewriterMode,
      onDirty,
      onOutlineChange,
      onStatsChange,
      onSearchSummaryChange,
      onToast,
    },
    ref
  ) => {
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const pageCanvasRef = useRef<HTMLDivElement>(null);
    const [inTable, setInTable] = useState(false);
    const [activeTableAlign, setActiveTableAlign] = useState<
      "left" | "center" | "right" | null
    >(null);
    const [hasCustomColWidths, setHasCustomColWidths] = useState(false);
    const [cellContextMenu, setCellContextMenu] = useState<{
      x: number;
      y: number;
      cellAlign: "left" | "center" | "right" | null;
    } | null>(null);
    const [tableBarPos, setTableBarPos] = useState<{
      top: number;
      centerX: number;
    } | null>(null);
    const activeTableElRef = useRef<HTMLElement | null>(null);
    const [pullPrompt, setPullPrompt] =
      useState<PullForwardPromptDetail | null>(null);
    const suppressUpdateRef = useRef(false);
    const debounceTimerRef = useRef<number | null>(null);
    const typewriterModeRef = useRef(typewriterMode);
    const docPathRef = useRef(docPath);
    const handleImageBlobRef = useRef<
      (blob: Blob, extHint?: string) => Promise<void>
    >(async () => {});

    typewriterModeRef.current = typewriterMode;
    docPathRef.current = docPath;
    setActiveDocPath(docPath);

    // Keep extensions & editorProps referentially stable forever so React re-renders
    // (auto-save, stats, toast, theme) NEVER call editor.setOptions() and wipe ProseMirror Undo history!
    const extensions = React.useMemo(
      () => [
        StarterKit.configure({
          codeBlock: false,
          heading: { levels: [1, 2, 3, 4, 5, 6] },
        }),
        CodeBlockEnhanced.configure({
          lowlight,
          defaultLanguage: null,
        }),
        TableAligned,
        TableRow,
        TableHeaderAligned,
        TableCellAligned,
        TableExcelNavigation,
        TaskList,
        TaskItem.configure({ nested: true }),
        Link.configure({
          openOnClick: false,
          autolink: true,
        }),
        LocalImage.configure({
          inline: false,
          allowBase64: true,
        }),
        HighlightEnhanced.configure({ multicolor: false }),
        SubscriptMark,
        SuperscriptMark,
        KbdMark,
        PriorityBadge,
        DdlBadge,
        TodoPlannerBlock,
        TodoExtend,
        Typography,
        Placeholder.configure({
          placeholder:
            "开始输入 Markdown，例如输入 # 标题、**粗体**、$公式$ 或 ```mermaid ...",
        }),
        FrontMatter,
        CalloutBlock,
        DetailsBlock,
        FootnoteRef,
        FootnoteDef,
        DefinitionList,
        DefinitionTerm,
        DefinitionDesc,
        WikiLink,
        ObsidianTag,
        BlockId,
        HtmlComment,
        HtmlCommentInline,
        MathInline,
        MathBlock,
        MermaidBlock,
        SearchHighlight,
        FocusMode,
        LiveSyntaxReveal,
      ],
      []
    );

    // Listen to dynamic schedule events (auto-delay toast & early-completion pull-forward prompt)
    useEffect(() => {
      const onPull = (ev: Event) => {
        const detail = (ev as CustomEvent<PullForwardPromptDetail>).detail;
        if (detail) setPullPrompt(detail);
      };
      const onNotice = (ev: Event) => {
        const msg = (ev as CustomEvent<{ message?: string }>).detail?.message;
        if (msg) onToast(msg);
      };
      window.addEventListener("markdown:planner-pull-forward", onPull);
      window.addEventListener("markdown:planner-notice", onNotice);
      return () => {
        window.removeEventListener("markdown:planner-pull-forward", onPull);
        window.removeEventListener("markdown:planner-notice", onNotice);
      };
    }, [onToast]);

    // Clear pull-forward prompt when switching tabs
    useEffect(() => {
      setPullPrompt(null);
    }, [tabId]);

    const handleConfirmPullForward = () => {
      if (!editor) return;
      const found = findPlannerNodeInDoc(editor.state.doc);
      setPullPrompt(null);
      if (found) {
        regeneratePlannerInEditor(editor, found.config);
        onToast("⏩ 已将后续任务提前至当前时间开始");
      }
    };

    const editorProps = React.useMemo(
      () => ({
        attributes: {
          class: "markdown-body tiptap-editor-root",
          spellcheck: "false",
        },
        handlePaste: (_view: unknown, event: ClipboardEvent) => {
          const items = event.clipboardData?.items;
          if (!items) return false;
          for (const item of Array.from(items)) {
            if (item.type.startsWith("image/")) {
              const file = item.getAsFile();
              if (file) {
                event.preventDefault();
                const ext =
                  item.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
                void handleImageBlobRef.current(file, ext);
                return true;
              }
            }
          }
          return false;
        },
        handleDrop: (_view: unknown, event: DragEvent) => {
          const files = event.dataTransfer?.files;
          if (!files || files.length === 0) return false;
          const imgFiles = Array.from(files).filter((f) =>
            f.type.startsWith("image/")
          );
          if (imgFiles.length === 0) return false;
          event.preventDefault();
          for (const f of imgFiles) {
            const ext =
              f.name.split(".").pop() || f.type.split("/")[1] || "png";
            void handleImageBlobRef.current(f, ext);
          }
          return true;
        },
      }),
      []
    );

    const editor = useEditor(
      {
        extensions,
        content: "",
        editorProps,
        onUpdate: ({ editor: ed, transaction }) => {
          if (suppressUpdateRef.current) return;
          // Moving cursor in/out of live syntax marks must NOT mark file dirty
          if (transaction.getMeta("liveSyntaxSync")) return;
          onDirty();

          // Debounced lightweight outline & stats computation (zero Markdown serialization!)
          if (debounceTimerRef.current) {
            window.clearTimeout(debounceTimerRef.current);
          }
          debounceTimerRef.current = window.setTimeout(() => {
            onOutlineChange(extractOutlineFromProseMirror(ed.state.doc));
            const plain = ed.state.doc.textBetween(
              0,
              ed.state.doc.content.size,
              "\n",
              " "
            );
            onStatsChange(computeDocStats(plain));

            const ps = searchHighlightPluginKey.getState(ed.state);
            if (ps && ps.query) {
              onSearchSummaryChange({
                activeIndex: ps.activeIndex,
                total: ps.matches.length,
              });
            }
          }, 280);
        },
        onSelectionUpdate: ({ editor: ed }) => {
          const nextInTable = ed.isActive("table");
          setInTable((prev) => (prev === nextInTable ? prev : nextInTable));
          if (nextInTable) {
            const tblAttrs = ed.getAttributes("table");
            const tblAlign = tblAttrs?.tableAlign || null;
            setActiveTableAlign(
              tblAlign === "left" ||
                tblAlign === "center" ||
                tblAlign === "right"
                ? tblAlign
                : null
            );
            setHasCustomColWidths(
              Array.isArray(tblAttrs?.colWidths) && tblAttrs.colWidths.length > 0
            );
          } else {
            setActiveTableAlign(null);
            setHasCustomColWidths(false);
          }

          if (!typewriterModeRef.current || !scrollContainerRef.current) return;
          try {
            const { from } = ed.state.selection;
            const coords = ed.view.coordsAtPos(from);
            const scroller = scrollContainerRef.current;
            const rect = scroller.getBoundingClientRect();
            const targetOffset = coords.top - rect.top - rect.height * 0.45;
            if (Math.abs(targetOffset) > 16) {
              scroller.scrollBy({ top: targetOffset, behavior: "smooth" });
            }
          } catch {
            // ignore edge cursor states
          }
        },
      },
      []
    );

    handleImageBlobRef.current = async (blob: Blob, extHint = "png") => {
      if (!editor) return;
      try {
        const b64 = await fileToBase64(blob);
        if (isTauriEnv()) {
          const saved = await saveImageFromBase64(
            docPathRef.current,
            b64,
            extHint
          );
          editor
            .chain()
            .focus()
            .setImage({
              src: saved.relativePath,
              alt: "image",
              // @ts-expect-error custom attribute mdSrc
              mdSrc: saved.relativePath,
            })
            .run();
          onToast(`图片已保存到 ${saved.relativePath}`);
        } else {
          editor
            .chain()
            .focus()
            .setImage({
              src: b64,
              alt: "image",
              // @ts-expect-error custom attribute mdSrc
              mdSrc: b64,
            })
            .run();
        }
      } catch (err) {
        onToast(`图片保存失败: ${String(err)}`);
      }
    };

    // Reload editor content when switching tabs or external file reload
    useEffect(() => {
      if (!editor) return;
      setActiveDocPath(docPath);
      suppressUpdateRef.current = true;
      editor.commands.setContent(markdownToTiptapHtml(initialContent), false);
      suppressUpdateRef.current = false;

      onOutlineChange(extractOutlineFromProseMirror(editor.state.doc));
      const plain = editor.state.doc.textBetween(
        0,
        editor.state.doc.content.size,
        "\n",
        " "
      );
      onStatsChange(computeDocStats(plain));

      // Restore exact reading / cursor position when switching from Source mode or returning to a tab
      if (initialAnchor && scrollContainerRef.current) {
        const scroller = scrollContainerRef.current;
        const targetSpan = findProseMirrorBlockForLine(
          editor.state.doc,
          initialAnchor.line
        );

        const restorePosition = () => {
          const prevBehavior = scroller.style.scrollBehavior;
          scroller.style.scrollBehavior = "auto";

          let aligned = false;
          if (targetSpan) {
            // Place ProseMirror cursor into the matching block when coming from a visible cursor
            if (initialAnchor.hasCursor) {
              try {
                const insidePos = Math.min(
                  targetSpan.pos + 1,
                  editor.state.doc.content.size
                );
                const sel = TextSelection.near(
                  editor.state.doc.resolve(insidePos)
                );
                editor.view.dispatch(editor.state.tr.setSelection(sel));
              } catch {
                // ignore atom/non-text block selection errors
              }
            }

            const rootEl = scroller.querySelector(".tiptap-editor-root");
            const domBlock = rootEl?.children[targetSpan.blockIndex] as
              | HTMLElement
              | undefined;

            if (domBlock) {
              const desiredOffset = Math.min(
                Math.max(initialAnchor.viewportOffsetPx, 20),
                Math.max(20, scroller.clientHeight - 80)
              );
              // Step 1: bring block into view so content-visibility:auto computes real height
              domBlock.scrollIntoView({ behavior: "instant", block: "start" });
              // Step 2: refine exact pixel alignment after layout settles
              requestAnimationFrame(() => {
                const scrollerRect = scroller.getBoundingClientRect();
                const blockRect = domBlock.getBoundingClientRect();
                const delta = blockRect.top - (scrollerRect.top + desiredOffset);
                if (Math.abs(delta) > 2) {
                  scroller.scrollTop += delta;
                }
                scroller.style.scrollBehavior = prevBehavior;
              });
              aligned = true;
            }
          }

          if (!aligned) {
            const maxScroll = Math.max(
              0,
              scroller.scrollHeight - scroller.clientHeight
            );
            scroller.scrollTop = Math.round(
              maxScroll * Math.min(Math.max(initialAnchor.scrollRatio, 0), 1)
            );
            scroller.style.scrollBehavior = prevBehavior;
          }
        };

        requestAnimationFrame(restorePosition);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [editor, tabId, revision]);

    useEffect(() => {
      return () => {
        if (debounceTimerRef.current) {
          window.clearTimeout(debounceTimerRef.current);
        }
      };
    }, []);

    const getSearchSummary = (): SearchMatchSummary => {
      if (!editor) return { activeIndex: -1, total: 0 };
      const ps = searchHighlightPluginKey.getState(editor.state);
      if (!ps) return { activeIndex: -1, total: 0 };
      return { activeIndex: ps.activeIndex, total: ps.matches.length };
    };

    const scrollActiveMatchIntoView = () => {
      if (!editor) return;
      const ps = searchHighlightPluginKey.getState(editor.state);
      if (!ps || ps.matches.length === 0 || ps.activeIndex < 0) return;
      const match = ps.matches[ps.activeIndex];
      if (!match) return;
      requestAnimationFrame(() => {
        try {
          const dom = editor.view.domAtPos(match.from);
          const el =
            dom.node instanceof HTMLElement
              ? dom.node
              : dom.node.parentElement;
          el?.scrollIntoView({ behavior: "smooth", block: "center" });
        } catch {
          // ignore
        }
      });
    };

    useImperativeHandle(
      ref,
      () => ({
        getMarkdown: () => {
          if (!editor) return initialContent;
          return serializeProseMirrorToMarkdown(editor.state.doc);
        },

        collapseActiveSyntax: () => {
          editor?.commands.collapseActiveSyntax();
        },

        getViewAnchor: (): ViewAnchor => {
          const scroller = scrollContainerRef.current;
          const scrollRatio = scroller
            ? scroller.scrollTop /
              Math.max(1, scroller.scrollHeight - scroller.clientHeight)
            : 0;

          if (!editor || !scroller) {
            return {
              line: 1,
              scrollRatio,
              viewportOffsetPx: 36,
              hasCursor: false,
            };
          }

          const { spans } = serializeProseMirrorWithLineMap(editor.state.doc);
          if (spans.length === 0) {
            return {
              line: 1,
              scrollRatio,
              viewportOffsetPx: 36,
              hasCursor: false,
            };
          }

          const scrollerRect = scroller.getBoundingClientRect();
          let blockIndex = -1;
          let viewportOffsetPx = 36;
          let hasCursor = false;

          // 1. Prefer cursor block if cursor is currently visible in the viewport
          try {
            const { from } = editor.state.selection;
            const coords = editor.view.coordsAtPos(from);
            if (
              coords.top >= scrollerRect.top - 10 &&
              coords.top <= scrollerRect.bottom - 10
            ) {
              blockIndex = editor.state.selection.$from.index(0);
              viewportOffsetPx = Math.max(20, coords.top - scrollerRect.top);
              hasCursor = true;
            }
          } catch {
            // fallback to viewport top block
          }

          // 2. Otherwise pick the first top-level block currently visible near top of viewport
          if (blockIndex < 0) {
            const rootEl = scroller.querySelector(".tiptap-editor-root");
            if (rootEl) {
              const children = rootEl.children;
              for (let i = 0; i < children.length; i++) {
                const rect = children[i].getBoundingClientRect();
                if (rect.bottom > scrollerRect.top + 20) {
                  blockIndex = i;
                  viewportOffsetPx = Math.max(20, rect.top - scrollerRect.top);
                  break;
                }
              }
            }
          }

          const matchedSpan =
            spans.find((s) => s.blockIndex === blockIndex) ||
            spans[
              Math.min(
                Math.max(
                  0,
                  Math.floor(scrollRatio * Math.max(0, spans.length - 1))
                ),
                spans.length - 1
              )
            ];

          let extraLineOffset = 0;
          if (hasCursor) {
            const $from = editor.state.selection.$from;
            if ($from.parent.type.name === "codeBlock") {
              const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\n", "\n");
              let nl = 0;
              for (let i = 0; i < textBefore.length; i++) {
                if (textBefore.charCodeAt(i) === 10) nl++;
              }
              // +1 accounts for the opening ```lang fence line
              extraLineOffset = nl + 1;
            }
          }

          return {
            line: matchedSpan.startLine + extraLineOffset,
            scrollRatio,
            viewportOffsetPx,
            hasCursor,
          };
        },

        scrollToHeading: (index: number) => {
          if (!scrollContainerRef.current) return;
          const headings = scrollContainerRef.current.querySelectorAll(
            ".tiptap-editor-root h1, .tiptap-editor-root h2, .tiptap-editor-root h3, .tiptap-editor-root h4, .tiptap-editor-root h5, .tiptap-editor-root h6"
          );
          const target = headings[index] as HTMLElement | undefined;
          target?.scrollIntoView({ behavior: "smooth", block: "start" });
        },

        jumpToSearchQuery: (query: string) => {
          if (!editor || !query) return;
          editor.commands.setSearchParams({
            query,
            caseSensitive: false,
            useRegex: false,
            wholeWord: false,
          });
          const summary = getSearchSummary();
          onSearchSummaryChange(summary);
          scrollActiveMatchIntoView();
        },

        setSearch: (params) => {
          if (!editor) return { activeIndex: -1, total: 0 };
          editor.commands.setSearchParams(params);
          const summary = getSearchSummary();
          onSearchSummaryChange(summary);
          scrollActiveMatchIntoView();
          return summary;
        },

        nextMatch: () => {
          if (!editor) return { activeIndex: -1, total: 0 };
          editor.commands.goToNextMatch();
          const summary = getSearchSummary();
          onSearchSummaryChange(summary);
          return summary;
        },

        prevMatch: () => {
          if (!editor) return { activeIndex: -1, total: 0 };
          editor.commands.goToPrevMatch();
          const summary = getSearchSummary();
          onSearchSummaryChange(summary);
          return summary;
        },

        replaceCurrent: (replacement: string) => {
          if (!editor) return { activeIndex: -1, total: 0 };
          editor.commands.replaceCurrentMatch(replacement);
          const summary = getSearchSummary();
          onSearchSummaryChange(summary);
          scrollActiveMatchIntoView();
          return summary;
        },

        replaceAll: (replacement: string) => {
          if (!editor) return { activeIndex: -1, total: 0 };
          editor.commands.replaceAllMatches(replacement);
          const summary = getSearchSummary();
          onSearchSummaryChange(summary);
          return summary;
        },

        clearSearch: () => {
          editor?.commands.clearSearch();
          onSearchSummaryChange({ activeIndex: -1, total: 0 });
        },

        insertImage: (mdSrc: string, alt = "image") => {
          editor
            ?.chain()
            .focus()
            .setImage({
              src: mdSrc,
              alt,
              // @ts-expect-error custom mdSrc attr
              mdSrc,
            })
            .run();
        },

        insertMarkdownSnippet: (markdown: string) => {
          if (!editor) return;
          const html = markdownToTiptapHtml(markdown);
          editor.chain().focus().insertContent(html).run();
        },

        runAction: (action: string, payload?: unknown) => {
          if (!editor) return;
          const chain = editor.chain().focus();
          switch (action) {
            case "bold":
              chain.toggleBold().run();
              break;
            case "italic":
              chain.toggleItalic().run();
              break;
            case "strike":
              chain.toggleStrike().run();
              break;
            case "code":
              chain.toggleCode().run();
              break;
            case "highlight":
              chain.toggleHighlight().run();
              break;
            case "heading": {
              const level = (Number(payload) || 1) as 1 | 2 | 3 | 4 | 5 | 6;
              chain.toggleHeading({ level }).run();
              break;
            }
            case "bulletList":
              chain.toggleBulletList().run();
              break;
            case "orderedList":
              chain.toggleOrderedList().run();
              break;
            case "taskList":
              chain.toggleTaskList().run();
              break;
            case "blockquote":
              chain.toggleBlockquote().run();
              break;
            case "codeBlock":
              chain.toggleCodeBlock().run();
              break;
            case "hr":
              chain.setHorizontalRule().run();
              break;
            case "table":
              chain
                .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                .run();
              break;
            case "mathInline":
              chain
                .insertContent({
                  type: "mathInline",
                  attrs: { latex: "E = mc^2" },
                })
                .run();
              break;
            case "mathBlock":
              chain
                .insertContent({
                  type: "mathBlock",
                  attrs: { latex: "\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}" },
                })
                .run();
              break;
            case "mermaid":
              chain
                .insertContent({
                  type: "mermaidBlock",
                  attrs: {
                    code: "graph LR\n  A[输入] --> B{处理}\n  B -->|成功| C[输出]\n  B -->|失败| D[重试]",
                  },
                })
                .run();
              break;
            case "undo":
              chain.undo().run();
              break;
            case "redo":
              chain.redo().run();
              break;
          }
        },

        focus: () => {
          editor?.commands.focus();
        },
      }),
      [editor, initialContent, onSearchSummaryChange]
    );

    // Measure & sync floating table menu right below the active table (matching image resize panel UX)
    useEffect(() => {
      if (!editor || !inTable) {
        activeTableElRef.current = null;
        setTableBarPos(null);
        return;
      }

      let ro: ResizeObserver | null = null;
      let observedEl: HTMLElement | null = null;

      const updateTableBarPosition = () => {
        if (!editor.isActive("table") || !pageCanvasRef.current) {
          setTableBarPos(null);
          return;
        }
        try {
          const { from } = editor.state.selection;
          const domInfo = editor.view.domAtPos(from);
          const el =
            domInfo.node instanceof HTMLElement
              ? domInfo.node
              : domInfo.node.parentElement;
          const tableWrap =
            (el?.closest(".tableWrapper") as HTMLElement | null) ||
            (el?.closest("table") as HTMLElement | null);
          if (!tableWrap) {
            setTableBarPos(null);
            return;
          }
          const actualTable =
            (tableWrap.querySelector("table") as HTMLElement | null) ||
            tableWrap;
          activeTableElRef.current = actualTable;

          if (observedEl !== actualTable) {
            if (ro && observedEl) ro.unobserve(observedEl);
            if (!ro && typeof ResizeObserver !== "undefined") {
              ro = new ResizeObserver(() => {
                requestAnimationFrame(updateTableBarPosition);
              });
            }
            if (ro) {
              ro.observe(actualTable);
              if (actualTable !== tableWrap) ro.observe(tableWrap);
            }
            observedEl = actualTable;
          }

          const tblAttrs = editor.getAttributes("table");
          const nextHasWidths =
            Array.isArray(tblAttrs?.colWidths) && tblAttrs.colWidths.length > 0;
          setHasCustomColWidths((prev) =>
            prev === nextHasWidths ? prev : nextHasWidths
          );

          const canvasRect = pageCanvasRef.current.getBoundingClientRect();
          const tableRect = actualTable.getBoundingClientRect();
          const top = Math.round(tableRect.bottom - canvasRect.top + 8);
          const rawCenterX =
            tableRect.left - canvasRect.left + tableRect.width / 2;
          const halfBar = Math.min(265, canvasRect.width / 2);
          const centerX = Math.round(
            Math.min(
              Math.max(halfBar, rawCenterX),
              Math.max(halfBar, canvasRect.width - halfBar)
            )
          );
          setTableBarPos((prev) =>
            prev && prev.top === top && prev.centerX === centerX
              ? prev
              : { top, centerX }
          );
        } catch {
          setTableBarPos(null);
        }
      };

      const scheduleUpdate = () => requestAnimationFrame(updateTableBarPosition);
      scheduleUpdate();

      editor.on("selectionUpdate", scheduleUpdate);
      editor.on("update", scheduleUpdate);
      window.addEventListener("resize", scheduleUpdate);

      return () => {
        editor.off("selectionUpdate", scheduleUpdate);
        editor.off("update", scheduleUpdate);
        window.removeEventListener("resize", scheduleUpdate);
        if (ro) ro.disconnect();
      };
    }, [editor, inTable, activeTableAlign]);

    // Dismiss Excel-like table cell right-click menu on outside click, Escape, or scroll
    useEffect(() => {
      if (!cellContextMenu) return;
      const close = () => setCellContextMenu(null);
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") close();
      };
      window.addEventListener("mousedown", close);
      window.addEventListener("keydown", onKey);
      window.addEventListener("scroll", close, true);
      return () => {
        window.removeEventListener("mousedown", close);
        window.removeEventListener("keydown", onKey);
        window.removeEventListener("scroll", close, true);
      };
    }, [cellContextMenu]);

    const handleCanvasContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
      if (!editor) return;
      const target = e.target as HTMLElement | null;
      const cellEl = target?.closest("td, th") as HTMLElement | null;
      if (!cellEl || !cellEl.closest(".tiptap-editor-root")) return;
      // Do not intercept tables inside custom interactive blocks (e.g. TodoPlannerBlock)
      if (cellEl.closest(".todo-planner-stack")) return;

      e.preventDefault();
      e.stopPropagation();

      // If user hasn't dragged a multi-cell selection, focus the right-clicked cell automatically
      if (!(editor.state.selection instanceof CellSelection)) {
        const coords = editor.view.posAtCoords({
          left: e.clientX,
          top: e.clientY,
        });
        if (coords && coords.pos >= 0) {
          editor.commands.setTextSelection(coords.pos);
        }
      }

      const rawAlign = (
        cellEl.getAttribute("data-align") ||
        cellEl.style.textAlign ||
        window.getComputedStyle(cellEl).textAlign ||
        ""
      ).toLowerCase();
      const cellAlign =
        rawAlign === "left" || rawAlign === "start"
          ? "left"
          : rawAlign === "center"
            ? "center"
            : rawAlign === "right" || rawAlign === "end"
              ? "right"
              : null;

      const x = Math.min(e.clientX, Math.max(12, window.innerWidth - 188));
      const y = Math.min(e.clientY, Math.max(12, window.innerHeight - 256));
      setCellContextMenu({ x, y, cellAlign });
    };

    return (
      <div className="wysiwyg-shell">
        {pullPrompt && (
          <div className="planner-pull-banner" role="status">
            <div className="planner-pull-text">
              <FastForward size={14} />
              <span>
                已完成<strong>「{pullPrompt.completedTitle}」</strong> · 当前时间{" "}
                <strong>{pullPrompt.nowLabel}</strong>，是否将「
                {pullPrompt.nextTaskTitle}」（原定 {pullPrompt.nextTaskOriginalStart}
                ）等后续任务直接提前到现在开始？
              </span>
            </div>
            <div className="planner-pull-actions">
              <button
                type="button"
                className="planner-btn primary sm"
                onClick={handleConfirmPullForward}
              >
                提前到现在开始
              </button>
              <button
                type="button"
                className="planner-btn ghost sm"
                onClick={() => setPullPrompt(null)}
              >
                保持原时间
              </button>
              <button
                type="button"
                className="planner-icon-btn"
                title="关闭提示"
                onClick={() => setPullPrompt(null)}
              >
                <X size={13} />
              </button>
            </div>
          </div>
        )}

        <div
          ref={scrollContainerRef}
          className={`editor-scroll-container ${focusMode ? "focus-mode-active" : ""} ${
            typewriterMode ? "typewriter-mode-active" : ""
          }`}
        >
          <div
            ref={pageCanvasRef}
            className="editor-page-canvas"
            onContextMenu={handleCanvasContextMenu}
          >
            <EditorContent editor={editor} />

            {inTable && editor && tableBarPos && (
              <div
                className="table-context-bar"
                role="toolbar"
                aria-label="表格操作栏"
                style={{
                  top: `${tableBarPos.top}px`,
                  left: `${tableBarPos.centerX}px`,
                }}
                onMouseDown={(e) => e.preventDefault()}
              >
                <div className="table-bar-group">
                  <button
                    type="button"
                    className="table-bar-btn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => editor.chain().focus().addRowBefore().run()}
                    title="在当前行上方插入一行"
                  >
                    <ArrowUpToLine size={13} />
                    <span>上方加行</span>
                  </button>
                  <button
                    type="button"
                    className="table-bar-btn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => editor.chain().focus().addRowAfter().run()}
                    title="在当前行下方插入一行"
                  >
                    <ArrowDownToLine size={13} />
                    <span>下方加行</span>
                  </button>
                  <button
                    type="button"
                    className="table-bar-btn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => editor.chain().focus().addColumnBefore().run()}
                    title="在当前列左侧插入一列"
                  >
                    <ArrowLeftToLine size={13} />
                    <span>左侧加列</span>
                  </button>
                  <button
                    type="button"
                    className="table-bar-btn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => editor.chain().focus().addColumnAfter().run()}
                    title="在当前列右侧插入一列"
                  >
                    <ArrowRightToLine size={13} />
                    <span>右侧加列</span>
                  </button>
                </div>

                <div className="table-bar-divider" />

                <div className="table-bar-group">
                  <button
                    type="button"
                    className={`table-bar-btn icon-only ${activeTableAlign === "left" ? "active" : ""}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      editor.chain().focus().setTableAlign("left").run();
                      setActiveTableAlign("left");
                    }}
                    title="整张表格左对齐"
                  >
                    <AlignLeft size={13} />
                  </button>
                  <button
                    type="button"
                    className={`table-bar-btn icon-only ${activeTableAlign === "center" ? "active" : ""}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      editor.chain().focus().setTableAlign("center").run();
                      setActiveTableAlign("center");
                    }}
                    title="整张表格居中"
                  >
                    <AlignCenter size={13} />
                  </button>
                  <button
                    type="button"
                    className={`table-bar-btn icon-only ${activeTableAlign === "right" ? "active" : ""}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      editor.chain().focus().setTableAlign("right").run();
                      setActiveTableAlign("right");
                    }}
                    title="整张表格右对齐"
                  >
                    <AlignRight size={13} />
                  </button>
                  {hasCustomColWidths && (
                    <button
                      type="button"
                      className="table-bar-btn"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        editor.chain().focus().resetTableColWidths().run();
                        setHasCustomColWidths(false);
                      }}
                      title="恢复所有列为自适应宽度（100% 铺满）"
                    >
                      <RotateCcw size={12} />
                      <span>重置列宽</span>
                    </button>
                  )}
                </div>

                <div className="table-bar-divider" />

                <div className="table-bar-group">
                  <button
                    type="button"
                    className="table-bar-btn danger"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => editor.chain().focus().deleteRow().run()}
                    title="删除当前行"
                  >
                    <Rows3 size={13} />
                    <span>删行</span>
                  </button>
                  <button
                    type="button"
                    className="table-bar-btn danger"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => editor.chain().focus().deleteColumn().run()}
                    title="删除当前列"
                  >
                    <Columns3 size={13} />
                    <span>删列</span>
                  </button>
                  <button
                    type="button"
                    className="table-bar-btn danger"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => editor.chain().focus().deleteTable().run()}
                    title="删除整个表格"
                  >
                    <Trash2 size={13} />
                    <span>删表</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {cellContextMenu &&
          editor &&
          createPortal(
            <div
              className="table-cell-context-menu"
              style={{ left: cellContextMenu.x, top: cellContextMenu.y }}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onContextMenu={(e) => e.preventDefault()}
            >
              <div className="table-cell-menu-section">单元格内容对齐</div>
              <button
                type="button"
                className={`table-cell-menu-item ${cellContextMenu.cellAlign === "left" ? "active" : ""}`}
                onClick={() => {
                  editor.chain().focus().setCellTextAlign("left").run();
                  setCellContextMenu(null);
                }}
              >
                <AlignLeft size={13} />
                <span>左对齐</span>
                {cellContextMenu.cellAlign === "left" && (
                  <Check size={12} className="table-cell-menu-check" />
                )}
              </button>
              <button
                type="button"
                className={`table-cell-menu-item ${cellContextMenu.cellAlign === "center" ? "active" : ""}`}
                onClick={() => {
                  editor.chain().focus().setCellTextAlign("center").run();
                  setCellContextMenu(null);
                }}
              >
                <AlignCenter size={13} />
                <span>居中对齐</span>
                {cellContextMenu.cellAlign === "center" && (
                  <Check size={12} className="table-cell-menu-check" />
                )}
              </button>
              <button
                type="button"
                className={`table-cell-menu-item ${cellContextMenu.cellAlign === "right" ? "active" : ""}`}
                onClick={() => {
                  editor.chain().focus().setCellTextAlign("right").run();
                  setCellContextMenu(null);
                }}
              >
                <AlignRight size={13} />
                <span>右对齐</span>
                {cellContextMenu.cellAlign === "right" && (
                  <Check size={12} className="table-cell-menu-check" />
                )}
              </button>

              <div className="table-cell-menu-divider" />
              <div className="table-cell-menu-section">整列内容对齐</div>
              <button
                type="button"
                className="table-cell-menu-item"
                onClick={() => {
                  editor.chain().focus().setColumnTextAlign("left").run();
                  setCellContextMenu(null);
                }}
              >
                <AlignLeft size={13} />
                <span>整列左对齐</span>
              </button>
              <button
                type="button"
                className="table-cell-menu-item"
                onClick={() => {
                  editor.chain().focus().setColumnTextAlign("center").run();
                  setCellContextMenu(null);
                }}
              >
                <AlignCenter size={13} />
                <span>整列居中对齐</span>
              </button>
              <button
                type="button"
                className="table-cell-menu-item"
                onClick={() => {
                  editor.chain().focus().setColumnTextAlign("right").run();
                  setCellContextMenu(null);
                }}
              >
                <AlignRight size={13} />
                <span>整列右对齐</span>
              </button>
            </div>,
            document.body
          )}
      </div>
    );
  }
);

WysiwygEditor.displayName = "WysiwygEditor";
