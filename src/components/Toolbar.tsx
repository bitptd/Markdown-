import React, { useState, useRef, useEffect } from "react";
import {
  PanelLeft,
  FolderOpen,
  FileUp,
  Save,
  Bold,
  Italic,
  Strikethrough,
  Highlighter,
  Code,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  CheckSquare,
  Quote,
  FileCode2,
  Table,
  Sigma,
  GitBranch,
  ImagePlus,
  Search,
  FolderSearch,
  Code2,
  Eye,
  Focus,
  AlignCenter,
  Download,
  Palette,
  Printer,
  FileCode,
  LayoutTemplate,
  ListTodo,
  CalendarClock,
  Flag,
} from "lucide-react";
import type { EditorMode, ThemeId } from "../types/editor";

interface ToolbarProps {
  sidebarVisible: boolean;
  mode: EditorMode;
  theme: ThemeId;
  focusMode: boolean;
  typewriterMode: boolean;
  isDirty: boolean;
  onToggleSidebar: () => void;
  onOpenFile: () => void;
  onOpenFolder: () => void;
  onSave: () => void;
  onToggleMode: () => void;
  onFormatAction: (action: string, payload?: unknown) => void;
  onInsertImage: () => void;
  onTemplateAction: (
    kind: "new-todo-doc" | "insert-todo-table" | "insert-todo-list" | "insert-priority" | "insert-ddl"
  ) => void;
  onOpenFind: () => void;
  onOpenGlobalSearch: () => void;
  onChangeTheme: (theme: ThemeId) => void;
  onToggleFocusMode: () => void;
  onToggleTypewriterMode: () => void;
  onExportHtml: () => void;
  onExportPdf: () => void;
}

const THEMES: { id: ThemeId; label: string; swatch: string }[] = [
  { id: "github", label: "GitHub 浅色", swatch: "#ffffff" },
  { id: "newsprint", label: "Newsprint 纸张", swatch: "#f9f8f4" },
  { id: "sepia", label: "Sepia 护眼暖色", swatch: "#f5efe0" },
  { id: "night", label: "Night 深色", swatch: "#161920" },
];

export const Toolbar: React.FC<ToolbarProps> = ({
  sidebarVisible,
  mode,
  theme,
  focusMode,
  typewriterMode,
  isDirty,
  onToggleSidebar,
  onOpenFile,
  onOpenFolder,
  onSave,
  onToggleMode,
  onFormatAction,
  onInsertImage,
  onTemplateAction,
  onOpenFind,
  onOpenGlobalSearch,
  onChangeTheme,
  onToggleFocusMode,
  onToggleTypewriterMode,
  onExportHtml,
  onExportPdf,
}) => {
  const [openMenu, setOpenMenu] = useState<"theme" | "export" | "template" | null>(
    null
  );
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, []);

  return (
    <header className="toolbar" ref={menuRef}>
      <div className="toolbar-group">
        <button
          type="button"
          className={`icon-btn ${sidebarVisible ? "active" : ""}`}
          onClick={onToggleSidebar}
          title="显示/隐藏侧边栏 (Ctrl+Shift+B)"
        >
          <PanelLeft size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={onOpenFile}
          title="打开文件 (Ctrl+O)"
        >
          <FileUp size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={onOpenFolder}
          title="打开文件夹"
        >
          <FolderOpen size={16} />
        </button>
        <button
          type="button"
          className={`icon-btn ${isDirty ? "highlight-dirty" : ""}`}
          onClick={onSave}
          title="保存 (Ctrl+S)"
        >
          <Save size={16} />
        </button>
      </div>

      <div className="toolbar-divider" />

      <div className="toolbar-group format-group">
        <button
          type="button"
          className="icon-btn"
          onClick={() => onFormatAction("heading", 1)}
          title="一级标题"
        >
          <Heading1 size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onFormatAction("heading", 2)}
          title="二级标题"
        >
          <Heading2 size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onFormatAction("heading", 3)}
          title="三级标题"
        >
          <Heading3 size={16} />
        </button>

        <div className="toolbar-divider mini" />

        <button
          type="button"
          className="icon-btn"
          onClick={() => onFormatAction("bold")}
          title="加粗 (Ctrl+B)"
        >
          <Bold size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onFormatAction("italic")}
          title="斜体 (Ctrl+I)"
        >
          <Italic size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onFormatAction("strike")}
          title="删除线"
        >
          <Strikethrough size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onFormatAction("highlight")}
          title="高亮 ==文本=="
        >
          <Highlighter size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onFormatAction("code")}
          title="行内代码"
        >
          <Code size={15} />
        </button>

        <div className="toolbar-divider mini" />

        <button
          type="button"
          className="icon-btn"
          onClick={() => onFormatAction("bulletList")}
          title="无序列表"
        >
          <List size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onFormatAction("orderedList")}
          title="有序列表"
        >
          <ListOrdered size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onFormatAction("taskList")}
          title="任务列表"
        >
          <CheckSquare size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onFormatAction("blockquote")}
          title="引用块"
        >
          <Quote size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onFormatAction("codeBlock")}
          title="代码块"
        >
          <FileCode2 size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onFormatAction("table")}
          title="插入表格"
        >
          <Table size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onFormatAction("mathBlock")}
          title="插入 KaTeX 数学公式"
        >
          <Sigma size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onFormatAction("mermaid")}
          title="插入 Mermaid 流程图"
        >
          <GitBranch size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={onInsertImage}
          title="插入本地图片"
        >
          <ImagePlus size={15} />
        </button>
      </div>

      <div className="toolbar-spacer" />

      <div className="toolbar-group">
        <div className="dropdown-anchor">
          <button
            type="button"
            className={`icon-btn ${openMenu === "template" ? "active" : ""}`}
            onClick={() =>
              setOpenMenu((m) => (m === "template" ? null : "template"))
            }
            title="模板与待办组件（含 DDL 与优先级）"
          >
            <LayoutTemplate size={15} />
          </button>
          {openMenu === "template" && (
            <div className="dropdown-menu wide">
              <div className="dropdown-header">待办事项模板（DDL + 优先级）</div>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setOpenMenu(null);
                  onTemplateAction("new-todo-doc");
                }}
              >
                <ListTodo size={14} />
                <span>新建「待办事项」文档</span>
              </button>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setOpenMenu(null);
                  onTemplateAction("insert-todo-table");
                }}
              >
                <Table size={14} />
                <span>插入「待办排期表格」</span>
              </button>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setOpenMenu(null);
                  onTemplateAction("insert-todo-list");
                }}
              >
                <CheckSquare size={14} />
                <span>插入「待办任务清单」</span>
              </button>
              <div className="dropdown-sep" />
              <div className="dropdown-header">快捷插入徽章</div>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setOpenMenu(null);
                  onTemplateAction("insert-priority");
                }}
              >
                <Flag size={14} />
                <span>插入优先级徽章 [P1]</span>
              </button>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setOpenMenu(null);
                  onTemplateAction("insert-ddl");
                }}
              >
                <CalendarClock size={14} />
                <span>插入截止日期 @ddl(...)</span>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          className="icon-btn"
          onClick={onOpenFind}
          title="当前文档查找替换 (Ctrl+F)"
        >
          <Search size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={onOpenGlobalSearch}
          title="工作区全局搜索 (Ctrl+Shift+F)"
        >
          <FolderSearch size={15} />
        </button>

        <div className="toolbar-divider mini" />

        <button
          type="button"
          className={`icon-btn ${focusMode ? "active" : ""}`}
          onClick={onToggleFocusMode}
          title="专注模式（仅高亮当前段落）"
        >
          <Focus size={15} />
        </button>
        <button
          type="button"
          className={`icon-btn ${typewriterMode ? "active" : ""}`}
          onClick={onToggleTypewriterMode}
          title="打字机模式（光标居中滚动）"
        >
          <AlignCenter size={15} />
        </button>

        <div className="dropdown-anchor">
          <button
            type="button"
            className={`icon-btn ${openMenu === "theme" ? "active" : ""}`}
            onClick={() => setOpenMenu((m) => (m === "theme" ? null : "theme"))}
            title="切换排版主题"
          >
            <Palette size={15} />
          </button>
          {openMenu === "theme" && (
            <div className="dropdown-menu">
              <div className="dropdown-header">排版主题</div>
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`dropdown-item ${theme === t.id ? "active" : ""}`}
                  onClick={() => {
                    onChangeTheme(t.id);
                    setOpenMenu(null);
                  }}
                >
                  <span
                    className="theme-swatch"
                    style={{ background: t.swatch }}
                  />
                  <span>{t.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="dropdown-anchor">
          <button
            type="button"
            className={`icon-btn ${openMenu === "export" ? "active" : ""}`}
            onClick={() =>
              setOpenMenu((m) => (m === "export" ? null : "export"))
            }
            title="导出文档"
          >
            <Download size={15} />
          </button>
          {openMenu === "export" && (
            <div className="dropdown-menu">
              <div className="dropdown-header">导出文档</div>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setOpenMenu(null);
                  onExportHtml();
                }}
              >
                <FileCode size={14} />
                <span>导出独立 HTML</span>
              </button>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setOpenMenu(null);
                  onExportPdf();
                }}
              >
                <Printer size={14} />
                <span>导出 / 打印为 PDF</span>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          className={`mode-switch-pill ${mode === "source" ? "is-source" : ""}`}
          onClick={onToggleMode}
          title="切换所见即所得 / 源码模式 (Ctrl+/)"
        >
          {mode === "wysiwyg" ? (
            <>
              <Code2 size={14} />
              <span>源码</span>
            </>
          ) : (
            <>
              <Eye size={14} />
              <span>实时排版</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
};
