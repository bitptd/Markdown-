import React, { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  ListTree,
  RefreshCw,
  Search,
  CaseSensitive,
  WholeWord,
  Regex,
  Zap,
} from "lucide-react";
import type {
  FileTreeNode,
  OutlineItem,
  SidebarTab,
  WorkspaceSearchResult,
} from "../types/editor";
import { searchWorkspace } from "../lib/tauriApi";

interface SidebarProps {
  visible: boolean;
  width: number;
  activeTab: SidebarTab;
  workspacePath: string | null;
  fileTree: FileTreeNode[];
  activeFilePath: string | null;
  outline: OutlineItem[];
  searchFocusNonce: number;
  onTabChange: (tab: SidebarTab) => void;
  onOpenFolder: () => void;
  onRefreshTree: () => void;
  onCreateFile: (dirPath: string) => void;
  onOpenFile: (filePath: string) => void;
  onJumpToOutline: (item: OutlineItem) => void;
  onJumpToSearchMatch: (filePath: string, line: number, query: string) => void;
}

const TreeItem: React.FC<{
  node: FileTreeNode;
  depth: number;
  activeFilePath: string | null;
  onOpenFile: (path: string) => void;
  onCreateFile: (dirPath: string) => void;
}> = ({ node, depth, activeFilePath, onOpenFile, onCreateFile }) => {
  const [expanded, setExpanded] = useState(depth < 1);
  const isActive =
    !node.isDir &&
    activeFilePath !== null &&
    activeFilePath.toLowerCase() === node.path.toLowerCase();

  if (node.isDir) {
    return (
      <div>
        <div
          className="tree-row tree-dir"
          style={{ paddingLeft: `${depth * 14 + 8}px` }}
          onClick={() => setExpanded((v) => !v)}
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
              onCreateFile(node.path);
            }}
          >
            <FilePlus size={12} />
          </button>
        </div>
        {expanded &&
          node.children?.map((child) => (
            <TreeItem
              key={child.path}
              node={child}
              depth={depth + 1}
              activeFilePath={activeFilePath}
              onOpenFile={onOpenFile}
              onCreateFile={onCreateFile}
            />
          ))}
      </div>
    );
  }

  return (
    <div
      className={`tree-row tree-file ${isActive ? "active" : ""}`}
      style={{ paddingLeft: `${depth * 14 + 24}px` }}
      onClick={() => onOpenFile(node.path)}
      title={node.path}
    >
      <FileText size={14} className="tree-icon file" />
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
  onTabChange,
  onOpenFolder,
  onRefreshTree,
  onCreateFile,
  onOpenFile,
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

  useEffect(() => {
    if (activeTab === "search" && searchFocusNonce > 0) {
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      });
    }
  }, [activeTab, searchFocusNonce]);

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

  if (!visible) return null;

  const folderTitle = workspacePath
    ? workspacePath.split(/[\\/]/).filter(Boolean).pop() || workspacePath
    : "未打开文件夹";

  return (
    <aside className="sidebar" style={{ width }}>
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
        <div className="sidebar-panel">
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
                    onClick={() => onCreateFile(workspacePath)}
                    title="新建 Markdown 文件"
                  >
                    <FilePlus size={14} />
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

          <div className="sidebar-scroll">
            {!workspacePath ? (
              <div className="sidebar-empty">
                <p>尚未打开本地文件夹</p>
                <button
                  type="button"
                  className="primary-btn small"
                  onClick={onOpenFolder}
                >
                  打开文件夹
                </button>
              </div>
            ) : fileTree.length === 0 ? (
              <div className="sidebar-empty">
                <p>该目录下没有 Markdown 文件</p>
                <button
                  type="button"
                  className="text-btn small"
                  onClick={() => onCreateFile(workspacePath)}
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
                  onOpenFile={onOpenFile}
                  onCreateFile={onCreateFile}
                />
              ))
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
                <span className="search-perf-badge" title="Rust 多线程并行扫描耗时">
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
    </aside>
  );
};
