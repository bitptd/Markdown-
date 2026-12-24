import React from "react";
import { Zap } from "lucide-react";
import type { DocStats, EditorMode } from "../types/editor";
import { formatFileSize } from "../lib/outlineAndStats";

interface StatusBarProps {
  mode: EditorMode;
  isLargeFile: boolean;
  filePath: string | null;
  sizeBytes: number;
  stats: DocStats;
  cursorPos: { line: number; col: number } | null;
  autoSave: boolean;
  zoomPercent: number;
  onToggleMode: () => void;
  onToggleAutoSave: () => void;
  onResetZoom: () => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  mode,
  isLargeFile,
  filePath,
  sizeBytes,
  stats,
  cursorPos,
  autoSave,
  zoomPercent,
  onToggleMode,
  onToggleAutoSave,
  onResetZoom,
}) => {
  return (
    <footer className="status-bar">
      <div className="status-left">
        <button
          type="button"
          className="status-pill"
          onClick={onToggleMode}
          title="点击切换编辑模式 (Ctrl+/)"
        >
          {mode === "wysiwyg" ? "所见即所得" : "源码模式"}
        </button>
        {isLargeFile && (
          <span
            className="status-large-tag"
            title="检测到大型 Markdown 文件，已启用虚拟滚动与懒渲染优化"
          >
            <Zap size={11} /> 大文件优化 ({formatFileSize(sizeBytes)})
          </span>
        )}
        {filePath && (
          <span className="status-path" title={filePath}>
            {filePath}
          </span>
        )}
      </div>

      <div className="status-right">
        {mode === "source" && cursorPos && (
          <span className="status-item">
            行 {cursorPos.line}, 列 {cursorPos.col}
          </span>
        )}
        <button
          type="button"
          className={`status-pill ${zoomPercent !== 100 ? "active" : ""}`}
          onClick={onResetZoom}
          title="按住 Ctrl + 滚轮缩放（点击或按 Ctrl+0 重置为 100%）"
        >
          {zoomPercent}%
        </button>
        <button
          type="button"
          className={`status-pill ${autoSave ? "active" : ""}`}
          onClick={onToggleAutoSave}
          title="切换自动保存（仅对已保存过路径的文件生效）"
        >
          自动保存: {autoSave ? "开" : "关"}
        </button>
        <span className="status-item">{stats.words.toLocaleString()} 字</span>
        <span className="status-item">{stats.chars.toLocaleString()} 字符</span>
        <span className="status-item">{stats.lines.toLocaleString()} 行</span>
        <span className="status-item">约 {stats.readingMinutes} 分钟</span>
      </div>
    </footer>
  );
};
