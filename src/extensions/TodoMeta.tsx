import { Node, InputRule, mergeAttributes } from "@tiptap/core";
import {
  ReactNodeViewRenderer,
  NodeViewWrapper,
  type NodeViewProps,
} from "@tiptap/react";
import React, { useRef, useState } from "react";
import { CalendarClock, Flag } from "lucide-react";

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
    updateAttributes({ level: next });
  };

  return (
    <NodeViewWrapper
      as="span"
      className={`priority-badge-node ${meta.cls} ${selected ? "is-selected" : ""}`}
      contentEditable={false}
      onClick={cyclePriority}
      title="点击切换优先级 (P0 → P1 → P2 → P3)"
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
}) => {
  const date = String(node.attrs.date || "");
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const status = computeDdlStatus(date);

  return (
    <NodeViewWrapper
      as="span"
      className={`ddl-badge-node ${status.cls} ${selected ? "is-selected" : ""}`}
      contentEditable={false}
      title="点击修改截止日期 (DDL)"
      onClick={(e: React.MouseEvent) => {
        e.stopPropagation();
        if (!editing) {
          setEditing(true);
          requestAnimationFrame(() => {
            inputRef.current?.focus();
            try {
              inputRef.current?.showPicker?.();
            } catch {
              // ignore if showPicker unsupported
            }
          });
        }
      }}
    >
      <CalendarClock size={11} />
      {editing ? (
        <input
          ref={inputRef}
          type="date"
          className="ddl-date-input"
          value={date}
          onChange={(e) => {
            if (e.target.value) {
              updateAttributes({ date: e.target.value });
            }
          }}
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "Escape") {
              e.preventDefault();
              setEditing(false);
            }
          }}
        />
      ) : (
        <span>
          DDL {date}
          {status.suffix}
        </span>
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
