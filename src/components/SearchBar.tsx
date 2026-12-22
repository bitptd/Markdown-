import React, { useEffect, useRef } from "react";
import {
  ChevronDown,
  ChevronUp,
  Replace,
  ReplaceAll,
  X,
  CaseSensitive,
  Regex,
  WholeWord,
} from "lucide-react";
import type { SearchOptions } from "../types/editor";
import type { SearchMatchSummary } from "./WysiwygEditor";

interface SearchBarProps {
  open: boolean;
  showReplace: boolean;
  options: SearchOptions;
  summary: SearchMatchSummary;
  onToggleReplace: () => void;
  onChangeOptions: (next: Partial<SearchOptions>) => void;
  onNext: () => void;
  onPrev: () => void;
  onReplace: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
}

export const SearchBar: React.FC<SearchBarProps> = ({
  open,
  showReplace,
  options,
  summary,
  onToggleReplace,
  onChangeOptions,
  onNext,
  onPrev,
  onReplace,
  onReplaceAll,
  onClose,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [open]);

  if (!open) return null;

  const countText = !options.query
    ? ""
    : summary.total === 0
      ? "无结果"
      : `${summary.activeIndex + 1} / ${summary.total}${summary.total >= 5000 ? "+" : ""}`;

  return (
    <div className="floating-search-bar" role="dialog" aria-label="文档内查找替换">
      <div className="search-row">
        <button
          type="button"
          className={`icon-btn small ${showReplace ? "active" : ""}`}
          onClick={onToggleReplace}
          title="展开/收起替换 (Ctrl+H)"
        >
          <Replace size={14} />
        </button>

        <input
          ref={inputRef}
          type="text"
          className="search-input"
          placeholder="在当前文档中极速查找..."
          value={options.query}
          onChange={(e) => onChangeOptions({ query: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (e.shiftKey) onPrev();
              else onNext();
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }
          }}
        />

        <span
          className={`search-count ${options.query && summary.total === 0 ? "empty" : ""}`}
        >
          {countText}
        </span>

        <div className="search-toggles">
          <button
            type="button"
            className={`icon-btn small ${options.caseSensitive ? "active" : ""}`}
            onClick={() =>
              onChangeOptions({ caseSensitive: !options.caseSensitive })
            }
            title="区分大小写"
          >
            <CaseSensitive size={14} />
          </button>
          <button
            type="button"
            className={`icon-btn small ${options.wholeWord ? "active" : ""}`}
            onClick={() => onChangeOptions({ wholeWord: !options.wholeWord })}
            title="全词匹配"
          >
            <WholeWord size={14} />
          </button>
          <button
            type="button"
            className={`icon-btn small ${options.useRegex ? "active" : ""}`}
            onClick={() => onChangeOptions({ useRegex: !options.useRegex })}
            title="使用正则表达式"
          >
            <Regex size={14} />
          </button>
        </div>

        <button
          type="button"
          className="icon-btn small"
          onClick={onPrev}
          title="上一个 (Shift+Enter)"
        >
          <ChevronUp size={15} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          onClick={onNext}
          title="下一个 (Enter)"
        >
          <ChevronDown size={15} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          onClick={onClose}
          title="关闭 (Esc)"
        >
          <X size={15} />
        </button>
      </div>

      {showReplace && (
        <div className="search-row replace-row">
          <div style={{ width: 24 }} />
          <input
            type="text"
            className="search-input"
            placeholder="替换为..."
            value={options.replaceText}
            onChange={(e) => onChangeOptions({ replaceText: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onReplace();
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
          />
          <button
            type="button"
            className="text-btn small"
            onClick={onReplace}
            disabled={summary.total === 0}
            title="替换当前项"
          >
            替换
          </button>
          <button
            type="button"
            className="text-btn small"
            onClick={onReplaceAll}
            disabled={summary.total === 0}
            title="全部替换"
          >
            <ReplaceAll size={13} /> 全部
          </button>
        </div>
      )}
    </div>
  );
};
