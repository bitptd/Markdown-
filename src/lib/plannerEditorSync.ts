import type { Editor } from "@tiptap/core";
import { DOMParser as PMDOMParser, type Node as PMNode } from "@tiptap/pm/model";
import {
  buildOrUpdatePlannerMarkdown,
  getAvailableCoreHours,
  getCurrentStartMinutes,
  getTodayDateStr,
  minutesToHHMM,
  parsePlannerConfig,
  type PlannerConfig,
} from "./workPlanner";
import { markdownToTiptapHtml } from "./markdownParser";
import { serializeProseMirrorToMarkdown } from "./markdownSerializer";

export interface FoundPlannerNode {
  pos: number;
  node: PMNode;
  config: PlannerConfig;
}

export interface PullForwardPromptDetail {
  completedTitle: string;
  nowLabel: string;
  nextTaskTitle: string;
  nextTaskOriginalStart: string;
}

export function normalizePlannerTitle(raw: string): string {
  return raw
    .replace(/^📌\s*/, "")
    .replace(/^⏰\s*/, "")
    .replace(/^⚡\s*临时插单\s*/, "")
    .replace(/\s*`?(?:至\s*)?\d+%(?:\s*\([^)]+\))?`?\s*$/g, "")
    .trim();
}

export function extractTaskItemTitle(item: PMNode): string {
  const firstPara = item.firstChild;
  if (!firstPara || firstPara.type.name !== "paragraph") return "";
  let title = "";
  firstPara.forEach((inline) => {
    if (
      !title &&
      inline.isText &&
      inline.marks.some((m) => m.type.name === "bold")
    ) {
      title = (inline.text || "").trim();
    }
  });
  if (!title) {
    title = firstPara.textContent
      .replace(/⚡\s*临时插单/g, "")
      .replace(/📌\s*固定/g, "")
      .replace(/⏰\s*定点/g, "")
      .replace(/[（(][^）)]*(?:h|分钟)[^）)]*[）)]/g, "")
      .replace(/无DDL/g, "")
      .replace(/🚨[^\s]*/g, "")
      .replace(/🔥[^\s]*/g, "")
      .trim();
  }
  return normalizePlannerTitle(title);
}

/**
 * Locate the todoPlanner node (if any) in the current ProseMirror document.
 */
export function findPlannerNodeInDoc(doc: PMNode): FoundPlannerNode | null {
  let found: FoundPlannerNode | null = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (node.type.name === "todoPlanner") {
      found = {
        pos,
        node,
        config: parsePlannerConfig(String(node.attrs.rawJson || "{}")),
      };
      return false;
    }
    return true;
  });
  return found;
}

/**
 * Extract the task title from the enclosing taskItem (in 每日待办事项)
 * or tableRow (in 每日日程时间表) at a given ProseMirror position.
 */
export function extractTaskTitleAtPos(doc: PMNode, pos: number): string | null {
  if (pos < 0 || pos > doc.content.size) return null;
  const $pos = doc.resolve(pos);

  for (let d = $pos.depth; d >= 1; d--) {
    const ancestor = $pos.node(d);

    if (ancestor.type.name === "tableRow") {
      if (ancestor.childCount >= 4) {
        const titleCell = ancestor.child(2);
        const text = normalizePlannerTitle(titleCell.textContent);
        if (text && text !== "任务内容") {
          return text;
        }
      }
      return null;
    }

    if (ancestor.type.name === "taskItem") {
      const title = extractTaskItemTitle(ancestor);
      return title || null;
    }
  }

  return null;
}

export function findTaskByTitle(config: PlannerConfig, title: string) {
  const norm = normalizePlannerTitle(title);
  if (!norm) return null;
  return (
    config.tasks.find((t) => normalizePlannerTitle(t.title) === norm) ||
    config.tasks.find(
      (t) =>
        norm.includes(normalizePlannerTitle(t.title)) &&
        t.title.trim().length > 0
    ) ||
    null
  );
}

/**
 * Regenerate all 3 sections atomically while preserving scroll position and Undo history.
 */
export function regeneratePlannerInEditor(
  editor: Editor,
  nextConfig: PlannerConfig
): boolean {
  const scroller = editor.view.dom.closest(
    ".editor-scroll-container"
  ) as HTMLElement | null;
  const savedScrollTop = scroller ? scroller.scrollTop : null;

  const currentMd = serializeProseMirrorToMarkdown(editor.state.doc);
  const { markdown } = buildOrUpdatePlannerMarkdown(nextConfig, currentMd);
  const html = markdownToTiptapHtml(markdown);

  const temp = document.createElement("div");
  temp.innerHTML = html;
  const parsedDoc = PMDOMParser.fromSchema(editor.state.schema).parse(temp);

  const tr = editor.state.tr
    .replaceWith(0, editor.state.doc.content.size, parsedDoc.content)
    .setMeta("plannerCompletionSync", true);
  editor.view.dispatch(tr);

  if (scroller && savedScrollTop !== null) {
    requestAnimationFrame(() => {
      scroller.scrollTop = savedScrollTop;
    });
  }
  return true;
}

/**
 * Update a single task field by title across ALL 3 sections.
 */
export function syncPlannerTaskFieldByTitle(
  editor: Editor,
  taskTitle: string,
  updater: (
    task: PlannerConfig["tasks"][number]
  ) => PlannerConfig["tasks"][number]
): boolean {
  const found = findPlannerNodeInDoc(editor.state.doc);
  if (!found) return false;

  const target = findTaskByTitle(found.config, taskTitle);
  if (!target) return false;

  const nextConfig: PlannerConfig = {
    ...found.config,
    tasks: found.config.tasks.map((t) =>
      t.id === target.id ? updater(t) : t
    ),
  };

  return regeneratePlannerInEditor(editor, nextConfig);
}

function parseRangeMinutes(
  text: string
): { startMin: number; endMin: number } | null {
  const m = /(\d{1,2}):(\d{2})\s*[–—-]\s*(\d{1,2}):(\d{2})/.exec(text);
  if (!m) return null;
  const startMin = Number(m[1]) * 60 + Number(m[2]);
  const endMin = Number(m[3]) * 60 + Number(m[4]);
  if (Number.isNaN(startMin) || Number.isNaN(endMin) || endMin <= startMin) {
    return null;
  }
  return { startMin, endMin };
}

/**
 * 3-Way Real-Time Completion Sync:
 * Atomically synchronizes the "是否完成" checkbox across ALL THREE places:
 *   1. 上方「每日待办事项」 (- [ ] <-> - [x])
 *   2. 中间「每日日程时间表」最后一列「完成」(☐ <-> ☑)
 *   3. 下方「任务总表」任务左侧勾选框 (task.completed / completedFixed)
 * Plus triggers the early-completion "是否提前后续任务" confirmation prompt when appropriate!
 */
export function syncTaskCompletionEverywhere(
  editor: Editor,
  rawTaskTitle: string,
  nextChecked: boolean,
  options?: {
    taskId?: string;
    scheduledTaskId?: string;
    skipPullPrompt?: boolean;
  }
): boolean {
  const doc = editor.state.doc;
  const found = findPlannerNodeInDoc(doc);
  if (!found) return false;

  const cleanTitle = normalizePlannerTitle(rawTaskTitle);
  if (!cleanTitle) return false;

  const today = getTodayDateStr();
  const tr = editor.state.tr.setMeta("plannerCompletionSync", true);
  let changed = false;

  let section: "none" | "todo" | "schedule" = "none";
  const cellUpdates: { from: number; to: number; mark: string }[] = [];
  const nextUpcomingCandidates: { title: string; startMin: number }[] = [];

  doc.forEach((child, offset) => {
    if (child.type.name === "heading") {
      const text = child.textContent.trim();
      if (text.includes("每日待办事项")) section = "todo";
      else if (text.includes("每日日程时间表")) section = "schedule";
      else if (text.includes("任务总表")) section = "none";
      return;
    }

    // 1. Sync 每日待办事项 taskItems
    if (section === "todo" && child.type.name === "taskList") {
      child.forEach((item, itemOffset) => {
        if (item.type.name !== "taskItem") return;
        const itemTitle = extractTaskItemTitle(item);
        if (itemTitle === cleanTitle) {
          const itemPos = offset + 1 + itemOffset;
          if (Boolean(item.attrs.checked) !== nextChecked) {
            tr.setNodeMarkup(itemPos, undefined, {
              ...item.attrs,
              checked: nextChecked,
            });
            changed = true;
          }
        }
      });
      return;
    }

    // 2. Sync 每日日程时间表 rightmost "完成" column (☐ <-> ☑)
    if (section === "schedule" && child.type.name === "table") {
      child.forEach((row, rowOffset) => {
        if (row.type.name !== "tableRow" || row.childCount < 6) return;
        const firstCell = row.child(0);
        if (firstCell.type.name === "tableHeader") return;

        const rowTitle = normalizePlannerTitle(row.child(2).textContent);
        const lastCellIdx = row.childCount - 1;
        const lastCell = row.child(lastCellIdx);
        const lastText = lastCell.textContent.trim();

        // Collect remaining unchecked upcoming tasks for pull-forward check
        if (
          rowTitle &&
          rowTitle !== cleanTitle &&
          lastText === "☐"
        ) {
          const range = parseRangeMinutes(firstCell.textContent);
          if (range) {
            nextUpcomingCandidates.push({
              title: rowTitle,
              startMin: range.startMin,
            });
          }
        }

        if (rowTitle === cleanTitle && (lastText === "☐" || lastText === "☑")) {
          const desired = nextChecked ? "☑" : "☐";
          if (lastText !== desired) {
            // Compute exact offset of lastCell inside row
            let cellOffset = offset + 1 + rowOffset + 1;
            for (let c = 0; c < lastCellIdx; c++) {
              cellOffset += row.child(c).nodeSize;
            }
            const firstPara = lastCell.firstChild;
            if (firstPara && firstPara.type.name === "paragraph") {
              const from = cellOffset + 1 + 1;
              const to = from + firstPara.content.size;
              cellUpdates.push({ from, to, mark: desired });
            }
          }
        }
      });
    }
  });

  // Apply schedule cell text updates in reverse order using tr.mapping
  for (let i = cellUpdates.length - 1; i >= 0; i--) {
    const u = cellUpdates[i];
    const mFrom = tr.mapping.map(u.from);
    const mTo = tr.mapping.map(u.to);
    tr.replaceWith(mFrom, mTo, editor.state.schema.text(u.mark));
    changed = true;
  }

  // 3. Sync 任务总表 (task.completed), 定点任务 (scheduledTasks[].completed), and 固定周期日程 (completedFixed)
  const nextConfig: PlannerConfig = {
    ...found.config,
    tasks: found.config.tasks.map((t) => {
      const match =
        (options?.taskId && t.id === options.taskId) ||
        (!options?.scheduledTaskId &&
          normalizePlannerTitle(t.title) === cleanTitle);
      if (match && Boolean(t.completed) !== nextChecked) {
        changed = true;
        return { ...t, completed: nextChecked };
      }
      return t;
    }),
    scheduledTasks: (found.config.scheduledTasks || []).map((st) => {
      const match =
        (options?.scheduledTaskId && st.id === options.scheduledTaskId) ||
        (!options?.taskId &&
          st.date === today &&
          normalizePlannerTitle(st.title) === cleanTitle);
      if (match && Boolean(st.completed) !== nextChecked) {
        changed = true;
        return { ...st, completed: nextChecked };
      }
      return st;
    }),
    completedFixed: { ...(found.config.completedFixed || {}) },
  };

  for (const fx of nextConfig.fixedTasks) {
    if (
      !options?.taskId &&
      !options?.scheduledTaskId &&
      normalizePlannerTitle(fx.title) === cleanTitle
    ) {
      const key = `${fx.id}:${today}`;
      if (Boolean(nextConfig.completedFixed[key]) !== nextChecked) {
        if (nextChecked) nextConfig.completedFixed[key] = true;
        else delete nextConfig.completedFixed[key];
        changed = true;
      }
    }
  }

  if (changed) {
    const mappedPlannerPos = tr.mapping.map(found.pos);
    tr.setNodeMarkup(mappedPlannerPos, undefined, {
      rawJson: JSON.stringify(nextConfig, null, 2),
    });
    editor.view.dispatch(tr);
  }

  // 4. If user just completed a task early, ask whether to pull subsequent tasks forward to NOW!
  if (nextChecked && !options?.skipPullPrompt) {
    const nowStartMin = getCurrentStartMinutes();
    const laterToday = nextUpcomingCandidates
      .filter((c) => c.startMin > nowStartMin + 5)
      .sort((a, b) => a.startMin - b.startMin)[0];

    if (laterToday) {
      const detail: PullForwardPromptDetail = {
        completedTitle: cleanTitle,
        nowLabel: minutesToHHMM(nowStartMin),
        nextTaskTitle: laterToday.title,
        nextTaskOriginalStart: minutesToHHMM(laterToday.startMin),
      };
      window.dispatchEvent(
        new CustomEvent("markdown:planner-pull-forward", { detail })
      );
    } else {
      const hasOtherUnfinished = nextConfig.tasks.some(
        (t) =>
          !t.completed &&
          t.title.trim().length > 0 &&
          normalizePlannerTitle(t.title) !== cleanTitle
      );
      const availCore = getAvailableCoreHours(
        today,
        today,
        nowStartMin,
        nextConfig.satOverrides,
        nextConfig.fixedTasks,
        nextConfig.completedFixed,
        nextConfig.scheduledTasks
      );
      if (hasOtherUnfinished && availCore >= 1 / 12) {
        const detail: PullForwardPromptDetail = {
          completedTitle: cleanTitle,
          nowLabel: minutesToHHMM(nowStartMin),
          nextTaskTitle: "后续未完成任务",
          nextTaskOriginalStart: "后续工作日",
        };
        window.dispatchEvent(
          new CustomEvent("markdown:planner-pull-forward", { detail })
        );
      }
    }
  }

  return changed;
}
