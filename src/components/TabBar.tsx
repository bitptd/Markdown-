import React from "react";
import { Plus, X, Zap } from "lucide-react";
import type { DocumentTab } from "../types/editor";

interface TabBarProps {
  tabs: DocumentTab[];
  activeTabId: string;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onNewTab: () => void;
}

export const TabBar: React.FC<TabBarProps> = ({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onNewTab,
}) => {
  return (
    <div className="tab-bar" role="tablist">
      <div className="tab-list">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              className={`tab-item ${isActive ? "active" : ""}`}
              onClick={() => onSelectTab(tab.id)}
              title={tab.filePath || tab.title}
            >
              <span className="tab-title">{tab.title}</span>
              {tab.isDirty && <span className="tab-dirty-dot" title="未保存" />}
              {tab.isLargeFile && (
                <span className="tab-large-badge" title="大文件极速模式">
                  <Zap size={10} />
                </span>
              )}
              <button
                type="button"
                className="tab-close-btn"
                title="关闭标签页 (Ctrl+W)"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(tab.id);
                }}
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="tab-new-btn"
        onClick={onNewTab}
        title="新建文档 (Ctrl+N)"
      >
        <Plus size={15} />
      </button>
    </div>
  );
};
