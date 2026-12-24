import React, { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ExternalLink, ImagePlus, X, Zap } from "lucide-react";

import { Toolbar } from "./components/Toolbar";
import { TabBar } from "./components/TabBar";
import { Sidebar } from "./components/Sidebar";
import {
  WysiwygEditor,
  type SearchMatchSummary,
  type WysiwygEditorHandle,
} from "./components/WysiwygEditor";
import {
  SourceEditor,
  type SourceEditorHandle,
} from "./components/SourceEditor";
import {
  VirtualMarkdownViewer,
  type VirtualMarkdownViewerHandle,
} from "./components/VirtualMarkdownViewer";
import { SearchBar } from "./components/SearchBar";
import { StatusBar } from "./components/StatusBar";
import { buildStandaloneHtml } from "./lib/exportHtml";
import { preloadAllKatexFonts } from "./lib/katexFonts";
import {
  buildDocumentTemplate,
  type TemplateId,
} from "./lib/templates";
import { waitForAllMermaidRenders } from "./extensions/MermaidBlock";
import { waitForAllLocalImages } from "./extensions/LocalImage";
import {
  computeDocStats,
  extractOutlineFromMarkdown,
  formatFileSize,
} from "./lib/outlineAndStats";
import {
  copyEntryToDir,
  copyImageToAssets,
  createNewFileInDir,
  createNewFolderInDir,
  deleteFilePath,
  exportHtmlFile,
  getStartupFiles,
  importExternalEntries,
  isDirectoryPath,
  isTauriEnv,
  moveEntryToDir,
  pickExportHtmlPath,
  pickImageFile,
  pickOpenMarkdownFiles,
  pickSaveMarkdownPath,
  pickWorkspaceFolder,
  readDirectoryTree,
  readImageAsDataUrl,
  readMarkdownFile,
  renameFilePath,
  revealInExplorer,
  writeMarkdownFile,
} from "./lib/tauriApi";
import {
  LARGE_FILE_BYTES_THRESHOLD,
  LARGE_FILE_LINES_THRESHOLD,
  type DocStats,
  type DocumentTab,
  type FileTreeNode,
  type OutlineItem,
  type SearchOptions,
  type SidebarTab,
  type ThemeId,
  type ViewAnchor,
} from "./types/editor";

const WELCOME_MARKDOWN = `# 欢迎使用 MarkDown

**MarkDown** 是一款受 Typora 启发、专为大文档与极速检索打造的实时 Markdown 编辑器。

## 核心特性

- **所见即所得实时排版**：输入 \`#\`、\`**粗体**\`、\`==高亮==\`、\`- [ ]\` 即刻渲染，按 \`Ctrl+/\` 随时切换源码模式。
- **大型文件极速优化**：支持懒序列化、视口按需渲染；打开超大 Markdown 文件（> 300KB 或 > 5000 行）时自动启用虚拟滚动极速模式，依旧 60fps 流畅编辑。
- **Rust 多核极速搜索**：\`Ctrl+F\` 当前文档毫秒级查找替换，\`Ctrl+Shift+F\` 全文件夹多线程并行检索。
- **数学公式与流程图**：原生集成 KaTeX 行内/块级公式与 Mermaid 图表。
- **本地图片管理**：截图直接 \`Ctrl+V\` 粘贴，或拖入本地图片，自动保存到同级 \`./assets/\` 目录。

## 数学公式示例（点击即可编辑）

爱因斯坦质能方程：$E = mc^2$，欧拉恒等式：$e^{i\\pi} + 1 = 0$。

$$
\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}
$$

## Mermaid 流程图示例（双击编辑源码）

\`\`\`mermaid
graph LR
  A[编写 Markdown] --> B{实时渲染引擎}
  B --> C[所见即所得排版]
  B --> D[CodeMirror 6 大文件源码]
  C --> E[导出 HTML / PDF]
  D --> E
\`\`\`

## 任务清单与表格

- [x] 实时所见即所得编辑与源码一键切换
- [x] Rust 后端多核工作区极速搜索
- [x] KaTeX 公式 & Mermaid 流程图渲染
- [ ] 打开一个本地文件夹开始写作吧

| 快捷键 | 功能 |
| --- | --- |
| \`Ctrl + /\` | 切换「所见即所得」/「源码模式」 |
| \`Ctrl + F\` / \`Ctrl + H\` | 当前文档极速查找 / 替换 |
| \`Ctrl + Shift + F\` | 工作区跨文件极速搜索 |
| \`Ctrl + S\` | 保存文档 |
| \`Ctrl + N\` / \`Ctrl + O\` | 新建 / 打开 Markdown 文档 |
| \`Ctrl + Shift + B\` | 显示 / 隐藏左侧边栏 |
`;

function createWelcomeTab(): DocumentTab {
  return {
    id: `tab-${Date.now()}`,
    title: "欢迎使用.md",
    filePath: null,
    content: WELCOME_MARKDOWN,
    isDirty: false,
    mode: "wysiwyg",
    isLargeFile: false,
    sizeBytes: new Blob([WELCOME_MARKDOWN]).size,
    lineCount: WELCOME_MARKDOWN.split("\n").length,
    revision: 1,
  };
}

function createEmptyTab(index: number): DocumentTab {
  return {
    id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: `未命名-${index}.md`,
    filePath: null,
    content: "",
    isDirty: false,
    mode: "wysiwyg",
    isLargeFile: false,
    sizeBytes: 0,
    lineCount: 1,
    revision: 1,
  };
}

const IMAGE_EXT_REGEX = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
const MD_EXT_REGEX = /\.(md|markdown|mdown|mkd|mkdn|txt)$/i;

export const App: React.FC = () => {
  const [tabs, setTabs] = useState<DocumentTab[]>(() => [createWelcomeTab()]);
  const [activeTabId, setActiveTabId] = useState<string>(() => "");
  const [theme, setTheme] = useState<ThemeId>(() => {
    const saved = localStorage.getItem("markdown-theme") as ThemeId | null;
    return saved && ["github", "newsprint", "sepia", "night"].includes(saved)
      ? saved
      : "github";
  });
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(265);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("outline");
  const [workspacePath, setWorkspacePath] = useState<string | null>(null);
  const [fileTree, setFileTree] = useState<FileTreeNode[]>([]);
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [stats, setStats] = useState<DocStats>({
    words: 0,
    chars: 0,
    lines: 1,
    readingMinutes: 1,
  });
  const [cursorPos, setCursorPos] = useState<{ line: number; col: number } | null>(
    null
  );
  const [focusMode, setFocusMode] = useState(false);
  const [typewriterMode, setTypewriterMode] = useState(false);
  const [autoSave, setAutoSave] = useState(() => {
    return localStorage.getItem("markdown-autosave") === "true";
  });
  const [toast, setToast] = useState<string | null>(null);
  const [searchFocusNonce, setSearchFocusNonce] = useState(0);
  const [externalDropTargetDir, setExternalDropTargetDir] = useState<
    string | null
  >(null);
  const [zoomPercent, setZoomPercent] = useState<number>(() => {
    const saved = Number(localStorage.getItem("markdown-zoom"));
    return Number.isFinite(saved) && saved >= 50 && saved <= 200 ? saved : 100;
  });
  const [previewImage, setPreviewImage] = useState<{
    path: string;
    name: string;
    dataUrl: string;
  } | null>(null);

  // In-document Search & Replace state
  const [searchOpen, setSearchOpen] = useState(false);
  const [showReplace, setShowReplace] = useState(false);
  const [searchOptions, setSearchOptions] = useState<SearchOptions>({
    query: "",
    replaceText: "",
    caseSensitive: false,
    useRegex: false,
    wholeWord: false,
  });
  const [searchSummary, setSearchSummary] = useState<SearchMatchSummary>({
    activeIndex: -1,
    total: 0,
  });

  const wysiwygRef = useRef<WysiwygEditorHandle>(null);
  const virtualRef = useRef<VirtualMarkdownViewerHandle>(null);
  const sourceRef = useRef<SourceEditorHandle>(null);
  const toastTimerRef = useRef<number | null>(null);
  const autoSaveTimerRef = useRef<number | null>(null);
  const untitledCounterRef = useRef(1);

  // Ensure activeTabId always points to an existing tab
  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];
  const isVirtualPreview = Boolean(
    activeTab &&
      activeTab.mode === "wysiwyg" &&
      activeTab.isLargeFile &&
      !activeTab.forceEditableWysiwyg
  );
  const activeTabRef = useRef<DocumentTab | undefined>(activeTab);
  activeTabRef.current = activeTab;
  const workspacePathRef = useRef<string | null>(workspacePath);
  workspacePathRef.current = workspacePath;
  const refreshTreeRef = useRef<((dir?: string | null) => Promise<void>) | null>(
    null
  );
  const openFileFromPathRef = useRef<
    ((filePath: string, jumpOptions?: { line: number; query?: string }) => Promise<void>) | null
  >(null);
  useEffect(() => {
    if (!activeTabId && tabs[0]) {
      setActiveTabId(tabs[0].id);
    }
  }, [activeTabId, tabs]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Apply theme attribute to document root & preload KaTeX fonts once
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("markdown-theme", theme);
  }, [theme]);

  // Apply editor zoom CSS variable & persist
  useEffect(() => {
    document.documentElement.style.setProperty(
      "--editor-zoom",
      String(zoomPercent / 100)
    );
    localStorage.setItem("markdown-zoom", String(zoomPercent));
  }, [zoomPercent]);

  // Ctrl + Mouse Wheel Zoom (50% - 200%, step 10%)
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 10 : -10;
      setZoomPercent((prev) => {
        const next = Math.min(200, Math.max(50, prev + delta));
        if (next !== prev) {
          showToast(`缩放 ${next}%`);
        }
        return next;
      });
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, [showToast]);

  useEffect(() => {
    void preloadAllKatexFonts();
  }, []);

  // Sync window title with active document (dirty dot placed after title to prevent text shifting)
  useEffect(() => {
    const title = activeTab
      ? `${activeTab.title} - MarkDown${activeTab.isDirty ? " ●" : ""}`
      : "MarkDown";
    document.title = title;
    if (isTauriEnv()) {
      getCurrentWindow()
        .setTitle(title)
        .catch(() => {});
    }
  }, [activeTab]);

  // Compute outline & stats asynchronously when viewing a large file in Virtual Read-Only Preview
  useEffect(() => {
    if (!isVirtualPreview || !activeTab) return;
    const text = activeTab.content;
    const timer = window.setTimeout(() => {
      setOutline(extractOutlineFromMarkdown(text));
      setStats(computeDocStats(text));
      setCursorPos(null);
    }, 40);
    return () => window.clearTimeout(timer);
  }, [isVirtualPreview, activeTab?.id, activeTab?.revision, activeTab?.content]);

  /** Read latest markdown from the currently mounted editor without forcing constant re-renders */
  const readActiveEditorMarkdown = useCallback((): string => {
    if (!activeTab) return "";
    if (isVirtualPreview) {
      return activeTab.content;
    }
    if (activeTab.mode === "wysiwyg" && wysiwygRef.current) {
      return wysiwygRef.current.getMarkdown();
    }
    if (activeTab.mode === "source" && sourceRef.current) {
      return sourceRef.current.getMarkdown();
    }
    return activeTab.content;
  }, [activeTab, isVirtualPreview]);

  /** Read current scroll/cursor anchor from the mounted editor */
  const readActiveEditorAnchor = useCallback((): ViewAnchor | undefined => {
    if (!activeTab) return undefined;
    if (isVirtualPreview && virtualRef.current) {
      return virtualRef.current.getViewAnchor();
    }
    if (activeTab.mode === "wysiwyg" && wysiwygRef.current) {
      return wysiwygRef.current.getViewAnchor();
    }
    if (activeTab.mode === "source" && sourceRef.current) {
      return sourceRef.current.getViewAnchor();
    }
    return activeTab.viewAnchor;
  }, [activeTab, isVirtualPreview]);

  /** Snapshot current editor content & view position into activeTab before switching tabs */
  const flushActiveTabContent = useCallback((): string => {
    if (!activeTab) return "";
    const latest = readActiveEditorMarkdown();
    const anchor = readActiveEditorAnchor();
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTab.id
          ? { ...t, content: latest, viewAnchor: anchor }
          : t
      )
    );
    return latest;
  }, [activeTab, readActiveEditorMarkdown, readActiveEditorAnchor]);

  const refreshTree = useCallback(async (dir?: string | null) => {
    const target = dir ?? workspacePath;
    if (!target || !isTauriEnv()) return;
    try {
      const nodes = await readDirectoryTree(target, 8);
      setFileTree(nodes);
    } catch (err) {
      showToast(`读取目录失败: ${String(err)}`);
    }
  }, [workspacePath, showToast]);
  refreshTreeRef.current = refreshTree;

  const openFileFromPath = useCallback(
    async (
      filePath: string,
      jumpOptions?: { line: number; query?: string }
    ) => {
      try {
        // Check if already open in an existing tab
        const existing = tabs.find(
          (t) =>
            t.filePath &&
            t.filePath.toLowerCase() === filePath.toLowerCase()
        );
        if (existing) {
          if (existing.id !== activeTab?.id) {
            flushActiveTabContent();
          }
          if (jumpOptions) {
            setTabs((prev) =>
              prev.map((t) =>
                t.id === existing.id
                  ? {
                      ...t,
                      pendingJump: {
                        line: jumpOptions.line,
                        query: jumpOptions.query,
                        nonce: Date.now(),
                      },
                    }
                  : t
              )
            );
          }
          setActiveTabId(existing.id);
          return;
        }

        const res = await readMarkdownFile(filePath);
        const isLarge =
          res.sizeBytes >= LARGE_FILE_BYTES_THRESHOLD ||
          res.lineCount >= LARGE_FILE_LINES_THRESHOLD;

        flushActiveTabContent();

        const newTab: DocumentTab = {
          id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: res.name,
          filePath: res.path,
          content: res.content,
          isDirty: false,
          mode: "wysiwyg",
          isLargeFile: isLarge,
          forceEditableWysiwyg: false,
          sizeBytes: res.sizeBytes,
          lineCount: res.lineCount,
          revision: 1,
          pendingJump: jumpOptions
            ? {
                line: jumpOptions.line,
                query: jumpOptions.query,
                nonce: Date.now(),
              }
            : undefined,
        };

        setTabs((prev) => {
          // Replace pristine welcome tab on first file open
          if (
            prev.length === 1 &&
            !prev[0].filePath &&
            !prev[0].isDirty &&
            prev[0].title === "欢迎使用.md"
          ) {
            return [newTab];
          }
          return [...prev, newTab];
        });
        setActiveTabId(newTab.id);

        if (isLarge) {
          showToast(
            `已为大文档 (${formatFileSize(res.sizeBytes)}, ${res.lineCount.toLocaleString()} 行) 开启极速只读渲染模式`
          );
        }

        // If no workspace is open yet, default workspace to the file's parent directory
        if (!workspacePath) {
          const lastSep = Math.max(
            res.path.lastIndexOf("\\"),
            res.path.lastIndexOf("/")
          );
          if (lastSep > 0) {
            const parentDir = res.path.slice(0, lastSep);
            setWorkspacePath(parentDir);
            void refreshTree(parentDir);
          }
        }
      } catch (err) {
        showToast(`打开文件失败: ${String(err)}`);
      }
    },
    [tabs, activeTab, flushActiveTabContent, workspacePath, refreshTree, showToast]
  );

  openFileFromPathRef.current = openFileFromPath;

  // Execute pending jump after switching/opening a tab from Workspace Search
  useEffect(() => {
    if (!activeTab?.pendingJump) return;
    const { line, query } = activeTab.pendingJump;
    const timer = window.setTimeout(() => {
      if (isVirtualPreview) {
        virtualRef.current?.scrollToLine(line);
        if (query) {
          virtualRef.current?.setSearch({
            query,
            caseSensitive: false,
            useRegex: false,
            wholeWord: false,
          });
        }
      } else if (activeTab.mode === "source") {
        sourceRef.current?.scrollToLine(line);
        if (query) {
          sourceRef.current?.setSearch({
            query,
            caseSensitive: false,
            useRegex: false,
            wholeWord: false,
          });
        }
      } else if (query) {
        wysiwygRef.current?.jumpToSearchQuery(query);
      }
      setTabs((prev) =>
        prev.map((t) =>
          t.id === activeTab.id ? { ...t, pendingJump: undefined } : t
        )
      );
    }, 120);
    return () => window.clearTimeout(timer);
  }, [activeTab?.id, activeTab?.mode, activeTab?.pendingJump, isVirtualPreview]);

  // Open startup CLI files + subscribe to single-instance & native drag-drop events
  useEffect(() => {
    if (!isTauriEnv()) return;
    let unlistenOpen: (() => void) | null = null;
    let unlistenDrop: (() => void) | null = null;

    void (async () => {
      const startup = await getStartupFiles();
      for (const p of startup) {
        await openFileFromPathRef.current?.(p);
      }

      unlistenOpen = await listen<string[]>("open-files", (event) => {
        for (const p of event.payload || []) {
          void openFileFromPathRef.current?.(p);
        }
      });

      let unlistenDragOver: (() => void) | undefined;
      let unlistenDragLeave: (() => void) | undefined;

      const resolveSidebarDropTarget = (pos?: {
        x: number;
        y: number;
      }): { inSidebar: boolean; dirPath: string | null } => {
        if (!pos) return { inSidebar: false, dirPath: null };
        const dpr = window.devicePixelRatio || 1;
        const candidates: [number, number][] =
          dpr !== 1
            ? [
                [pos.x / dpr, pos.y / dpr],
                [pos.x, pos.y],
              ]
            : [[pos.x, pos.y]];

        for (const [cx, cy] of candidates) {
          const el = document.elementFromPoint(cx, cy) as HTMLElement | null;
          if (!el) continue;
          const sidebarEl = el.closest('[data-sidebar-root="true"]');
          if (sidebarEl) {
            const dropEl = el.closest("[data-drop-dir]") as HTMLElement | null;
            const dropDir =
              dropEl?.getAttribute("data-drop-dir") ||
              workspacePathRef.current ||
              null;
            return { inSidebar: true, dirPath: dropDir };
          }
        }
        return { inSidebar: false, dirPath: null };
      };

      unlistenDragOver = await listen<{
        position?: { x: number; y: number };
      }>("tauri://drag-over", (event) => {
        const hit = resolveSidebarDropTarget(event.payload?.position);
        if (hit.inSidebar && hit.dirPath) {
          setExternalDropTargetDir((prev) =>
            prev === hit.dirPath ? prev : hit.dirPath
          );
        } else {
          setExternalDropTargetDir((prev) => (prev === null ? prev : null));
        }
      });

      unlistenDragLeave = await listen("tauri://drag-leave", () => {
        setExternalDropTargetDir(null);
      });

      unlistenDrop = await listen<{
        paths?: string[];
        position?: { x: number; y: number };
      }>("tauri://drag-drop", async (event) => {
        setExternalDropTargetDir(null);
        const paths = event.payload?.paths || [];
        if (paths.length === 0) return;

        const hit = resolveSidebarDropTarget(event.payload?.position);

        // 1. Dropped onto the left File Sidebar
        if (hit.inSidebar) {
          // If no workspace open yet and a folder was dropped -> open it as workspace
          if (!workspacePathRef.current) {
            for (const p of paths) {
              if (await isDirectoryPath(p)) {
                setWorkspacePath(p);
                setSidebarVisible(true);
                setSidebarTab("files");
                await refreshTreeRef.current?.(p);
                showToast(`已打开工作区文件夹`);
                return;
              }
            }
          }

          // Workspace is open -> copy dragged files/folders right into the hovered folder!
          if (hit.dirPath) {
            try {
              const imported = await importExternalEntries(paths, hit.dirPath);
              await refreshTreeRef.current?.(workspacePathRef.current);
              const folderLabel =
                hit.dirPath.split(/[\\/]/).filter(Boolean).pop() || hit.dirPath;
              if (imported.length > 0) {
                showToast(
                  `已拖入 ${imported.length} 个项目到「${folderLabel}」`
                );
                if (imported.length === 1 && MD_EXT_REGEX.test(imported[0])) {
                  await openFileFromPathRef.current?.(imported[0]);
                }
              }
            } catch (err) {
              showToast(`拖入文件失败: ${String(err)}`);
            }
            return;
          }
        }

        // 2. Dropped onto Editor area (or folder dropped when no workspace open)
        const currentTab = activeTabRef.current;
        for (const p of paths) {
          if (await isDirectoryPath(p)) {
            setWorkspacePath(p);
            setSidebarVisible(true);
            setSidebarTab("files");
            await refreshTreeRef.current?.(p);
            showToast("已打开拖入的文件夹为工作区");
            continue;
          }
          if (MD_EXT_REGEX.test(p)) {
            await openFileFromPathRef.current?.(p);
          } else if (IMAGE_EXT_REGEX.test(p)) {
            try {
              const saved = await copyImageToAssets(
                currentTab?.filePath ?? null,
                p
              );
              if (currentTab?.mode === "wysiwyg") {
                wysiwygRef.current?.insertImage(saved.relativePath);
              } else {
                sourceRef.current?.insertImage(saved.relativePath);
              }
              showToast(`已复制图片到 ${saved.relativePath}`);
            } catch (err) {
              showToast(`插入图片失败: ${String(err)}`);
            }
          }
        }
      });

      const prevUnlistenDrop = unlistenDrop;
      unlistenDrop = () => {
        prevUnlistenDrop?.();
        unlistenDragOver?.();
        unlistenDragLeave?.();
      };
    })();

    return () => {
      unlistenOpen?.();
      unlistenDrop?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveTab = useCallback(
    async (forceSaveAs = false, silent = false) => {
      if (!activeTab) return;
      const markdown = readActiveEditorMarkdown();
      let targetPath = forceSaveAs ? null : activeTab.filePath;

      if (!targetPath) {
        if (silent) return;
        if (!isTauriEnv()) {
          showToast("浏览器预览模式无法写入磁盘");
          return;
        }
        targetPath = await pickSaveMarkdownPath(activeTab.title);
        if (!targetPath) return;
      }

      const isNewFile = !activeTab.filePath || forceSaveAs;
      try {
        const res = await writeMarkdownFile(targetPath, markdown);
        const fileName =
          res.path.split(/[\\/]/).filter(Boolean).pop() || activeTab.title;
        setTabs((prev) =>
          prev.map((t) =>
            t.id === activeTab.id
              ? {
                  ...t,
                  filePath: res.path,
                  title: fileName,
                  content: markdown,
                  isDirty: false,
                  sizeBytes: res.sizeBytes,
                }
              : t
          )
        );
        if (!silent) {
          showToast(`已保存 ${fileName}`);
        }
        if (workspacePath && isNewFile) void refreshTree(workspacePath);
      } catch (err) {
        showToast(`保存失败: ${String(err)}`);
      }
    },
    [activeTab, readActiveEditorMarkdown, workspacePath, refreshTree, showToast]
  );

  // Debounced silent auto-save when enabled
  const scheduleAutoSave = useCallback(() => {
    if (!autoSave || !activeTab?.filePath) return;
    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = window.setTimeout(() => {
      void handleSaveTab(false, true);
    }, 1200);
  }, [autoSave, activeTab?.filePath, handleSaveTab]);

  // Clear pending auto-save timer when switching active tab
  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [activeTab?.id]);

  const handleEditorDirty = useCallback(() => {
    if (!activeTab) return;
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTab.id && !t.isDirty ? { ...t, isDirty: true } : t))
    );
    scheduleAutoSave();
  }, [activeTab, scheduleAutoSave]);

  const handleSelectTab = (id: string) => {
    if (id === activeTab?.id) return;
    flushActiveTabContent();
    setActiveTabId(id);
    setSearchSummary({ activeIndex: -1, total: 0 });
  };

  const handleNewTab = () => {
    flushActiveTabContent();
    const next = createEmptyTab(untitledCounterRef.current++);
    setTabs((prev) => [...prev, next]);
    setActiveTabId(next.id);
  };

  const handleCloseTab = (id: string) => {
    const target = tabs.find((t) => t.id === id);
    if (target?.isDirty) {
      const ok = window.confirm(`"${target.title}" 尚未保存，确定关闭吗？`);
      if (!ok) return;
    }
    setTabs((prev) => {
      const filtered = prev.filter((t) => t.id !== id);
      if (filtered.length === 0) {
        const fresh = createEmptyTab(untitledCounterRef.current++);
        setActiveTabId(fresh.id);
        return [fresh];
      }
      if (id === activeTab?.id) {
        const closedIdx = prev.findIndex((t) => t.id === id);
        const nextActive = filtered[Math.max(0, closedIdx - 1)] || filtered[0];
        setActiveTabId(nextActive.id);
      }
      return filtered;
    });
  };

  const handleToggleMode = useCallback(() => {
    if (!activeTab) return;
    const latest = readActiveEditorMarkdown();
    const anchor = readActiveEditorAnchor();
    const nextMode = activeTab.mode === "wysiwyg" ? "source" : "wysiwyg";
    const nextBytes = new Blob([latest]).size;
    let nextLines = 1;
    for (let i = 0; i < latest.length; i++) {
      if (latest.charCodeAt(i) === 10) nextLines++;
    }
    const nextIsLarge =
      nextBytes >= LARGE_FILE_BYTES_THRESHOLD ||
      nextLines >= LARGE_FILE_LINES_THRESHOLD;
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTab.id
          ? {
              ...t,
              content: latest,
              viewAnchor: anchor,
              mode: nextMode,
              isLargeFile: nextIsLarge,
              sizeBytes: nextBytes,
              lineCount: nextLines,
              revision: t.revision + 1,
            }
          : t
      )
    );
    setSearchSummary({ activeIndex: -1, total: 0 });
  }, [activeTab, readActiveEditorMarkdown, readActiveEditorAnchor]);

  const handleSwitchToSourceAtLine = useCallback(
    (line: number) => {
      if (!activeTab) return;
      const clampedLine = Math.max(1, line);
      const ratio =
        activeTab.lineCount > 1
          ? Math.min(1, Math.max(0, (clampedLine - 1) / (activeTab.lineCount - 1)))
          : 0;
      setTabs((prev) =>
        prev.map((t) =>
          t.id === activeTab.id
            ? {
                ...t,
                mode: "source",
                viewAnchor: {
                  line: clampedLine,
                  scrollRatio: ratio,
                  viewportOffsetPx: 64,
                  hasCursor: true,
                },
                revision: t.revision + 1,
              }
            : t
        )
      );
      setSearchSummary({ activeIndex: -1, total: 0 });
      showToast(`已定位至第 ${clampedLine.toLocaleString()} 行源码编辑`);
    },
    [activeTab, showToast]
  );

  const handleToggleForceEditableWysiwyg = useCallback(
    (force: boolean) => {
      if (!activeTab) return;
      const latest = readActiveEditorMarkdown();
      const anchor = readActiveEditorAnchor();
      setTabs((prev) =>
        prev.map((t) =>
          t.id === activeTab.id
            ? {
                ...t,
                content: latest,
                viewAnchor: anchor,
                mode: "wysiwyg",
                forceEditableWysiwyg: force,
                revision: t.revision + 1,
              }
            : t
        )
      );
      setSearchSummary({ activeIndex: -1, total: 0 });
      showToast(
        force
          ? "已切换为可编辑实时排版模式（大文档可能略慢）"
          : "已返回极速只读渲染模式"
      );
    },
    [activeTab, readActiveEditorMarkdown, readActiveEditorAnchor, showToast]
  );

  const handleOpenFileDialog = async () => {
    if (!isTauriEnv()) return;
    const files = await pickOpenMarkdownFiles();
    for (const f of files) {
      await openFileFromPath(f);
    }
  };

  const handleOpenFolderDialog = async () => {
    if (!isTauriEnv()) return;
    const folder = await pickWorkspaceFolder();
    if (!folder) return;
    setWorkspacePath(folder);
    setSidebarVisible(true);
    setSidebarTab("files");
    await refreshTree(folder);
  };

  const rewriteTabsForPathMove = (oldPath: string, newPath: string) => {
    const oldNorm = oldPath.replace(/[\\/]+$/, "");
    const oldLower = oldNorm.toLowerCase();
    setTabs((prev) =>
      prev.map((t) => {
        if (!t.filePath) return t;
        const curLower = t.filePath.toLowerCase();
        if (curLower === oldLower) {
          const name =
            newPath.split(/[\\/]/).filter(Boolean).pop() || t.title;
          return { ...t, filePath: newPath, title: name };
        }
        if (
          curLower.startsWith(`${oldLower}\\`) ||
          curLower.startsWith(`${oldLower}/`)
        ) {
          const suffix = t.filePath.slice(oldNorm.length);
          const updatedPath = `${newPath}${suffix}`;
          return { ...t, filePath: updatedPath };
        }
        return t;
      })
    );
  };

  const handleCreateFile = async (dirPath: string, fileName: string) => {
    if (!fileName.trim()) return;
    try {
      const createdPath = await createNewFileInDir(dirPath, fileName.trim());
      await refreshTree(workspacePath);
      await openFileFromPath(createdPath);
    } catch (err) {
      showToast(`创建文件失败: ${String(err)}`);
    }
  };

  const handleCreateFolder = async (dirPath: string, folderName: string) => {
    if (!folderName.trim()) return;
    try {
      await createNewFolderInDir(dirPath, folderName.trim());
      await refreshTree(workspacePath);
      showToast(`已新建文件夹「${folderName.trim()}」`);
    } catch (err) {
      showToast(`新建文件夹失败: ${String(err)}`);
    }
  };

  const handleRenameEntry = async (oldPath: string, newName: string) => {
    if (!newName.trim()) return;
    try {
      const newPath = await renameFilePath(oldPath, newName.trim());
      rewriteTabsForPathMove(oldPath, newPath);
      await refreshTree(workspacePath);
      showToast(`已重命名为「${newName.trim()}」`);
    } catch (err) {
      showToast(`重命名失败: ${String(err)}`);
    }
  };

  const handleDeleteEntry = async (
    targetPath: string,
    isDir: boolean,
    name: string
  ) => {
    const ok = window.confirm(
      isDir
        ? `确定要永久删除文件夹「${name}」及其中的所有文件吗？`
        : `确定要永久删除文件「${name}」吗？`
    );
    if (!ok) return;
    try {
      await deleteFilePath(targetPath);
      const delNorm = targetPath.replace(/[\\/]+$/, "").toLowerCase();
      setTabs((prev) =>
        prev.map((t) => {
          if (!t.filePath) return t;
          const fl = t.filePath.toLowerCase();
          if (
            fl === delNorm ||
            fl.startsWith(`${delNorm}\\`) ||
            fl.startsWith(`${delNorm}/`)
          ) {
            return { ...t, filePath: null, isDirty: true };
          }
          return t;
        })
      );
      await refreshTree(workspacePath);
      showToast(`已删除「${name}」`);
    } catch (err) {
      showToast(`删除失败: ${String(err)}`);
    }
  };

  const handleCopyEntry = async (sourcePath: string, targetDir: string) => {
    try {
      const dest = await copyEntryToDir(sourcePath, targetDir);
      const destName = dest.split(/[\\/]/).filter(Boolean).pop() || dest;
      await refreshTree(workspacePath);
      showToast(`已复制为「${destName}」`);
    } catch (err) {
      showToast(`复制失败: ${String(err)}`);
    }
  };

  const handleMoveEntry = async (sourcePath: string, targetDir: string) => {
    try {
      const dest = await moveEntryToDir(sourcePath, targetDir);
      if (dest.toLowerCase() !== sourcePath.toLowerCase()) {
        rewriteTabsForPathMove(sourcePath, dest);
        await refreshTree(workspacePath);
        const destName = dest.split(/[\\/]/).filter(Boolean).pop() || dest;
        showToast(`已移动「${destName}」`);
      }
    } catch (err) {
      showToast(`移动失败: ${String(err)}`);
    }
  };

  const handleRevealInExplorer = async (targetPath: string) => {
    try {
      await revealInExplorer(targetPath);
    } catch (err) {
      showToast(`打开资源管理器失败: ${String(err)}`);
    }
  };

  const handleCopyTextToClipboard = (text: string, label: string) => {
    navigator.clipboard
      ?.writeText(text)
      .then(() => showToast(`已复制${label}`))
      .catch(() => showToast(`复制${label}失败`));
  };

  const handlePreviewImage = async (imagePath: string) => {
    const name = imagePath.split(/[\\/]/).filter(Boolean).pop() || imagePath;
    try {
      const dataUrl = await readImageAsDataUrl(null, imagePath);
      setPreviewImage({ path: imagePath, name, dataUrl });
    } catch (err) {
      showToast(`无法预览图片: ${String(err)}`);
    }
  };

  const handleInsertImageFromTree = async (imagePath: string) => {
    const docPath = activeTab?.filePath ?? null;
    let mdSrc = imagePath.replace(/\\/g, "/");

    if (docPath) {
      const docDir = docPath
        .slice(0, Math.max(docPath.lastIndexOf("\\"), docPath.lastIndexOf("/")))
        .replace(/\\/g, "/");
      const normImg = imagePath.replace(/\\/g, "/");
      if (normImg.toLowerCase().startsWith(`${docDir.toLowerCase()}/`)) {
        mdSrc = normImg.slice(docDir.length + 1);
      } else if (isTauriEnv()) {
        try {
          const saved = await copyImageToAssets(docPath, imagePath);
          mdSrc = saved.relativePath;
        } catch {
          // fallback to absolute path
        }
      }
    }

    const alt = (
      imagePath.split(/[\\/]/).filter(Boolean).pop() || "image"
    ).replace(/\.[^.]+$/, "");
    if (activeTab?.mode === "wysiwyg") {
      wysiwygRef.current?.insertImage(mdSrc, alt);
    } else {
      sourceRef.current?.insertImage(mdSrc, alt);
    }
    showToast(`已插入图片 ${mdSrc}`);
  };

  const handleInsertImage = async () => {
    if (!isTauriEnv()) {
      const url = window.prompt("输入图片 URL 或路径：");
      if (!url) return;
      if (activeTab?.mode === "wysiwyg") {
        wysiwygRef.current?.insertImage(url);
      } else {
        sourceRef.current?.insertImage(url);
      }
      return;
    }

    const picked = await pickImageFile();
    if (!picked) return;
    try {
      const saved = await copyImageToAssets(activeTab?.filePath ?? null, picked);
      if (activeTab?.mode === "wysiwyg") {
        wysiwygRef.current?.insertImage(saved.relativePath);
      } else {
        sourceRef.current?.insertImage(saved.relativePath);
      }
      showToast(`图片已保存到 ${saved.relativePath}`);
    } catch (err) {
      showToast(`插入图片失败: ${String(err)}`);
    }
  };

  const handleExportHtml = async () => {
    if (!activeTab) return;
    const markdown = readActiveEditorMarkdown();
    try {
      showToast("正在生成独立 HTML...");
      const html = await buildStandaloneHtml({
        title: activeTab.title.replace(/\.(md|markdown)$/i, ""),
        markdown,
        theme,
        docPath: activeTab.filePath,
      });

      if (isTauriEnv()) {
        const dest = await pickExportHtmlPath(activeTab.title);
        if (!dest) return;
        await exportHtmlFile(dest, html);
        showToast("已成功导出 HTML 文件");
      } else {
        const blob = new Blob([html], { type: "text/html;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${activeTab.title}.html`;
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      showToast(`导出 HTML 失败: ${String(err)}`);
    }
  };

  const handleExportPdf = async () => {
    if (activeTab?.mode === "source") {
      showToast("提示：切换到「实时排版」模式后再打印 PDF 效果更佳");
    } else {
      wysiwygRef.current?.collapseActiveSyntax();
      showToast("正在预加载公式字体、图表与图片...");
      // Disable content-visibility BEFORE printing so all off-screen fonts/SVGs paint completely
      document.documentElement.classList.add("is-printing");
      await Promise.all([
        preloadAllKatexFonts(),
        waitForAllMermaidRenders(),
        waitForAllLocalImages(),
      ]);
      // Allow two animation frames for WebView2 to lay out and rasterize all newly visible blocks
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r))
      );
    }

    const cleanup = () => {
      document.documentElement.classList.remove("is-printing");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.print();
    // Fallback cleanup in case afterprint does not fire
    window.setTimeout(cleanup, 3000);
  };

  // Search bar handlers driving active editor (Virtual Preview, WYSIWYG, or Source)
  const applySearchToActiveEditor = useCallback(
    (opts: SearchOptions) => {
      const params = {
        query: opts.query,
        caseSensitive: opts.caseSensitive,
        useRegex: opts.useRegex,
        wholeWord: opts.wholeWord,
      };
      if (isVirtualPreview) {
        virtualRef.current?.setSearch(params);
      } else if (activeTab?.mode === "wysiwyg") {
        wysiwygRef.current?.setSearch(params);
      } else {
        sourceRef.current?.setSearch(params);
      }
    },
    [activeTab?.mode, isVirtualPreview]
  );

  const handleChangeSearchOptions = (patch: Partial<SearchOptions>) => {
    setSearchOptions((prev) => {
      const next = { ...prev, ...patch };
      if (
        patch.query !== undefined ||
        patch.caseSensitive !== undefined ||
        patch.useRegex !== undefined ||
        patch.wholeWord !== undefined
      ) {
        applySearchToActiveEditor(next);
      }
      return next;
    });
  };

  const handleSearchNext = () => {
    if (isVirtualPreview) {
      virtualRef.current?.nextMatch();
    } else if (activeTab?.mode === "wysiwyg") {
      wysiwygRef.current?.nextMatch();
    } else {
      sourceRef.current?.nextMatch();
    }
  };

  const handleSearchPrev = () => {
    if (isVirtualPreview) {
      virtualRef.current?.prevMatch();
    } else if (activeTab?.mode === "wysiwyg") {
      wysiwygRef.current?.prevMatch();
    } else {
      sourceRef.current?.prevMatch();
    }
  };

  const handleReplaceCurrent = () => {
    if (isVirtualPreview) {
      showToast("只读预览模式不支持替换，请按 Ctrl+/ 切至源码模式极速替换");
      return;
    }
    if (activeTab?.mode === "wysiwyg") {
      wysiwygRef.current?.replaceCurrent(searchOptions.replaceText);
    } else {
      sourceRef.current?.replaceCurrent(searchOptions.replaceText);
    }
  };

  const handleReplaceAll = () => {
    if (isVirtualPreview) {
      showToast("只读预览模式不支持替换，请按 Ctrl+/ 切至源码模式极速替换");
      return;
    }
    if (activeTab?.mode === "wysiwyg") {
      wysiwygRef.current?.replaceAll(searchOptions.replaceText);
    } else {
      sourceRef.current?.replaceAll(searchOptions.replaceText);
    }
  };

  const handleCloseSearch = useCallback(() => {
    setSearchOpen(false);
    setSearchSummary({ activeIndex: -1, total: 0 });
    virtualRef.current?.clearSearch();
    wysiwygRef.current?.clearSearch();
    sourceRef.current?.clearSearch();
    if (!isVirtualPreview) {
      if (activeTab?.mode === "wysiwyg") {
        wysiwygRef.current?.focus();
      } else {
        sourceRef.current?.focus();
      }
    }
  }, [activeTab?.mode, isVirtualPreview]);

  const handleJumpToOutline = (item: OutlineItem) => {
    if (isVirtualPreview) {
      virtualRef.current?.scrollToHeading(item.index, item);
    } else if (activeTab?.mode === "wysiwyg") {
      wysiwygRef.current?.scrollToHeading(item.index);
    } else if (item.line) {
      sourceRef.current?.scrollToLine(item.line);
    }
  };

  const handleFormatAction = (action: string, payload?: unknown) => {
    if (isVirtualPreview) {
      showToast("当前为大文档只读渲染模式，双击段落或按 Ctrl+/ 切至源码模式编辑");
      return;
    }
    if (activeTab?.mode === "wysiwyg") {
      wysiwygRef.current?.runAction(action, payload);
    } else {
      sourceRef.current?.runAction(action, payload);
    }
  };

  const handleTemplateAction = (templateId: TemplateId) => {
    const currentMd = readActiveEditorMarkdown();
    const { title, content } = buildDocumentTemplate(templateId);

    // If current tab is blank, populate it directly; otherwise open a fresh tab
    if (activeTab && currentMd.trim().length === 0) {
      setTabs((prev) =>
        prev.map((t) =>
          t.id === activeTab.id
            ? {
                ...t,
                title: t.filePath ? t.title : title,
                content,
                isDirty: true,
                mode: "wysiwyg",
                sizeBytes: new Blob([content]).size,
                lineCount: content.split("\n").length,
                revision: t.revision + 1,
                viewAnchor: undefined,
              }
            : t
        )
      );
      showToast("已在当前空白文档载入「待办事项与工作排期」模板");
      return;
    }

    flushActiveTabContent();
    const newTab: DocumentTab = {
      id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      filePath: null,
      content,
      isDirty: true,
      mode: "wysiwyg",
      isLargeFile: false,
      sizeBytes: new Blob([content]).size,
      lineCount: content.split("\n").length,
      revision: 1,
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTab.id);
    showToast("已新建「待办事项与工作排期」模板");
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Press Esc anywhere to close image preview or clear active search highlights
      if (e.key === "Escape" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (previewImage) {
          e.preventDefault();
          setPreviewImage(null);
          return;
        }
        if (searchOpen || searchSummary.total > 0) {
          e.preventDefault();
          handleCloseSearch();
        }
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        setZoomPercent((prev) => {
          const next = Math.min(200, prev + 10);
          showToast(`缩放 ${next}%`);
          return next;
        });
        return;
      } else if (e.key === "-") {
        e.preventDefault();
        setZoomPercent((prev) => {
          const next = Math.max(50, prev - 10);
          showToast(`缩放 ${next}%`);
          return next;
        });
        return;
      } else if (e.key === "0") {
        e.preventDefault();
        setZoomPercent(100);
        showToast("缩放已重置为 100%");
        return;
      }

      if (e.key === "/") {
        e.preventDefault();
        handleToggleMode();
      } else if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSaveTab(e.shiftKey);
      } else if (e.key.toLowerCase() === "f" && e.shiftKey) {
        e.preventDefault();
        setSidebarVisible(true);
        setSidebarTab("search");
        setSearchFocusNonce((n) => n + 1);
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSearchOpen(true);
        setShowReplace(false);
      } else if (e.key.toLowerCase() === "h") {
        e.preventDefault();
        setSearchOpen(true);
        setShowReplace(true);
      } else if (e.key.toLowerCase() === "o") {
        e.preventDefault();
        void handleOpenFileDialog();
      } else if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        handleNewTab();
      } else if (e.key.toLowerCase() === "w") {
        e.preventDefault();
        if (activeTab) handleCloseTab(activeTab.id);
      } else if (e.key.toLowerCase() === "b" && e.shiftKey) {
        e.preventDefault();
        setSidebarVisible((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleToggleMode, handleSaveTab, handleCloseSearch, activeTab, searchOpen, searchSummary.total, previewImage, showToast]);

  // Resizable sidebar drag handler
  const startSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(Math.max(startW + (ev.clientX - startX), 180), 480);
      setSidebarWidth(next);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <div className="app-shell">
      <Toolbar
        sidebarVisible={sidebarVisible}
        mode={activeTab?.mode ?? "wysiwyg"}
        theme={theme}
        focusMode={focusMode}
        typewriterMode={typewriterMode}
        isDirty={activeTab?.isDirty ?? false}
        onToggleSidebar={() => setSidebarVisible((v) => !v)}
        onOpenFile={() => void handleOpenFileDialog()}
        onOpenFolder={() => void handleOpenFolderDialog()}
        onSave={() => void handleSaveTab(false)}
        onToggleMode={handleToggleMode}
        onFormatAction={handleFormatAction}
        onInsertImage={() => void handleInsertImage()}
        onTemplateAction={handleTemplateAction}
        onOpenFind={() => {
          setSearchOpen(true);
          setShowReplace(false);
        }}
        onOpenGlobalSearch={() => {
          setSidebarVisible(true);
          setSidebarTab("search");
          setSearchFocusNonce((n) => n + 1);
        }}
        onChangeTheme={setTheme}
        onToggleFocusMode={() => setFocusMode((v) => !v)}
        onToggleTypewriterMode={() => setTypewriterMode((v) => !v)}
        onExportHtml={() => void handleExportHtml()}
        onExportPdf={() => void handleExportPdf()}
      />

      <div className="workspace-body">
        <Sidebar
          visible={sidebarVisible}
          width={sidebarWidth}
          activeTab={sidebarTab}
          workspacePath={workspacePath}
          fileTree={fileTree}
          activeFilePath={activeTab?.filePath ?? null}
          outline={outline}
          searchFocusNonce={searchFocusNonce}
          externalDropTargetDir={externalDropTargetDir}
          onTabChange={setSidebarTab}
          onOpenFolder={() => void handleOpenFolderDialog()}
          onRefreshTree={() => void refreshTree()}
          onCreateFile={handleCreateFile}
          onCreateFolder={handleCreateFolder}
          onRenameEntry={handleRenameEntry}
          onDeleteEntry={handleDeleteEntry}
          onCopyEntry={handleCopyEntry}
          onMoveEntry={handleMoveEntry}
          onRevealInExplorer={handleRevealInExplorer}
          onCopyTextToClipboard={handleCopyTextToClipboard}
          onOpenFile={(path) => void openFileFromPath(path)}
          onPreviewImage={(path) => void handlePreviewImage(path)}
          onInsertImageFromTree={(path) => void handleInsertImageFromTree(path)}
          onJumpToOutline={handleJumpToOutline}
          onJumpToSearchMatch={(path, line, query) =>
            void openFileFromPath(path, { line, query })
          }
        />

        {sidebarVisible && (
          <div
            className="sidebar-resizer"
            onMouseDown={startSidebarResize}
            title="拖动调整侧边栏宽度"
          />
        )}

        <main className="editor-workspace">
          <TabBar
            tabs={tabs}
            activeTabId={activeTab?.id ?? ""}
            onSelectTab={handleSelectTab}
            onCloseTab={handleCloseTab}
            onNewTab={handleNewTab}
          />

          {activeTab?.isLargeFile && activeTab.mode === "source" && (
            <div className="large-file-banner">
              <div className="large-file-banner-text">
                <Zap size={14} />
                <span>
                  大文档极速源码模式（{formatFileSize(activeTab.sizeBytes)} ·{" "}
                  {activeTab.lineCount.toLocaleString()} 行）：已启用虚拟滚动以保证丝滑编辑与毫秒级搜索。
                </span>
              </div>
              <button
                type="button"
                className="text-btn small"
                onClick={handleToggleMode}
              >
                返回渲染预览 (Ctrl+/)
              </button>
            </div>
          )}

          {activeTab?.isLargeFile &&
            activeTab.mode === "wysiwyg" &&
            activeTab.forceEditableWysiwyg && (
              <div className="large-file-banner">
                <div className="large-file-banner-text">
                  <Zap size={14} />
                  <span>
                    当前处于大文档「可编辑实时排版」模式（
                    {activeTab.lineCount.toLocaleString()} 行），若感觉卡顿可随时切回极速只读渲染。
                  </span>
                </div>
                <button
                  type="button"
                  className="text-btn small"
                  onClick={() => handleToggleForceEditableWysiwyg(false)}
                >
                  切回极速只读渲染
                </button>
              </div>
            )}

          <div className="editor-stage">
            <SearchBar
              open={searchOpen}
              showReplace={showReplace}
              options={searchOptions}
              summary={searchSummary}
              onToggleReplace={() => setShowReplace((v) => !v)}
              onChangeOptions={handleChangeSearchOptions}
              onNext={handleSearchNext}
              onPrev={handleSearchPrev}
              onReplace={handleReplaceCurrent}
              onReplaceAll={handleReplaceAll}
              onClose={handleCloseSearch}
            />

            {activeTab && isVirtualPreview ? (
              <VirtualMarkdownViewer
                ref={virtualRef}
                tabId={activeTab.id}
                content={activeTab.content}
                lineCount={activeTab.lineCount}
                docPath={activeTab.filePath}
                theme={theme}
                initialAnchor={activeTab.viewAnchor}
                onSwitchToSourceAtLine={handleSwitchToSourceAtLine}
                onForceEditableWysiwyg={() =>
                  handleToggleForceEditableWysiwyg(true)
                }
                onSearchSummaryChange={setSearchSummary}
              />
            ) : activeTab && activeTab.mode === "wysiwyg" ? (
              <WysiwygEditor
                ref={wysiwygRef}
                tabId={activeTab.id}
                revision={activeTab.revision}
                initialContent={activeTab.content}
                initialAnchor={activeTab.viewAnchor}
                docPath={activeTab.filePath}
                focusMode={focusMode}
                typewriterMode={typewriterMode}
                onDirty={handleEditorDirty}
                onOutlineChange={setOutline}
                onStatsChange={setStats}
                onSearchSummaryChange={setSearchSummary}
                onToast={showToast}
              />
            ) : activeTab ? (
              <SourceEditor
                ref={sourceRef}
                tabId={activeTab.id}
                revision={activeTab.revision}
                initialContent={activeTab.content}
                initialAnchor={activeTab.viewAnchor}
                docPath={activeTab.filePath}
                typewriterMode={typewriterMode}
                onDirty={handleEditorDirty}
                onOutlineChange={setOutline}
                onStatsChange={setStats}
                onSearchSummaryChange={setSearchSummary}
                onCursorLineChange={(line, col) => setCursorPos({ line, col })}
                onToast={showToast}
              />
            ) : null}
          </div>
        </main>
      </div>

      <StatusBar
        mode={activeTab?.mode ?? "wysiwyg"}
        isLargeFile={activeTab?.isLargeFile ?? false}
        filePath={activeTab?.filePath ?? null}
        sizeBytes={activeTab?.sizeBytes ?? 0}
        stats={stats}
        cursorPos={cursorPos}
        autoSave={autoSave}
        zoomPercent={zoomPercent}
        onToggleMode={handleToggleMode}
        onResetZoom={() => {
          setZoomPercent(100);
          showToast("缩放已重置为 100%");
        }}
        onToggleAutoSave={() => {
          setAutoSave((v) => {
            const next = !v;
            localStorage.setItem("markdown-autosave", String(next));
            showToast(next ? "已开启自动保存" : "已关闭自动保存");
            return next;
          });
        }}
      />

      {previewImage && (
        <div
          className="image-lightbox-overlay"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="image-lightbox-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="image-lightbox-header">
              <div className="image-lightbox-meta">
                <strong>{previewImage.name}</strong>
                <span title={previewImage.path}>{previewImage.path}</span>
              </div>
              <div className="image-lightbox-actions">
                <button
                  type="button"
                  className="planner-btn primary sm"
                  onClick={() => {
                    const p = previewImage.path;
                    setPreviewImage(null);
                    void handleInsertImageFromTree(p);
                  }}
                >
                  <ImagePlus size={13} />
                  <span>插入到当前文档</span>
                </button>
                <button
                  type="button"
                  className="planner-btn secondary sm"
                  onClick={() => void handleRevealInExplorer(previewImage.path)}
                >
                  <ExternalLink size={13} />
                  <span>资源管理器</span>
                </button>
                <button
                  type="button"
                  className="planner-icon-btn"
                  title="关闭 (Esc)"
                  onClick={() => setPreviewImage(null)}
                >
                  <X size={15} />
                </button>
              </div>
            </div>
            <div className="image-lightbox-body">
              <img src={previewImage.dataUrl} alt={previewImage.name} />
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast-pill">{toast}</div>}
    </div>
  );
};

export default App;
