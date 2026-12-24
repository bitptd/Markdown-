import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Editor } from "@tiptap/core";
import {
  findPlannerNodeInDoc,
  findTaskByTitle,
  syncPlannerTaskFieldByTitle,
} from "../lib/plannerEditorSync";
import { formatHours, getTodayDateStr } from "../lib/workPlanner";

const todoExtendPluginKey = new PluginKey("todoExtend");

const QUICK_EXTEND_HOURS = [0.5, 1, 1.5, 2, 3, 4, 6];

let activePopoverEl: HTMLDivElement | null = null;
let activeCleanup: (() => void) | null = null;

function closeActiveExtendPopover() {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  if (activePopoverEl) {
    activePopoverEl.remove();
    activePopoverEl = null;
  }
}

function openExtendPopover(
  anchorBtn: HTMLElement,
  editor: Editor,
  taskTitle: string
) {
  closeActiveExtendPopover();

  const found = findPlannerNodeInDoc(editor.state.doc);
  if (!found) return;
  const task = findTaskByTitle(found.config, taskTitle);
  if (!task) return;

  const pop = document.createElement("div");
  pop.className = "todo-extend-popover";

  const header = document.createElement("div");
  header.className = "todo-extend-pop-header";
  header.textContent = `「${task.title}」追加耗时（原估 ${formatHours(task.hours)}）`;
  pop.appendChild(header);

  const chipRow = document.createElement("div");
  chipRow.className = "todo-extend-pop-chips";

  for (const extra of QUICK_EXTEND_HOURS) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "todo-extend-pop-chip";
    chip.textContent = `+${extra}h`;
    chip.title = `追加 ${extra}h（总计 ${formatHours(task.hours + extra)}）并立即重排`;
    chip.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    chip.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeActiveExtendPopover();
      syncPlannerTaskFieldByTitle(editor, task.title, (t) => ({
        ...t,
        hours: Math.round((t.hours + extra) * 4) / 4,
      }));
    });
    chipRow.appendChild(chip);
  }

  pop.appendChild(chipRow);

  const hint = document.createElement("div");
  hint.className = "todo-extend-pop-hint";
  hint.textContent = "点击即刻加时并自动重新排期后续任务";
  pop.appendChild(hint);

  document.body.appendChild(pop);
  activePopoverEl = pop;

  const rect = anchorBtn.getBoundingClientRect();
  const popRect = pop.getBoundingClientRect();
  let left = rect.left;
  if (left + popRect.width > window.innerWidth - 12) {
    left = Math.max(12, window.innerWidth - popRect.width - 12);
  }
  let top = rect.bottom + 6;
  if (top + popRect.height > window.innerHeight - 12) {
    top = Math.max(12, rect.top - popRect.height - 6);
  }
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;

  const onOutsideDown = (ev: MouseEvent) => {
    if (!pop.contains(ev.target as Node) && ev.target !== anchorBtn) {
      closeActiveExtendPopover();
    }
  };
  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === "Escape") {
      closeActiveExtendPopover();
    }
  };
  const onScroll = () => closeActiveExtendPopover();

  window.addEventListener("mousedown", onOutsideDown, true);
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("scroll", onScroll, true);

  activeCleanup = () => {
    window.removeEventListener("mousedown", onOutsideDown, true);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("scroll", onScroll, true);
  };
}

function parseTimeRangeMinutes(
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

function buildPlannerDecorations(
  state: EditorState,
  editor: Editor
): DecorationSet {
  const doc = state.doc;
  const found = findPlannerNodeInDoc(doc);
  if (!found) return DecorationSet.empty;

  const decorations: Decoration[] = [];
  let section: "none" | "todo" | "schedule" = "none";
  let currentScheduleDate: string | null = null;

  const today = getTodayDateStr();
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();

  doc.forEach((child, offset) => {
    if (child.type.name === "heading") {
      const text = child.textContent.trim();
      if (text.includes("每日待办事项")) {
        section = "todo";
        currentScheduleDate = null;
      } else if (text.includes("每日日程时间表")) {
        section = "schedule";
        currentScheduleDate = null;
      } else if (text.includes("任务总表")) {
        section = "none";
        currentScheduleDate = null;
      } else if (section === "schedule") {
        const dm = /^(\d{4}-\d{2}-\d{2})\b/.exec(text);
        if (dm) currentScheduleDate = dm[1];
      }
      return;
    }

    // 1. Inline "+ 加时" trigger on unfinished items inside 每日待办事项
    if (section === "todo" && child.type.name === "taskList") {
      child.forEach((item, itemOffset) => {
        if (item.type.name !== "taskItem") return;
        if (item.attrs.checked) return;

        const firstPara = item.firstChild;
        if (!firstPara || firstPara.type.name !== "paragraph") return;

        let taskTitle = "";
        firstPara.forEach((inline) => {
          if (
            !taskTitle &&
            inline.isText &&
            inline.marks.some((m) => m.type.name === "bold")
          ) {
            taskTitle = (inline.text || "").trim();
          }
        });
        if (!taskTitle) {
          taskTitle = firstPara.textContent
            .replace(/[（(][^）)]*h[^）)]*[）)]/g, "")
            .replace(/无DDL/g, "")
            .replace(/🚨[^\s]*/g, "")
            .replace(/🔥[^\s]*/g, "")
            .trim();
        }
        if (!taskTitle) return;
        if (!findTaskByTitle(found.config, taskTitle)) return;

        const itemPos = offset + 1 + itemOffset;
        const paraPos = itemPos + 1;
        const widgetPos = paraPos + 1 + firstPara.content.size;
        const capturedTitle = taskTitle;

        decorations.push(
          Decoration.widget(
            widgetPos,
            () => {
              const host = document.createElement("span");
              host.className = "todo-extend-host";
              host.contentEditable = "false";

              const btn = document.createElement("button");
              btn.type = "button";
              btn.className = "todo-extend-trigger";
              btn.textContent = "+ 加时";
              btn.title = "没做完？点击追加更多时间并重新排期";
              btn.addEventListener("mousedown", (e) => {
                e.preventDefault();
                e.stopPropagation();
              });
              btn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                openExtendPopover(btn, editor, capturedTitle);
              });

              host.appendChild(btn);
              return host;
            },
            { side: 1, key: `extend-${widgetPos}-${capturedTitle}` }
          )
        );
      });
      return;
    }

    // 2. Live current-time focus highlight inside today's 每日日程时间表 table
    if (
      section === "schedule" &&
      currentScheduleDate === today &&
      child.type.name === "table"
    ) {
      let foundActiveNow = false;
      let nextUpcoming: {
        rowPos: number;
        rowSize: number;
        badgePos: number;
      } | null = null;

      child.forEach((row, rowOffset) => {
        if (row.type.name !== "tableRow" || row.childCount < 3) return;
        const firstCell = row.firstChild;
        if (!firstCell || firstCell.type.name === "tableHeader") return;

        const range = parseTimeRangeMinutes(firstCell.textContent);
        if (!range) return;

        const rowPos = offset + 1 + rowOffset;
        const cellPos = rowPos + 1;
        const cellFirstPara = firstCell.firstChild;
        const badgePos =
          cellFirstPara && cellFirstPara.type.name === "paragraph"
            ? cellPos + 1 + 1 + cellFirstPara.content.size
            : cellPos + firstCell.nodeSize - 1;

        if (nowMin >= range.startMin && nowMin < range.endMin) {
          foundActiveNow = true;
          decorations.push(
            Decoration.node(rowPos, rowPos + row.nodeSize, {
              class: "schedule-row-current",
            })
          );
          decorations.push(
            Decoration.widget(
              badgePos,
              () => {
                const badge = document.createElement("span");
                badge.className = "schedule-now-badge";
                badge.contentEditable = "false";
                badge.innerHTML = `<span class="schedule-now-dot"></span>进行中`;
                return badge;
              },
              { side: 1, key: `now-${rowPos}` }
            )
          );
        } else if (!nextUpcoming && range.startMin > nowMin) {
          nextUpcoming = { rowPos, rowSize: row.nodeSize, badgePos };
        }
      });

      // Between work blocks (e.g. lunch / dinner / before 09:00), gently highlight the next upcoming task
      if (!foundActiveNow && nextUpcoming) {
        const up = nextUpcoming as {
          rowPos: number;
          rowSize: number;
          badgePos: number;
        };
        decorations.push(
          Decoration.node(up.rowPos, up.rowPos + up.rowSize, {
            class: "schedule-row-next",
          })
        );
        decorations.push(
          Decoration.widget(
            up.badgePos,
            () => {
              const badge = document.createElement("span");
              badge.className = "schedule-next-badge";
              badge.contentEditable = "false";
              badge.textContent = "即将开始";
              return badge;
            },
            { side: 1, key: `next-${up.rowPos}` }
          )
        );
      }
    }
  });

  return DecorationSet.create(doc, decorations);
}

export const TodoExtend = Extension.create({
  name: "todoExtend",

  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key: todoExtendPluginKey,
        props: {
          decorations(state) {
            return buildPlannerDecorations(state, editor);
          },
        },
        view(view) {
          // Refresh live schedule highlight every 30s without marking doc dirty or polluting Undo
          const timer = window.setInterval(() => {
            if (!findPlannerNodeInDoc(view.state.doc)) return;
            const tr = view.state.tr
              .setMeta("liveSyntaxSync", true)
              .setMeta("addToHistory", false)
              .setMeta(todoExtendPluginKey, { tick: Date.now() });
            view.dispatch(tr);
          }, 30_000);

          return {
            destroy() {
              window.clearInterval(timer);
              closeActiveExtendPopover();
            },
          };
        },
      }),
    ];
  },
});
