import { Node, mergeAttributes } from "@tiptap/core";
import {
  ReactNodeViewRenderer,
  NodeViewWrapper,
  NodeViewContent,
  type NodeViewProps,
} from "@tiptap/react";
import React, { useState } from "react";
import {
  Info,
  AlertTriangle,
  Lightbulb,
  HelpCircle,
  Flame,
  CheckCircle2,
  Bookmark,
  ChevronDown,
  ChevronRight,
  AlertOctagon,
  Quote,
} from "lucide-react";

const CALLOUT_META: Record<
  string,
  { label: string; colorClass: string; Icon: React.FC<{ size?: number }> }
> = {
  note: { label: "Note", colorClass: "callout-blue", Icon: Info },
  info: { label: "Info", colorClass: "callout-blue", Icon: Info },
  todo: { label: "Todo", colorClass: "callout-blue", Icon: CheckCircle2 },
  abstract: { label: "Abstract", colorClass: "callout-cyan", Icon: Bookmark },
  tip: { label: "Tip", colorClass: "callout-green", Icon: Lightbulb },
  hint: { label: "Hint", colorClass: "callout-green", Icon: Lightbulb },
  success: { label: "Success", colorClass: "callout-green", Icon: CheckCircle2 },
  important: { label: "Important", colorClass: "callout-purple", Icon: Flame },
  question: { label: "Question", colorClass: "callout-amber", Icon: HelpCircle },
  faq: { label: "FAQ", colorClass: "callout-amber", Icon: HelpCircle },
  warning: { label: "Warning", colorClass: "callout-amber", Icon: AlertTriangle },
  caution: { label: "Caution", colorClass: "callout-red", Icon: AlertOctagon },
  danger: { label: "Danger", colorClass: "callout-red", Icon: AlertOctagon },
  error: { label: "Error", colorClass: "callout-red", Icon: AlertOctagon },
  bug: { label: "Bug", colorClass: "callout-red", Icon: AlertOctagon },
  failure: { label: "Failure", colorClass: "callout-red", Icon: AlertOctagon },
  example: { label: "Example", colorClass: "callout-purple", Icon: Bookmark },
  quote: { label: "Quote", colorClass: "callout-gray", Icon: Quote },
};

const CalloutView: React.FC<NodeViewProps> = ({ node }) => {
  const calloutType = String(node.attrs.calloutType || "note").toLowerCase();
  const customTitle = String(node.attrs.title || "");
  const fold = String(node.attrs.fold || "none");
  const collapsible = fold === "collapsed" || fold === "expanded";
  const [open, setOpen] = useState(fold !== "collapsed");

  const meta = CALLOUT_META[calloutType] || {
    label: calloutType.charAt(0).toUpperCase() + calloutType.slice(1),
    colorClass: "callout-blue",
    Icon: Info,
  };
  const IconComp = meta.Icon;
  const displayTitle = customTitle || meta.label;

  return (
    <NodeViewWrapper
      className={`callout-block-node ${meta.colorClass} ${open ? "is-open" : "is-collapsed"}`}
    >
      <div
        className={`callout-header ${collapsible ? "is-collapsible" : ""}`}
        contentEditable={false}
        onClick={() => {
          if (collapsible) setOpen((v) => !v);
        }}
      >
        <span className="callout-icon">
          <IconComp size={15} />
        </span>
        <span className="callout-title">{displayTitle}</span>
        {collapsible && (
          <span className="callout-fold-chevron">
            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </span>
        )}
      </div>
      <div className="callout-content" style={{ display: open ? "block" : "none" }}>
        <NodeViewContent />
      </div>
    </NodeViewWrapper>
  );
};

export const CalloutBlock = Node.create({
  name: "calloutBlock",
  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      calloutType: {
        default: "note",
        parseHTML: (el) => el.getAttribute("data-callout-type") || "note",
        renderHTML: (attrs) => ({ "data-callout-type": attrs.calloutType }),
      },
      title: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-title") || "",
        renderHTML: (attrs) => ({ "data-title": attrs.title }),
      },
      fold: {
        default: "none",
        parseHTML: (el) => el.getAttribute("data-fold") || "none",
        renderHTML: (attrs) => ({ "data-fold": attrs.fold }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="callout-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "callout-block" }),
      0,
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CalloutView);
  },
});
