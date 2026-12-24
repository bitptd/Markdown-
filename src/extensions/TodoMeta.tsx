import { Node, InputRule, mergeAttributes } from "@tiptap/core";
import {
  ReactNodeViewRenderer,
  NodeViewWrapper,
  type NodeViewProps,
} from "@tiptap/react";
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarClock, Flag } from "lucide-react";
import {
  extractTaskTitleAtPos,
  findPlannerNodeInDoc,
  syncPlannerTaskFieldByTitle,
} from "../lib/plannerEditorSync";
import {
  addDays,
  getThisWeekDeadlineDate,
  getTodayDateStr,
} from "../lib/workPlanner";

const PRIORITY_ORDER = ["P0", "P1", "P2", "P3"] as const;
type PriorityLevel = (typeof PRIORITY_ORDER)[number];

const PRIORITY_META: Record<PriorityLevel, { label: string; cls: string }> = {
  P0: { label: "P0 紧急", cls: "priority-p0" },
  P1: { label: "P1 高", cls: "priority-p1" },
  P2: { label: "P2 中", cls: "priority-p2" },
  P3: { label: "P3 低", cls: "priority-p3" },
};

const PriorityBadgeView: React.FC<NodeViewProps> = ({
  node,
  updateAttributes,
  selected,
  editor,
  getPos,
}) => {
  const raw = String(node.attrs.level || "P1").toUpperCase();
  const level: PriorityLevel = (
    PRIORITY_ORDER.includes(raw as PriorityLevel) ? raw : "P1"
  ) as PriorityLevel;
  const meta = PRIORITY_META[level];

  const cyclePriority = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const idx = PRIORITY_ORDER.indexOf(level);
    const next = PRIORITY_ORDER[(idx + 1) % PRIORITY_ORDER.length];

    // If inside a Todo Planner document, sync Priority across ALL 3 sections!
    if (typeof getPos === "function" && findPlannerNodeInDoc(editor.state.doc)) {
      const pos = getPos();
      if (typeof pos === "number") {
        const taskTitle = extractTaskTitleAtPos(editor.state.doc, pos);
        if (
          taskTitle &&
          syncPlannerTaskFieldByTitle(editor, taskTitle, (t) => ({
            ...t,
            priority: next,
          }))
        ) {
          return;
        }
      }
    }

    updateAttributes({ level: next });
  };

  return (
    <NodeViewWrapper
      as="span"
      className={`priority-badge-node ${meta.cls} ${selected ? "is-selected" : ""}`}
      contentEditable={false}
      onClick={cyclePriority}
      title="点击切换优先级 (P0 → P1 → P2 → P3，排期文档内三区自动同步)"
    >
      <Flag size={11} />
      <span>{meta.label}</span>
    </NodeViewWrapper>
  );
};

export const PriorityBadge = Node.create({
  name: "priorityBadge",
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return {
      level: {
        default: "P1",
        parseHTML: (el) => (el.getAttribute("data-level") || "P1").toUpperCase(),
        renderHTML: (attrs) => ({ "data-level": attrs.level }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="priority-badge"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, { "data-type": "priority-badge" }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(PriorityBadgeView);
  },

  addInputRules() {
    return [
      new InputRule({
        find: /\[(P[0-3])\]$/i,
        handler: ({ state, range, match }) => {
          const level = match[1].toUpperCase();
          state.tr.replaceWith(range.from, range.to, this.type.create({ level }));
        },
      }),
    ];
  },
});

function computeDdlStatus(dateStr: string): {
  cls: string;
  suffix: string;
} {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return { cls: "ddl-normal", suffix: "" };

  const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round(
    (target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
  );

  if (diffDays < 0) {
    return { cls: "ddl-overdue", suffix: ` · 已逾期 ${Math.abs(diffDays)} 天` };
  }
  if (diffDays === 0) {
    return { cls: "ddl-today", suffix: " · 今天到期" };
  }
  if (diffDays === 1) {
    return { cls: "ddl-soon", suffix: " · 明天到期" };
  }
  if (diffDays <= 3) {
    return { cls: "ddl-soon", suffix: ` · 剩 ${diffDays} 天` };
  }
  return { cls: "ddl-normal", suffix: "" };
}

const DdlBadgeView: React.FC<NodeViewProps> = ({
  node,
  updateAttributes,
  selected,
  editor,
  getPos,
}) => {
  const date = String(node.attrs.date || "");
  const [open, setOpen] = useState(false);
  const [popPos, setPopPos] = useState<{ left: number; top: number }>({
    left: 0,
    top: 0,
  });
  const badgeRef = useRef<HTMLSpanElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const status = computeDdlStatus(date);

  const foundPlanner = findPlannerNodeInDoc(editor.state.doc);
  const isPlannerDoc = Boolean(foundPlanner);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (
        popRef.current &&
        !popRef.current.contains(e.target as globalThis.Node) &&
        badgeRef.current &&
        !badgeRef.current.contains(e.target as globalThis.Node)
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onScroll = () => setOpen(false);
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  const applyNewDdl = (nextDate: string) => {
    setOpen(false);
    if (typeof getPos === "function" && isPlannerDoc) {
      const pos = getPos();
      if (typeof pos === "number") {
        const taskTitle = extractTaskTitleAtPos(editor.state.doc, pos);
        if (
          taskTitle &&
          syncPlannerTaskFieldByTitle(editor, taskTitle, (t) => ({
            ...t,
            ddl: nextDate,
          }))
        ) {
          return;
        }
      }
    }
    if (nextDate) {
      updateAttributes({ date: nextDate });
    }
  };

  const openPicker = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (open) {
      setOpen(false);
      return;
    }
    const rect = badgeRef.current?.getBoundingClientRect();
    if (rect) {
      const left = Math.min(
        Math.max(12, rect.left),
        Math.max(12, window.innerWidth - 284)
      );
      const top =
        rect.bottom + 170 > window.innerHeight
          ? Math.max(12, rect.top - 160)
          : rect.bottom + 6;
      setPopPos({ left, top });
    }
    setOpen(true);
  };

  const today = getTodayDateStr();
  const thisWeekEnd = getThisWeekDeadlineDate(
    today,
    foundPlanner?.config.satOverrides
  );

  return (
    <NodeViewWrapper
      as="span"
      className={`ddl-badge-node ${status.cls} ${selected ? "is-selected" : ""}`}
      contentEditable={false}
      title="点击修改截止日期 (DDL，排期文档内三区自动同步)"
      onClick={openPicker}
    >
      <span ref={badgeRef} className="ddl-badge-inner">
        <CalendarClock size={11} />
        <span>
          DDL {date}
          {status.suffix}
        </span>
      </span>

      {open &&
        createPortal(
          <div
            ref={popRef}
            className="ddl-picker-popover"
            style={{ left: popPos.left, top: popPos.top }}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <div className="ddl-picker-quick-row">
              <button
                type="button"
                className="ddl-picker-chip"
                onClick={() => applyNewDdl(today)}
              >
                今天
              </button>
              <button
                type="button"
                className="ddl-picker-chip"
                onClick={() => applyNewDdl(addDays(today, 1))}
              >
                明天
              </button>
              <button
                type="button"
                className="ddl-picker-chip"
                onClick={() => applyNewDdl(addDays(today, 3))}
              >
                3天后
              </button>
              <button
                type="button"
                className="ddl-picker-chip"
                title={`本周截止：${thisWeekEnd}`}
                onClick={() => applyNewDdl(thisWeekEnd)}
              >
                本周
              </button>
              <button
                type="button"
                className="ddl-picker-chip"
                onClick={() => applyNewDdl(addDays(today, 7))}
              >
                下周
              </button>
            </div>
            <input
              type="date"
              className="ddl-picker-date-input"
              value={date}
              onChange={(e) => {
                if (e.target.value) applyNewDdl(e.target.value);
              }}
            />
            {isPlannerDoc && (
              <button
                type="button"
                className="ddl-picker-none-action"
                onClick={() => applyNewDdl("")}
              >
                无 Deadline（待定）
              </button>
            )}
          </div>,
          document.body
        )}
    </NodeViewWrapper>
  );
};

export const DdlBadge = Node.create({
  name: "ddlBadge",
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return {
      date: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-date") || "",
        renderHTML: (attrs) => ({ "data-date": attrs.date }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="ddl-badge"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, { "data-type": "ddl-badge" }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(DdlBadgeView);
  },

  addInputRules() {
    return [
      new InputRule({
        find: /@ddl\((\d{4}-\d{2}-\d{2})\)$/i,
        handler: ({ state, range, match }) => {
          state.tr.replaceWith(
            range.from,
            range.to,
            this.type.create({ date: match[1] })
          );
        },
      }),
    ];
  },
});
