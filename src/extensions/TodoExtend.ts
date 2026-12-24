import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import {
  extractTaskItemTitle,
  findPlannerNodeInDoc,
  normalizePlannerTitle,
  regeneratePlannerInEditor,
  syncTaskCompletionEverywhere,
  type PullForwardPromptDetail,
} from "../lib/plannerEditorSync";
import { getTodayDateStr } from "../lib/workPlanner";

export type { PullForwardPromptDetail };

const todoExtendPluginKey = new PluginKey("todoExtend");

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

interface TodayScheduleSnapshot {
  checkedStateByTitle: Map<string, boolean>;
  scheduleSlots: {
    title: string;
    startMin: number;
    endMin: number;
    isBreak: boolean;
    isFixedOrScheduled: boolean;
    isDone: boolean;
  }[];
}

function inspectTodayPlannerState(doc: PMNode): TodayScheduleSnapshot {
  const checkedStateByTitle = new Map<string, boolean>();
  const scheduleSlots: TodayScheduleSnapshot["scheduleSlots"] = [];

  let section: "none" | "todo" | "schedule" = "none";

  doc.forEach((child) => {
    if (child.type.name === "heading") {
      const text = child.textContent.trim();
      if (text.includes("每日待办事项")) {
        section = "todo";
      } else if (text.includes("每日日程时间表")) {
        section = "schedule";
      } else if (text.includes("任务总表")) {
        section = "none";
      }
      return;
    }

    if (section === "todo" && child.type.name === "taskList") {
      child.forEach((item) => {
        if (item.type.name !== "taskItem") return;
        const title = extractTaskItemTitle(item);
        if (!title) return;
        checkedStateByTitle.set(title, Boolean(item.attrs.checked));
      });
      return;
    }

    if (section === "schedule" && child.type.name === "table") {
      child.forEach((row) => {
        if (row.type.name !== "tableRow" || row.childCount < 5) return;
        const c0 = row.child(0);
        if (c0.type.name === "tableHeader") return;
        const range = parseTimeRangeMinutes(c0.textContent);
        if (!range) return;
        const title = normalizePlannerTitle(row.child(2).textContent);
        const note = row.child(4).textContent.trim();
        const lastText =
          row.childCount >= 6 ? row.child(row.childCount - 1).textContent.trim() : "";
        scheduleSlots.push({
          title,
          startMin: range.startMin,
          endMin: range.endMin,
          isBreak: note.includes("休息") || title.includes("休息放松"),
          isFixedOrScheduled:
            note.includes("固定日程") || note.includes("定点任务"),
          isDone: note.includes("已完成") || lastText === "☑",
        });
      });
    }
  });

  return { checkedStateByTitle, scheduleSlots };
}

function buildScheduleDecorations(
  state: EditorState,
  editor: Editor
): DecorationSet {
  const doc = state.doc;
  const found = findPlannerNodeInDoc(doc);
  if (!found) return DecorationSet.empty;

  const decorations: Decoration[] = [];
  let section: "none" | "schedule" = "none";
  let currentScheduleDate: string | null = null;

  const today = getTodayDateStr();
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();

  doc.forEach((child, offset) => {
    if (child.type.name === "heading") {
      const text = child.textContent.trim();
      if (text.includes("每日日程时间表")) {
        section = "schedule";
        currentScheduleDate = null;
      } else if (text.includes("任务总表") || text.includes("每日待办事项")) {
        section = "none";
        currentScheduleDate = null;
      } else if (section === "schedule") {
        const dm = /^(\d{4}-\d{2}-\d{2})\b/.exec(text);
        if (dm) currentScheduleDate = dm[1];
      }
      return;
    }

    if (section === "schedule" && child.type.name === "table") {
      const isTodayTable =
        currentScheduleDate === null || currentScheduleDate === today;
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

        const rowPos = offset + 1 + rowOffset;
        const rowTitle = normalizePlannerTitle(row.child(2).textContent);
        const lastCellIdx = row.childCount - 1;
        const lastCell = row.child(lastCellIdx);
        const lastText = lastCell.textContent.trim();
        const isDoneCell = lastText === "☑";

        // 1. Render real interactive checkbox in the rightmost "完成" column (matching 每日待办事项!)
        if (row.childCount >= 6 && (lastText === "☐" || lastText === "☑")) {
          let cellPos = rowPos + 1;
          for (let c = 0; c < lastCellIdx; c++) {
            cellPos += row.child(c).nodeSize;
          }
          const para = lastCell.firstChild;
          if (para && para.type.name === "paragraph" && para.content.size > 0) {
            const textFrom = cellPos + 1 + 1;
            const textTo = textFrom + para.content.size;

            decorations.push(
              Decoration.inline(textFrom, textTo, {
                class: "schedule-check-raw-hidden",
              })
            );

            const capturedTitle = rowTitle;
            const capturedChecked = isDoneCell;
            decorations.push(
              Decoration.widget(
                textTo,
                () => {
                  const wrap = document.createElement("span");
                  wrap.className = "schedule-cell-check-wrap";
                  wrap.contentEditable = "false";

                  const cb = document.createElement("input");
                  cb.type = "checkbox";
                  cb.className = "schedule-cell-checkbox";
                  cb.checked = capturedChecked;
                  cb.title = capturedChecked
                    ? "标记为未完成（同步更新待办与任务总表）"
                    : "标记为已完成（同步更新待办与任务总表）";
                  cb.addEventListener("mousedown", (e) => {
                    e.stopPropagation();
                  });
                  cb.addEventListener("click", (e) => {
                    e.stopPropagation();
                  });
                  cb.addEventListener("change", (e) => {
                    e.stopPropagation();
                    syncTaskCompletionEverywhere(
                      editor,
                      capturedTitle,
                      cb.checked
                    );
                  });

                  wrap.appendChild(cb);
                  return wrap;
                },
                {
                  side: 1,
                  key: `sched-cb-${rowPos}-${capturedChecked ? "1" : "0"}-${capturedTitle}`,
                }
              )
            );
          }

          if (isDoneCell) {
            decorations.push(
              Decoration.node(rowPos, rowPos + row.nodeSize, {
                class: "schedule-row-done",
              })
            );
          }
        }

        // 2. Live current-time focus highlight on today's unfinished slots
        if (!isTodayTable || isDoneCell) return;

        const range = parseTimeRangeMinutes(firstCell.textContent);
        if (!range) return;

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

/**
 * Dynamic Schedule + 3-Way Checkbox Sync Extension:
 * 1. Renders interactive checkboxes in 每日日程时间表's rightmost "完成" column.
 * 2. Live highlights current focus slot (● 进行中 / 即将开始).
 * 3. Watches checkbox toggles in 每日待办事项 and immediately syncs 每日日程时间表 & 任务总表.
 * 4. Auto-Delay: reschedules unfinished tasks whose end time has passed.
 */
export const TodoExtend = Extension.create({
  name: "todoExtend",

  addProseMirrorPlugins() {
    const editor: Editor = this.editor;
    return [
      new Plugin({
        key: todoExtendPluginKey,
        props: {
          decorations(state) {
            return buildScheduleDecorations(state, editor);
          },
        },
        view(view) {
          let prevCheckedMap = new Map<string, boolean>();
          let lastAutoDelayKey = "";
          let initialized = false;
          let syncing = false;

          const checkAutoDelay = () => {
            const found = findPlannerNodeInDoc(view.state.doc);
            if (!found) return;
            const today = getTodayDateStr();
            const now = new Date();
            const nowMin = now.getHours() * 60 + now.getMinutes();
            const snap = inspectTodayPlannerState(view.state.doc);

            const expiredUnfinished = snap.scheduleSlots.find(
              (slot) =>
                !slot.isBreak &&
                !slot.isFixedOrScheduled &&
                !slot.isDone &&
                slot.endMin <= nowMin &&
                snap.checkedStateByTitle.get(slot.title) !== true
            );

            if (expiredUnfinished) {
              const key = `${today}:${expiredUnfinished.title}:${expiredUnfinished.endMin}:${Math.floor(nowMin / 5)}`;
              if (key !== lastAutoDelayKey) {
                lastAutoDelayKey = key;
                regeneratePlannerInEditor(editor, found.config);
                window.dispatchEvent(
                  new CustomEvent("markdown:planner-notice", {
                    detail: {
                      message: `⏱️「${expiredUnfinished.title}」已过原定结束时间且未完成，已自动动态延后排期`,
                    },
                  })
                );
              }
            }
          };

          const timer = window.setInterval(() => {
            if (!findPlannerNodeInDoc(view.state.doc)) return;
            checkAutoDelay();
            const tr = view.state.tr
              .setMeta("liveSyntaxSync", true)
              .setMeta("addToHistory", false)
              .setMeta(todoExtendPluginKey, { tick: Date.now() });
            view.dispatch(tr);
          }, 30_000);

          const initTimer = window.setTimeout(() => {
            if (findPlannerNodeInDoc(view.state.doc)) {
              const snap = inspectTodayPlannerState(view.state.doc);
              prevCheckedMap = snap.checkedStateByTitle;
              initialized = true;
              checkAutoDelay();
            }
          }, 600);

          return {
            update(updatedView, prevState) {
              if (updatedView.state.doc === prevState.doc) return;
              const found = findPlannerNodeInDoc(updatedView.state.doc);
              if (!found) {
                prevCheckedMap = new Map();
                initialized = false;
                return;
              }

              const snap = inspectTodayPlannerState(updatedView.state.doc);
              if (!initialized || syncing) {
                prevCheckedMap = snap.checkedStateByTitle;
                initialized = true;
                return;
              }

              // Detect any taskItem checkbox toggle in 每日待办事项 -> sync to Schedule Table & Task Board!
              const changedItems: { title: string; checked: boolean }[] = [];
              for (const [title, checked] of snap.checkedStateByTitle.entries()) {
                if (
                  prevCheckedMap.has(title) &&
                  prevCheckedMap.get(title) !== checked
                ) {
                  changedItems.push({ title, checked });
                }
              }
              prevCheckedMap = snap.checkedStateByTitle;

              if (changedItems.length > 0) {
                syncing = true;
                try {
                  for (const item of changedItems) {
                    syncTaskCompletionEverywhere(
                      editor,
                      item.title,
                      item.checked
                    );
                  }
                } finally {
                  syncing = false;
                  prevCheckedMap = inspectTodayPlannerState(
                    editor.state.doc
                  ).checkedStateByTitle;
                }
              }
            },
            destroy() {
              window.clearInterval(timer);
              window.clearTimeout(initTimer);
            },
          };
        },
      }),
    ];
  },
});
