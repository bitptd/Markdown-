import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Edit3,
  Eye,
  ExternalLink,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  ImagePlus,
  ListTree,
  RefreshCw,
  Scissors,
  Search,
  CaseSensitive,
  Trash2,
  WholeWord,
  Regex,
  Zap,
  Link2,
} from "lucide-react";
import type {
  FileTreeNode,
  OutlineItem,
  SidebarTab,
  WorkspaceSearchResult,
} from "../types/editor";
import { searchWorkspace } from "../lib/tauriApi";

export interface ExplorerClipboard {
  path: string;
  name: string;
  isDir: boolean;
  mode: "copy" | "cut";
}

interface SidebarProps {
  visible: boolean;
  width: number;
  activeTab: SidebarTab;
  workspacePath: string | null;
  fileTree: FileTreeNode[];
  activeFilePath: string | null;
  outline: OutlineItem[];
  searchFocusNonce: number;
  externalDropTargetDir: string | null;
  onTabChange: (tab: SidebarTab) => void;
  onOpenFolder: () => void;
  onRefreshTree: () => void;
  onCreateFile: (dirPath: string, fileName: string) => Promise<void>;
  onCreateFolder: (dirPath: string, folderName: string) => Promise<void>;
  onRenameEntry: (oldPath: string, newName: string) => Promise<void>;
  onDeleteEntry: (path: string, isDir: boolean, name: string) => Promise<void>;
  onCopyEntry: (sourcePath: string, targetDir: string) => Promise<void>;
  onMoveEntry: (sourcePath: string, targetDir: string) => Promise<void>;
  onRevealInExplorer: (path: string) => Promise<void>;
  onCopyTextToClipboard: (text: string, label: string) => void;
  onOpenFile: (filePath: string) => void;
  onPreviewImage: (imagePath: string) => void;
  onInsertImageFromTree: (imagePath: string) => void;
  onJumpToOutline: (item: OutlineItem) => void;
  onJumpToSearchMatch: (filePath: string, line: number, query: string) => void;
}

const IMAGE_FILE_REGEX = /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i;

function isImageFileName(nameOrPath: string): boolean {
  return IMAGE_FILE_REGEX.test(nameOrPath);
}

function getParentDir(filePath: string): string {
  const idx = Math.max(filePath.lastIndexOf("\\"), filePath.lastIndexOf("/"));
  return idx > 0 ? filePath.slice(0, idx) : filePath;
}

function getRelativePath(root: string, full: string): string {
  const normRoot = root.replace(/[\\/]+$/, "");
  if (full.toLowerCase().startsWith(normRoot.toLowerCase())) {
    return full.slice(normRoot.length).replace(/^[\\/]+/, "");
  }
  return full;
}

function isSamePath(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  return a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();
}

interface InlineCreateState {
  dirPath: string;
  kind: "file" | "folder";
}

interface ContextMenuState {
  x: number;
  y: number;
  node: FileTreeNode | null; // null = workspace root empty area
}

interface TreeItemProps {
  node: FileTreeNode;
  depth: number;
  activeFilePath: string | null;
  selectedPath: string | null;
  cutPath: string | null;
  renamingPath: string | null;
  inlineCreate: InlineCreateState | null;
  internalDropDir: string | null;
  externalDropTargetDir: string | null;
  expandedDirs: Record<string, boolean>;
  onToggleExpand: (path: string) => void;
  onSelect: (node: FileTreeNode) => void;
  onOpenFile: (path: string) => void;
  onPreviewImage: (path: string) => void;
  onContextMenu: (e: React.MouseEvent, node: FileTreeNode) => void;
  onStartInlineCreate: (dirPath: string, kind: "file" | "folder") => void;
  onCommitInlineCreate: (dirPath: string, kind: "file" | "folder", name: string) => void;
  onCancelInlineCreate: () => void;
  onCommitRename: (oldPath: string, newName: string) => void;
  onCancelRename: () => void;
  onInternalDragStart: (e: React.DragEvent, node: FileTreeNode) => void;
  onInternalDragOverDir: (e: React.DragEvent, dirPath: string) => void;
  onInternalDropDir: (e: React.DragEvent, dirPath: string) => void;
  onInternalDragEnd: () => void;
}

const InlineNameInput: React.FC<{
  initialValue: string;
  placeholder: string;
  depth: number;
  isDir: boolean;
  selectStem?: boolean;
  onCommit: (value: string) => void;
  onCancel: () => void;
}> = ({
  initialValue,
  placeholder,
  depth,
  isDir,
  selectStem,
  onCommit,
  onCancel,
}) => {
  const [val, setVal] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);
  const committedRef = useRef(false);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    if (selectStem && initialValue) {
      const dot = initialValue.lastIndexOf(".");
      if (dot > 0 && !isDir) {
        el.setSelectionRange(0, dot);
      } else {
        el.select();
      }
    } else {
      el.select();
    }
  }, [initialValue, isDir, selectStem]);

  const finish = (commit: boolean) => {
    if (committedRef.current) return;
    committedRef.current = true;
    if (commit && val.trim()) {
      onCommit(val.trim());
    } else {
      onCancel();
    }
  };

  return (
    <div
      className="tree-row tree-inline-edit-row"
      style={{ paddingLeft: `${depth * 14 + (isDir ? 8 : 24)}px` }}
      onClick={(e) => e.stopPropagation()}
    >
      {isDir ? (
        <Folder size={14} className="tree-icon folder" />
      ) : (
        <FileText size={14} className="tree-icon file" />
      )}
      <input
        ref={inputRef}
        type="text"
        className="tree-inline-input"
        value={val}
        placeholder={placeholder}
        onChange={(e) => setVal(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            e.preventDefault();
            finish(true);
          } else if (e.key === "Escape") {
            e.preventDefault();
            finish(false);
          }
        }}
        onBlur={() => finish(true)}
      />
    </div>
  );
};

const TreeItem: React.FC<TreeItemProps> = ({
  node,
  depth,
  activeFilePath,
  selectedPath,
  cutPath,
  renamingPath,
  inlineCreate,
  internalDropDir,
  externalDropTargetDir,
  expandedDirs,
  onToggleExpand,
  onSelect,
  onOpenFile,
  onPreviewImage,
  onContextMenu,
  onStartInlineCreate,
  onCommitInlineCreate,
  onCancelInlineCreate,
  onCommitRename,
  onCancelRename,
  onInternalDragStart,
  onInternalDragOverDir,
  onInternalDropDir,
  onInternalDragEnd,
}) => {
  const expanded = expandedDirs[node.path] ?? depth < 1;
  const isActive = !node.isDir && isSamePath(activeFilePath, node.path);
  const isSelected = isSamePath(selectedPath, node.path);
  const isCut = isSamePath(cutPath, node.path);
  const isRenaming = isSamePath(renamingPath, node.path);
  const isDropTarget =
    node.isDir &&
    (isSamePath(internalDropDir, node.path) ||
      isSamePath(externalDropTargetDir, node.path));

  if (isRenaming) {
    return (
      <InlineNameInput
        initialValue={node.name}
        placeholder="输入新名称..."
        depth={depth}
        isDir={node.isDir}
        selectStem
        onCommit={(newName) => {
          if (newName !== node.name) {
            onCommitRename(node.path, newName);
          } else {
            onCancelRename();
          }
        }}
        onCancel={onCancelRename}
      />
    );
  }

  if (node.isDir) {
    const showInlineCreateHere =
      inlineCreate && isSamePath(inlineCreate.dirPath, node.path);

    return (
      <div
        className={`tree-dir-group ${isDropTarget ? "is-drop-target" : ""}`}
        data-drop-dir={node.path}
      >
        <div
          className={`tree-row tree-dir ${isSelected ? "selected" : ""} ${isCut ? "is-cut" : ""} ${isDropTarget ? "is-drop-target" : ""}`}
          style={{ paddingLeft: `${depth * 14 + 8}px` }}
          data-drop-dir={node.path}
          draggable
          onClick={() => {
            onSelect(node);
            onToggleExpand(node.path);
          }}
          onContextMenu={(e) => onContextMenu(e, node)}
          onDragStart={(e) => onInternalDragStart(e, node)}
          onDragOver={(e) => onInternalDragOverDir(e, node.path)}
          onDrop={(e) => onInternalDropDir(e, node.path)}
          onDragEnd={onInternalDragEnd}
          title={node.path}
        >
          <span className="tree-caret">
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </span>
          {expanded ? (
            <FolderOpen size={14} className="tree-icon folder" />
          ) : (
            <Folder size={14} className="tree-icon folder" />
          )}
          <span className="tree-label">{node.name}</span>
          <button
            type="button"
            className="tree-inline-action"
            title="在此文件夹新建 Markdown"
            onClick={(e) => {
              e.stopPropagation();
              onStartInlineCreate(node.path, "file");
            }}
          >
            <FilePlus size={12} />
          </button>
        </div>

        {(expanded || showInlineCreateHere) && (
          <>
            {showInlineCreateHere && inlineCreate && (
              <InlineNameInput
                initialValue=""
                placeholder={
                  inlineCreate.kind === "folder"
                    ? "输入文件夹名称..."
                    : "输入文件名（自动补 .md）..."
                }
                depth={depth + 1}
                isDir={inlineCreate.kind === "folder"}
                onCommit={(name) =>
                  onCommitInlineCreate(
                    inlineCreate.dirPath,
                    inlineCreate.kind,
                    name
                  )
                }
                onCancel={onCancelInlineCreate}
              />
            )}
            {node.children?.map((child) => (
              <TreeItem
                key={child.path}
                node={child}
                depth={depth + 1}
                activeFilePath={activeFilePath}
                selectedPath={selectedPath}
                cutPath={cutPath}
                renamingPath={renamingPath}
                inlineCreate={inlineCreate}
                internalDropDir={internalDropDir}
                externalDropTargetDir={externalDropTargetDir}
                expandedDirs={expandedDirs}
                onToggleExpand={onToggleExpand}
                onSelect={onSelect}
                onOpenFile={onOpenFile}
                onPreviewImage={onPreviewImage}
                onContextMenu={onContextMenu}
                onStartInlineCreate={onStartInlineCreate}
                onCommitInlineCreate={onCommitInlineCreate}
                onCancelInlineCreate={onCancelInlineCreate}
                onCommitRename={onCommitRename}
                onCancelRename={onCancelRename}
                onInternalDragStart={onInternalDragStart}
                onInternalDragOverDir={onInternalDragOverDir}
                onInternalDropDir={onInternalDropDir}
                onInternalDragEnd={onInternalDragEnd}
              />
            ))}
          </>
        )}
      </div>
    );
  }

  const parentDir = getParentDir(node.path);
  const isImg = isImageFileName(node.name);

  return (
    <div
      className={`tree-row tree-file ${isActive ? "active" : ""} ${isSelected ? "selected" : ""} ${isCut ? "is-cut" : ""}`}
      style={{ paddingLeft: `${depth * 14 + 24}px` }}
      data-drop-dir={parentDir}
      draggable
      onClick={() => {
        onSelect(node);
        if (isImg) {
          onPreviewImage(node.path);
        } else {
          onOpenFile(node.path);
        }
      }}
      onContextMenu={(e) => onContextMenu(e, node)}
      onDragStart={(e) => onInternalDragStart(e, node)}
      onDragOver={(e) => onInternalDragOverDir(e, parentDir)}
      onDrop={(e) => onInternalDropDir(e, parentDir)}
      onDragEnd={onInternalDragEnd}
      title={isImg ? `${node.path}（点击预览图片，右键可插入文档）` : node.path}
    >
      {isImg ? (
        <ImageIcon size={14} className="tree-icon image" />
      ) : (
        <FileText size={14} className="tree-icon file" />
      )}
      <span className="tree-label">{node.name}</span>
    </div>
  );
};

export const Sidebar: React.FC<SidebarProps> = ({
  visible,
  width,
  activeTab,
  workspacePath,
  fileTree,
  activeFilePath,
  outline,
  searchFocusNonce,
  externalDropTargetDir,
  onTabChange,
  onOpenFolder,
  onRefreshTree,
  onCreateFile,
  onCreateFolder,
  onRenameEntry,
  onDeleteEntry,
  onCopyEntry,
  onMoveEntry,
  onRevealInExplorer,
  onCopyTextToClipboard,
  onOpenFile,
  onPreviewImage,
  onInsertImageFromTree,
  onJumpToOutline,
  onJumpToSearchMatch,
}) => {
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResult, setSearchResult] =
    useState<WorkspaceSearchResult | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // VS Code Explorer state
  const [selectedNode, setSelectedNode] = useState<FileTreeNode | null>(null);
  const [clipboard, setClipboard] = useState<ExplorerClipboard | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [inlineCreate, setInlineCreate] = useState<InlineCreateState | null>(
    null
  );
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [draggedPath, setDraggedPath] = useState<string | null>(null);
  const [internalDropDir, setInternalDropDir] = useState<string | null>(null);

  const contextMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeTab === "search" && searchFocusNonce > 0) {
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      });
    }
  }, [activeTab, searchFocusNonce]);

  // Close context menu on outside click / Escape / scroll
  useEffect(() => {
    if (!contextMenu) return;
    const onDown = (e: MouseEvent) => {
      if (
        contextMenuRef.current &&
        !contextMenuRef.current.contains(e.target as Node)
      ) {
        setContextMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    const onScroll = () => setContextMenu(null);
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [contextMenu]);

  // Debounced Rust-powered parallel workspace search
  useEffect(() => {
    if (activeTab !== "search") return;
    if (!workspacePath || !query.trim()) {
      setSearchResult(null);
      setSearchError(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const res = await searchWorkspace({
          rootPath: workspacePath,
          query,
          caseSensitive,
          useRegex,
          wholeWord,
          maxResults: 1200,
        });
        if (!cancelled) {
          setSearchResult(res);
        }
      } catch (err) {
        if (!cancelled) {
          setSearchError(String(err));
          setSearchResult(null);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeTab, workspacePath, query, caseSensitive, wholeWord, useRegex]);

  const handleToggleExpand = useCallback((dirPath: string) => {
    setExpandedDirs((prev) => ({
      ...prev,
      [dirPath]: !(prev[dirPath] ?? false),
    }));
  }, []);

  const handleStartInlineCreate = useCallback(
    (dirPath: string, kind: "file" | "folder") => {
      setExpandedDirs((prev) => ({ ...prev, [dirPath]: true }));
      setRenamingPath(null);
      setInlineCreate({ dirPath, kind });
    },
    []
  );

  const handleCommitInlineCreate = useCallback(
    async (dirPath: string, kind: "file" | "folder", name: string) => {
      setInlineCreate(null);
      if (kind === "folder") {
        await onCreateFolder(dirPath, name);
      } else {
        await onCreateFile(dirPath, name);
      }
    },
    [onCreateFile, onCreateFolder]
  );

  const handleCommitRename = useCallback(
    async (oldPath: string, newName: string) => {
      setRenamingPath(null);
      await onRenameEntry(oldPath, newName);
    },
    [onRenameEntry]
  );

  const handlePasteInto = useCallback(
    async (targetDir: string) => {
      if (!clipboard) return;
      if (clipboard.mode === "copy") {
        await onCopyEntry(clipboard.path, targetDir);
      } else {
        await onMoveEntry(clipboard.path, targetDir);
        setClipboard(null);
      }
    },
    [clipboard, onCopyEntry, onMoveEntry]
  );

  const openContextMenu = useCallback(
    (e: React.MouseEvent, node: FileTreeNode | null) => {
      if (!workspacePath) return;
      e.preventDefault();
      e.stopPropagation();
      if (node) setSelectedNode(node);

      const menuW = 216;
      const menuH = node ? 310 : 180;
      const x = Math.min(e.clientX, Math.max(8, window.innerWidth - menuW - 8));
      const y = Math.min(
        e.clientY,
        Math.max(8, window.innerHeight - menuH - 8)
      );
      setContextMenu({ x, y, node });
    },
    [workspacePath]
  );

  // VS Code Explorer keyboard shortcuts when the file tree has focus
  const handleFileTreeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!workspacePath || renamingPath || inlineCreate) return;
    const mod = e.ctrlKey || e.metaKey;

    if (e.key === "F2" && selectedNode) {
      e.preventDefault();
      setRenamingPath(selectedNode.path);
    } else if (e.key === "Delete" && selectedNode) {
      e.preventDefault();
      void onDeleteEntry(
        selectedNode.path,
        selectedNode.isDir,
        selectedNode.name
      );
    } else if (mod && e.key.toLowerCase() === "c" && selectedNode) {
      e.preventDefault();
      setClipboard({
        path: selectedNode.path,
        name: selectedNode.name,
        isDir: selectedNode.isDir,
        mode: "copy",
      });
    } else if (mod && e.key.toLowerCase() === "x" && selectedNode) {
      e.preventDefault();
      setClipboard({
        path: selectedNode.path,
        name: selectedNode.name,
        isDir: selectedNode.isDir,
        mode: "cut",
      });
    } else if (mod && e.key.toLowerCase() === "v" && clipboard) {
      e.preventDefault();
      const targetDir = selectedNode
        ? selectedNode.isDir
          ? selectedNode.path
          : getParentDir(selectedNode.path)
        : workspacePath;
      void handlePasteInto(targetDir);
    }
  };

  // Internal Drag-and-Drop (move files/folders inside the workspace)
  const handleInternalDragStart = (e: React.DragEvent, node: FileTreeNode) => {
    e.stopPropagation();
    setDraggedPath(node.path);
    e.dataTransfer.effectAllowed = "move";
    try {
      e.dataTransfer.setData("text/x-markdown-tree-path", node.path);
    } catch {
      // ignore
    }
  };

  const handleInternalDragOverDir = (e: React.DragEvent, dirPath: string) => {
    if (!draggedPath) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    if (!isSamePath(internalDropDir, dirPath)) {
      setInternalDropDir(dirPath);
    }
  };

  const handleInternalDropDir = async (e: React.DragEvent, dirPath: string) => {
    if (!draggedPath) return;
    e.preventDefault();
    e.stopPropagation();
    const src = draggedPath;
    setDraggedPath(null);
    setInternalDropDir(null);
    if (!isSamePath(src, dirPath) && !isSamePath(getParentDir(src), dirPath)) {
      await onMoveEntry(src, dirPath);
    }
  };

  const handleInternalDragEnd = () => {
    setDraggedPath(null);
    setInternalDropDir(null);
  };

  if (!visible) return null;

  const folderTitle = workspacePath
    ? workspacePath.split(/[\\/]/).filter(Boolean).pop() || workspacePath
    : "未打开文件夹";

  const isRootDropTarget =
    workspacePath !== null &&
    (isSamePath(internalDropDir, workspacePath) ||
      isSamePath(externalDropTargetDir, workspacePath));

  const externalTargetLabel = externalDropTargetDir
    ? externalDropTargetDir.split(/[\\/]/).filter(Boolean).pop() ||
      externalDropTargetDir
    : null;

  const ctxNode = contextMenu?.node ?? null;
  const ctxTargetDir = ctxNode
    ? ctxNode.isDir
      ? ctxNode.path
      : getParentDir(ctxNode.path)
    : workspacePath || "";

  return (
    <aside className="sidebar" style={{ width }} data-sidebar-root="true">
      <div className="sidebar-tabs">
        <button
          type="button"
          className={`sidebar-tab-btn ${activeTab === "files" ? "active" : ""}`}
          onClick={() => onTabChange("files")}
          title="文件夹目录树"
        >
          <Folder size={14} />
          <span>文件</span>
        </button>
        <button
          type="button"
          className={`sidebar-tab-btn ${activeTab === "outline" ? "active" : ""}`}
          onClick={() => onTabChange("outline")}
          title="文档大纲"
        >
          <ListTree size={14} />
          <span>大纲</span>
        </button>
        <button
          type="button"
          className={`sidebar-tab-btn ${activeTab === "search" ? "active" : ""}`}
          onClick={() => onTabChange("search")}
          title="工作区极速全文搜索 (Ctrl+Shift+F)"
        >
          <Search size={14} />
          <span>搜索</span>
        </button>
      </div>

      {activeTab === "files" && (
        <div
          className={`sidebar-panel ${externalDropTargetDir ? "has-external-drop" : ""}`}
          data-sidebar-files="true"
          data-drop-dir={workspacePath || ""}
        >
          <div className="sidebar-panel-header">
            <span className="panel-title" title={workspacePath || ""}>
              {folderTitle}
            </span>
            <div className="panel-actions">
              {workspacePath && (
                <>
                  <button
                    type="button"
                    className="icon-btn small"
                    onClick={() => {
                      const target =
                        selectedNode && selectedNode.isDir
                          ? selectedNode.path
                          : workspacePath;
                      handleStartInlineCreate(target, "file");
                    }}
                    title="新建 Markdown 文件"
                  >
                    <FilePlus size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn small"
                    onClick={() => {
                      const target =
                        selectedNode && selectedNode.isDir
                          ? selectedNode.path
                          : workspacePath;
                      handleStartInlineCreate(target, "folder");
                    }}
                    title="新建文件夹"
                  >
                    <FolderPlus size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn small"
                    onClick={onRefreshTree}
                    title="刷新目录"
                  >
                    <RefreshCw size={14} />
                  </button>
                </>
              )}
              <button
                type="button"
                className="icon-btn small"
                onClick={onOpenFolder}
                title="打开文件夹"
              >
                <FolderOpen size={14} />
              </button>
            </div>
          </div>

          {externalDropTargetDir && (
            <div className="sidebar-drop-banner">
              松手将外部文件/文件夹复制到「{externalTargetLabel}」
            </div>
          )}

          <div
            className={`sidebar-scroll ${isRootDropTarget ? "is-root-drop-target" : ""}`}
            tabIndex={0}
            data-sidebar-files="true"
            data-drop-dir={workspacePath || ""}
            onKeyDown={handleFileTreeKeyDown}
            onContextMenu={(e) => openContextMenu(e, null)}
            onDragOver={(e) => {
              if (workspacePath && draggedPath) {
                handleInternalDragOverDir(e, workspacePath);
              }
            }}
            onDrop={(e) => {
              if (workspacePath && draggedPath) {
                void handleInternalDropDir(e, workspacePath);
              }
            }}
            onDragLeave={(e) => {
              if (e.currentTarget === e.target) {
                setInternalDropDir(null);
              }
            }}
          >
            {!workspacePath ? (
              <div className="sidebar-empty">
                <p>尚未打开本地文件夹</p>
                <span className="hint-text">支持直接拖入本地文件夹打开</span>
                <button
                  type="button"
                  className="primary-btn small"
                  onClick={onOpenFolder}
                >
                  打开文件夹
                </button>
              </div>
            ) : (
              <>
                {inlineCreate &&
                  isSamePath(inlineCreate.dirPath, workspacePath) && (
                    <InlineNameInput
                      initialValue=""
                      placeholder={
                        inlineCreate.kind === "folder"
                          ? "输入文件夹名称..."
                          : "输入文件名（自动补 .md）..."
                      }
                      depth={0}
                      isDir={inlineCreate.kind === "folder"}
                      onCommit={(name) =>
                        handleCommitInlineCreate(
                          inlineCreate.dirPath,
                          inlineCreate.kind,
                          name
                        )
                      }
                      onCancel={() => setInlineCreate(null)}
                    />
                  )}
                {fileTree.length === 0 && !inlineCreate ? (
                  <div className="sidebar-empty">
                    <p>该目录下没有 Markdown 文件</p>
                    <span className="hint-text">
                      右键可新建，或直接从外部拖入文件/文件夹
                    </span>
                    <button
                      type="button"
                      className="text-btn small"
                      onClick={() =>
                        handleStartInlineCreate(workspacePath, "file")
                      }
                    >
                      + 新建文档
                    </button>
                  </div>
                ) : (
                  fileTree.map((node) => (
                    <TreeItem
                      key={node.path}
                      node={node}
                      depth={0}
                      activeFilePath={activeFilePath}
                      selectedPath={selectedNode?.path ?? null}
                      cutPath={
                        clipboard?.mode === "cut" ? clipboard.path : null
                      }
                      renamingPath={renamingPath}
                      inlineCreate={inlineCreate}
                      internalDropDir={internalDropDir}
                      externalDropTargetDir={externalDropTargetDir}
                      expandedDirs={expandedDirs}
                      onToggleExpand={handleToggleExpand}
                      onSelect={setSelectedNode}
                      onOpenFile={onOpenFile}
                      onPreviewImage={onPreviewImage}
                      onContextMenu={openContextMenu}
                      onStartInlineCreate={handleStartInlineCreate}
                      onCommitInlineCreate={handleCommitInlineCreate}
                      onCancelInlineCreate={() => setInlineCreate(null)}
                      onCommitRename={handleCommitRename}
                      onCancelRename={() => setRenamingPath(null)}
                      onInternalDragStart={handleInternalDragStart}
                      onInternalDragOverDir={handleInternalDragOverDir}
                      onInternalDropDir={handleInternalDropDir}
                      onInternalDragEnd={handleInternalDragEnd}
                    />
                  ))
                )}
              </>
            )}
          </div>
        </div>
      )}

      {activeTab === "outline" && (
        <div className="sidebar-panel">
          <div className="sidebar-panel-header">
            <span className="panel-title">文档大纲 ({outline.length})</span>
          </div>
          <div className="sidebar-scroll">
            {outline.length === 0 ? (
              <div className="sidebar-empty">
                <p>当前文档暂无标题</p>
                <span className="hint-text">使用 # 一级标题 生成大纲</span>
              </div>
            ) : (
              outline.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="outline-item"
                  style={{ paddingLeft: `${(item.level - 1) * 14 + 12}px` }}
                  onClick={() => onJumpToOutline(item)}
                  title={item.text}
                >
                  <span className="outline-level">H{item.level}</span>
                  <span className="outline-text">{item.text}</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {activeTab === "search" && (
        <div className="sidebar-panel">
          <div className="workspace-search-box">
            <div className="workspace-search-input-wrap">
              <Search size={14} className="search-prefix-icon" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  workspacePath
                    ? "跨文件极速搜索 (Rust 多核引擎)..."
                    : "请先打开一个文件夹..."
                }
                disabled={!workspacePath}
              />
            </div>
            <div className="workspace-search-flags">
              <button
                type="button"
                className={`icon-btn small ${caseSensitive ? "active" : ""}`}
                onClick={() => setCaseSensitive((v) => !v)}
                title="区分大小写"
              >
                <CaseSensitive size={14} />
              </button>
              <button
                type="button"
                className={`icon-btn small ${wholeWord ? "active" : ""}`}
                onClick={() => setWholeWord((v) => !v)}
                title="全词匹配"
              >
                <WholeWord size={14} />
              </button>
              <button
                type="button"
                className={`icon-btn small ${useRegex ? "active" : ""}`}
                onClick={() => setUseRegex((v) => !v)}
                title="正则表达式"
              >
                <Regex size={14} />
              </button>
              {searchResult && (
                <span
                  className="search-perf-badge"
                  title="Rust 多线程并行扫描耗时"
                >
                  <Zap size={11} />
                  {searchResult.elapsedMs}ms
                </span>
              )}
            </div>
          </div>

          {!workspacePath ? (
            <div className="sidebar-empty">
              <p>打开文件夹即可启用全局极速搜索</p>
              <button
                type="button"
                className="primary-btn small"
                onClick={onOpenFolder}
              >
                打开文件夹
              </button>
            </div>
          ) : (
            <>
              {searchError && (
                <div className="search-error-banner">{searchError}</div>
              )}
              {searchResult && (
                <div className="search-stats-strip">
                  共 {searchResult.totalMatches} 处匹配
                  {searchResult.truncated ? "+" : ""} ·{" "}
                  {searchResult.filesMatched}/{searchResult.filesSearched} 个文件
                </div>
              )}
              <div className="sidebar-scroll">
                {searching ? (
                  <div className="sidebar-empty">
                    <p>正在极速检索...</p>
                  </div>
                ) : searchResult && searchResult.groups.length === 0 ? (
                  <div className="sidebar-empty">
                    <p>未找到匹配内容</p>
                  </div>
                ) : (
                  searchResult?.groups.map((group) => (
                    <div key={group.filePath} className="search-file-group">
                      <div
                        className="search-file-header"
                        title={group.relativePath}
                        onClick={() => onOpenFile(group.filePath)}
                      >
                        <FileText size={13} />
                        <span className="search-file-name">
                          {group.relativePath}
                        </span>
                        <span className="search-file-count">
                          {group.matches.length}
                        </span>
                      </div>
                      <div className="search-matches-list">
                        {group.matches.map((m, i) => {
                          const chars = Array.from(m.lineText);
                          const before = chars
                            .slice(0, m.matchStartInSnippet)
                            .join("");
                          const hit = chars
                            .slice(m.matchStartInSnippet, m.matchEndInSnippet)
                            .join("");
                          const after = chars
                            .slice(m.matchEndInSnippet)
                            .join("");
                          return (
                            <button
                              key={`${group.filePath}:${m.lineNumber}:${m.column}:${i}`}
                              type="button"
                              className="search-hit-row"
                              onClick={() =>
                                onJumpToSearchMatch(
                                  group.filePath,
                                  m.lineNumber,
                                  query
                                )
                              }
                            >
                              <span className="hit-line-no">
                                L{m.lineNumber}
                              </span>
                              <span className="hit-snippet">
                                {before}
                                <mark>{hit}</mark>
                                {after}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* VS Code-style Right-Click Context Menu */}
      {contextMenu &&
        workspacePath &&
        createPortal(
          <div
            ref={contextMenuRef}
            className="tree-context-menu"
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onContextMenu={(e) => e.preventDefault()}
          >
            {(!ctxNode || ctxNode.isDir) && (
              <>
                <button
                  type="button"
                  className="tree-ctx-item"
                  onClick={() => {
                    setContextMenu(null);
                    handleStartInlineCreate(ctxTargetDir, "file");
                  }}
                >
                  <FilePlus size={14} />
                  <span>新建文件</span>
                </button>
                <button
                  type="button"
                  className="tree-ctx-item"
                  onClick={() => {
                    setContextMenu(null);
                    handleStartInlineCreate(ctxTargetDir, "folder");
                  }}
                >
                  <FolderPlus size={14} />
                  <span>新建文件夹</span>
                </button>
                <div className="tree-ctx-sep" />
              </>
            )}

            {ctxNode && !ctxNode.isDir && isImageFileName(ctxNode.name) && (
              <>
                <button
                  type="button"
                  className="tree-ctx-item"
                  onClick={() => {
                    const p = ctxNode.path;
                    setContextMenu(null);
                    onPreviewImage(p);
                  }}
                >
                  <Eye size={14} />
                  <span>预览图片</span>
                </button>
                <button
                  type="button"
                  className="tree-ctx-item"
                  onClick={() => {
                    const p = ctxNode.path;
                    setContextMenu(null);
                    onInsertImageFromTree(p);
                  }}
                >
                  <ImagePlus size={14} />
                  <span>插入到当前文档</span>
                </button>
                <div className="tree-ctx-sep" />
              </>
            )}

            {ctxNode && (
              <>
                <button
                  type="button"
                  className="tree-ctx-item"
                  onClick={() => {
                    setClipboard({
                      path: ctxNode.path,
                      name: ctxNode.name,
                      isDir: ctxNode.isDir,
                      mode: "cut",
                    });
                    setContextMenu(null);
                  }}
                >
                  <Scissors size={14} />
                  <span>剪切</span>
                  <span className="tree-ctx-kbd">Ctrl+X</span>
                </button>
                <button
                  type="button"
                  className="tree-ctx-item"
                  onClick={() => {
                    setClipboard({
                      path: ctxNode.path,
                      name: ctxNode.name,
                      isDir: ctxNode.isDir,
                      mode: "copy",
                    });
                    setContextMenu(null);
                  }}
                >
                  <Copy size={14} />
                  <span>复制</span>
                  <span className="tree-ctx-kbd">Ctrl+C</span>
                </button>
              </>
            )}

            <button
              type="button"
              className="tree-ctx-item"
              disabled={!clipboard}
              onClick={() => {
                setContextMenu(null);
                void handlePasteInto(ctxTargetDir);
              }}
            >
              <ClipboardPaste size={14} />
              <span>
                粘贴{clipboard ? ` (${clipboard.name})` : ""}
              </span>
              <span className="tree-ctx-kbd">Ctrl+V</span>
            </button>

            {ctxNode && !ctxNode.isDir && isImageFileName(ctxNode.name) && (
              <>
                <button
                  type="button"
                  className="tree-ctx-item"
                  onClick={() => {
                    const p = ctxNode.path;
                    setContextMenu(null);
                    onPreviewImage(p);
                  }}
                >
                  <Eye size={14} />
                  <span>预览图片</span>
                </button>
                <button
                  type="button"
                  className="tree-ctx-item"
                  onClick={() => {
                    const p = ctxNode.path;
                    setContextMenu(null);
                    onInsertImageFromTree(p);
                  }}
                >
                  <ImagePlus size={14} />
                  <span>插入到当前文档</span>
                </button>
                <div className="tree-ctx-sep" />
              </>
            )}

            {ctxNode && (
              <>
                <div className="tree-ctx-sep" />
                <button
                  type="button"
                  className="tree-ctx-item"
                  onClick={() => {
                    setContextMenu(null);
                    setRenamingPath(ctxNode.path);
                  }}
                >
                  <Edit3 size={14} />
                  <span>重命名</span>
                  <span className="tree-ctx-kbd">F2</span>
                </button>
                <button
                  type="button"
                  className="tree-ctx-item danger"
                  onClick={() => {
                    setContextMenu(null);
                    void onDeleteEntry(ctxNode.path, ctxNode.isDir, ctxNode.name);
                  }}
                >
                  <Trash2 size={14} />
                  <span>删除</span>
                  <span className="tree-ctx-kbd">Del</span>
                </button>
              </>
            )}

            <div className="tree-ctx-sep" />
            <button
              type="button"
              className="tree-ctx-item"
              onClick={() => {
                const target = ctxNode ? ctxNode.path : workspacePath;
                setContextMenu(null);
                onCopyTextToClipboard(target, "完整路径");
              }}
            >
              <Link2 size={14} />
              <span>复制路径</span>
            </button>
            {ctxNode && !ctxNode.isDir && isImageFileName(ctxNode.name) && (
              <>
                <button
                  type="button"
                  className="tree-ctx-item"
                  onClick={() => {
                    const p = ctxNode.path;
                    setContextMenu(null);
                    onPreviewImage(p);
                  }}
                >
                  <Eye size={14} />
                  <span>预览图片</span>
                </button>
                <button
                  type="button"
                  className="tree-ctx-item"
                  onClick={() => {
                    const p = ctxNode.path;
                    setContextMenu(null);
                    onInsertImageFromTree(p);
                  }}
                >
                  <ImagePlus size={14} />
                  <span>插入到当前文档</span>
                </button>
                <div className="tree-ctx-sep" />
              </>
            )}

            {ctxNode && (
              <button
                type="button"
                className="tree-ctx-item"
                onClick={() => {
                  const rel = getRelativePath(workspacePath, ctxNode.path);
                  setContextMenu(null);
                  onCopyTextToClipboard(rel, "相对路径");
                }}
              >
                <Copy size={14} />
                <span>复制相对路径</span>
              </button>
            )}
            <button
              type="button"
              className="tree-ctx-item"
              onClick={() => {
                const target = ctxNode ? ctxNode.path : workspacePath;
                setContextMenu(null);
                void onRevealInExplorer(target);
              }}
            >
              <ExternalLink size={14} />
              <span>在资源管理器中显示</span>
            </button>
            {!ctxNode && (
              <button
                type="button"
                className="tree-ctx-item"
                onClick={() => {
                  setContextMenu(null);
                  onRefreshTree();
                }}
              >
                <RefreshCw size={14} />
                <span>刷新目录</span>
              </button>
            )}
          </div>,
          document.body
        )}
    </aside>
  );
};
