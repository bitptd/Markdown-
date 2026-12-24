import { Node, mergeAttributes } from "@tiptap/core";
import {
  ReactNodeViewRenderer,
  NodeViewWrapper,
  type NodeViewProps,
} from "@tiptap/react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Plus,
  RefreshCw,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import {
  addDays,
  computePlanSignature,
  extractCheckedRecordsFromMarkdown,
  formatHours,
  generateWorkPlan,
  getTodayDateStr,
  parsePlannerConfig,
  type PlannerConfig,
  type PlannerTask,
  type PriorityLevel,
} from "../lib/workPlanner";
import { regeneratePlannerInEditor } from "../lib/plannerEditorSync";
import { serializeProseMirrorToMarkdown } from "../lib/markdownSerializer";

const PRIORITY_OPTIONS: { value: PriorityLevel; label: string }[] = [
  { value: "P0", label: "P0 紧急" },
  { value: "P1", label: "P1 高优" },
  { value: "P2", label: "P2 普通" },
  { value: "P3", label: "P3 低优" },
];

const HOURS_OPTIONS = [
  0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 10, 12, 16, 20, 24,
];

const NORMAL_HOURS_OPTIONS = [4, 5, 6, 7, 8];

/**
 * Clean single-button Deadline picker with a floating popover containing
 * quick date presets, a native calendar input, and a clear "无 Deadline（待定）" option.
 */
const DdlPickerButton: React.FC<{
  value: string;
  onChange: (nextDate: string) => void;
  compact?: boolean;
}> = ({ value, onChange, compact }) => {
  const [open, setOpen] = useState(false);
  const [popPos, setPopPos] = useState<{ left: number; top: number }>({
    left: 0,
    top: 0,
  });
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (
        popRef.current &&
        !popRef.current.contains(e.target as globalThis.Node) &&
        btnRef.current &&
        !btnRef.current.contains(e.target as globalThis.Node)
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

  const toggleOpen = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = btnRef.current?.getBoundingClientRect();
    if (rect) {
      const left = Math.min(
        Math.max(12, rect.left),
        Math.max(12, window.innerWidth - 252)
      );
      const top =
        rect.bottom + 170 > window.innerHeight
          ? Math.max(12, rect.top - 160)
          : rect.bottom + 5;
      setPopPos({ left, top });
    }
    setOpen(true);
  };

  const pick = (next: string) => {
    setOpen(false);
    onChange(next);
  };

  const today = getTodayDateStr();

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`planner-ddl-trigger ${value ? "has-date" : "no-date"} ${compact ? "compact" : ""}`}
        onClick={toggleOpen}
        title={value ? `截止日期 ${value}（点击修改或设为无 Deadline）` : "点击设置截止日期或保持无 Deadline"}
      >
        <Calendar size={12} />
        <span>{value || "无 Deadline"}</span>
      </button>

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
                onClick={() => pick(today)}
              >
                今天
              </button>
              <button
                type="button"
                className="ddl-picker-chip"
                onClick={() => pick(addDays(today, 1))}
              >
                明天
              </button>
              <button
                type="button"
                className="ddl-picker-chip"
                onClick={() => pick(addDays(today, 3))}
              >
                3天后
              </button>
              <button
                type="button"
                className="ddl-picker-chip"
                onClick={() => pick(addDays(today, 7))}
              >
                下周
              </button>
            </div>
            <input
              type="date"
              className="ddl-picker-date-input"
              value={value}
              onChange={(e) => {
                // Native calendar "清除" button yields empty string -> treat as 无 Deadline
                pick(e.target.value || "");
              }}
            />
            <button
              type="button"
              className={`ddl-picker-none-action ${!value ? "is-active" : ""}`}
              onClick={() => pick("")}
            >
              无 Deadline（待定）
            </button>
          </div>,
          document.body
        )}
    </>
  );
};

const TodoPlannerView: React.FC<NodeViewProps> = ({
  node,
  updateAttributes,
  editor,
}) => {
  const rawJson = String(node.attrs.rawJson || "{}");
  const config = useMemo(() => parsePlannerConfig(rawJson), [rawJson]);

  const [docTick, setDocTick] = useState(0);
  const [showAdHocBar, setShowAdHocBar] = useState(false);
  const [adHocTitle, setAdHocTitle] = useState("");
  const [adHocPriority, setAdHocPriority] = useState<PriorityLevel>("P0");
  const [adHocDdl, setAdHocDdl] = useState<string>(() => getTodayDateStr());
  const [adHocHours, setAdHocHours] = useState<number>(1);

  // Sync live progress when user checks/unchecks [x] boxes in the top todo list
  useEffect(() => {
    const onDocUpdate = () => setDocTick((n) => n + 1);
    editor.on("update", onDocUpdate);
    return () => {
      editor.off("update", onDocUpdate);
    };
  }, [editor]);

  // Live preview of progress, warnings, month-end Saturday prompts & sync status
  const { livePlan, isPlanSynced } = useMemo(() => {
    void docTick;
    try {
      const currentMd = serializeProseMirrorToMarkdown(editor.state.doc);
      const checked = extractCheckedRecordsFromMarkdown(currentMd);
      const plan = generateWorkPlan(config, checked);
      const currentSig = computePlanSignature(config, checked, plan.today);
      return {
        livePlan: plan,
        isPlanSynced: Boolean(config.syncedSig && config.syncedSig === currentSig),
      };
    } catch {
      return {
        livePlan: generateWorkPlan(config, []),
        isPlanSynced: false,
      };
    }
  }, [config, editor, docTick]);

  const saveConfigOnly = (next: PlannerConfig) => {
    updateAttributes({ rawJson: JSON.stringify(next, null, 2) });
  };

  const regeneratePlan = (overrideConfig?: PlannerConfig) => {
    const targetConfig = overrideConfig || config;
    regeneratePlannerInEditor(editor, targetConfig);
  };

  const handleTaskFieldLocal = <K extends keyof PlannerTask>(
    id: string,
    field: K,
    value: PlannerTask[K]
  ) => {
    const next: PlannerConfig = {
      ...config,
      tasks: config.tasks.map((t) =>
        t.id === id ? { ...t, [field]: value } : t
      ),
    };
    saveConfigOnly(next);
  };

  // Priority / DDL / inserted changes immediately sync ALL 3 sections so badges never diverge!
  const handleTaskFieldSync = <K extends keyof PlannerTask>(
    id: string,
    field: K,
    value: PlannerTask[K]
  ) => {
    const next: PlannerConfig = {
      ...config,
      tasks: config.tasks.map((t) =>
        t.id === id ? { ...t, [field]: value } : t
      ),
    };
    regeneratePlan(next);
  };

  const handleAddTask = () => {
    const id = `t-${Date.now().toString(36).slice(-5)}`;
    const next: PlannerConfig = {
      ...config,
      tasks: [
        ...config.tasks,
        {
          id,
          title: "",
          priority: "P1",
          ddl: "",
          hours: 2,
          inserted: false,
        },
      ],
    };
    saveConfigOnly(next);
  };

  const handleDeleteTask = (id: string) => {
    const next: PlannerConfig = {
      ...config,
      tasks: config.tasks.filter((t) => t.id !== id),
    };
    regeneratePlan(next);
  };

  const handleConfirmAdHoc = () => {
    const trimmed = adHocTitle.trim();
    if (!trimmed) return;
    const id = `adhoc-${Date.now().toString(36).slice(-5)}`;
    const next: PlannerConfig = {
      ...config,
      tasks: [
        {
          id,
          title: trimmed,
          priority: adHocPriority,
          ddl: adHocDdl.trim(),
          hours: adHocHours,
          inserted: true,
        },
        ...config.tasks,
      ],
    };
    setAdHocTitle("");
    setShowAdHocBar(false);
    regeneratePlan(next);
  };

  const handleSetSaturdayOverride = (satDate: string, work: boolean) => {
    const next: PlannerConfig = {
      ...config,
      satOverrides: {
        ...config.satOverrides,
        [satDate]: work,
      },
    };
    regeneratePlan(next);
  };

  const handleNormalHoursChange = (val: number) => {
    const next: PlannerConfig = {
      ...config,
      normalHours: val,
      warnHours: Math.max(val, config.warnHours),
    };
    regeneratePlan(next);
  };

  const upcomingSat = livePlan.upcomingSaturday;
  const pendingLastSats = livePlan.pendingLastSaturdays;

  return (
    <NodeViewWrapper
      className="todo-planner-board"
      contentEditable={false}
      onKeyDown={(e: React.KeyboardEvent) => e.stopPropagation()}
      onMouseDown={(e: React.MouseEvent) => e.stopPropagation()}
    >
      {/* Month-end Saturday Confirmation Banner */}
      {pendingLastSats.length > 0 && (
        <div className="planner-sat-prompt">
          <div className="planner-sat-prompt-text">
            <Calendar size={15} />
            <span>
              检测到月末周六 <strong>{pendingLastSats[0].label}</strong>
              （非法定节假日），这周六需要安排工作吗？（09:00–11:45、14:00–17:30，晚间不工作）
            </span>
          </div>
          <div className="planner-sat-prompt-actions">
            <button
              type="button"
              className="planner-btn primary sm"
              onClick={() =>
                handleSetSaturdayOverride(pendingLastSats[0].date, true)
              }
            >
              <Check size={13} />
              <span>确认：这周六工作</span>
            </button>
            <button
              type="button"
              className="planner-btn ghost sm"
              onClick={() =>
                handleSetSaturdayOverride(pendingLastSats[0].date, false)
              }
            >
              <X size={13} />
              <span>这周六休息</span>
            </button>
          </div>
        </div>
      )}

      {/* Top Control Bar */}
      <div className="planner-toolbar">
        <div className="planner-toolbar-left">
          <span className="planner-board-title">任务输入总表</span>

          <label
            className="planner-inline-setting"
            title="每日正常工时上限（超过 6h 提示加班，超过 8h 严重警告）"
          >
            <span>日常上限</span>
            <select
              className="planner-select compact"
              value={config.normalHours}
              onChange={(e) => handleNormalHoursChange(Number(e.target.value))}
            >
              {NORMAL_HOURS_OPTIONS.map((h) => (
                <option key={h} value={h}>
                  {h}h/天
                </option>
              ))}
            </select>
          </label>

          <label
            className={`planner-sat-switch ${upcomingSat.holidayName ? "is-holiday" : ""}`}
            title={
              upcomingSat.holidayName
                ? `本周六 (${upcomingSat.date}) 为法定节假日（${upcomingSat.holidayName}），默认休息`
                : `开启后将在本周六 (${upcomingSat.date}) 安排 09:00–11:45、14:00–17:30 工作（晚间不加班）`
            }
          >
            <input
              type="checkbox"
              checked={upcomingSat.enabled}
              onChange={(e) =>
                handleSetSaturdayOverride(upcomingSat.date, e.target.checked)
              }
            />
            <span>
              本周六 ({upcomingSat.date.slice(5)})
              {upcomingSat.holidayName
                ? `·${upcomingSat.holidayName}休`
                : upcomingSat.isLastSaturday
                  ? "·月末周六工作"
                  : " 工作"}
            </span>
          </label>
        </div>

        <div className="planner-toolbar-right">
          <button
            type="button"
            className="planner-btn secondary"
            onClick={handleAddTask}
          >
            <Plus size={14} />
            <span>添加任务</span>
          </button>

          <button
            type="button"
            className={`planner-btn urgent ${showAdHocBar ? "active" : ""}`}
            onClick={() => {
              setAdHocDdl(getTodayDateStr());
              setShowAdHocBar((v) => !v);
            }}
            title="插入必须立刻处理的突发任务（无视一切，排期置顶最高优先级）"
          >
            <Zap size={14} />
            <span>临时插单</span>
          </button>

          {isPlanSynced ? (
            <button
              type="button"
              className="planner-btn synced"
              onClick={() => regeneratePlan()}
              title="上方待办与日程表已与当前任务总表同步（点击可强制刷新）"
            >
              <CheckCircle2 size={14} />
              <span>计划已同步</span>
            </button>
          ) : (
            <button
              type="button"
              className="planner-btn primary pulse"
              onClick={() => regeneratePlan()}
              title="检测到任务或勾选进度有变化，点击立即更新上方待办与日程表"
            >
              <RefreshCw size={14} />
              <span>更新计划</span>
            </button>
          )}
        </div>
      </div>

      {/* Quick Ad-Hoc Task Insertion Drawer (Absolute Top Priority) */}
      {showAdHocBar && (
        <div className="planner-adhoc-bar">
          <span
            className="planner-adhoc-label"
            title="临时插单任务无视一切优先级与既有排期，立刻安排在今天最前面处理"
          >
            <Zap size={14} /> 临时插单（最高优）
          </span>
          <input
            type="text"
            className="planner-input flex-1"
            placeholder="输入必须立刻解决的突发任务..."
            value={adHocTitle}
            onChange={(e) => setAdHocTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleConfirmAdHoc();
              } else if (e.key === "Escape") {
                setShowAdHocBar(false);
              }
            }}
            autoFocus
          />
          <select
            className={`planner-select compact prio-${adHocPriority.toLowerCase()}`}
            value={adHocPriority}
            onChange={(e) => setAdHocPriority(e.target.value as PriorityLevel)}
          >
            {PRIORITY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <DdlPickerButton value={adHocDdl} onChange={setAdHocDdl} compact />
          <select
            className="planner-select compact"
            value={adHocHours}
            onChange={(e) => setAdHocHours(Number(e.target.value))}
          >
            {HOURS_OPTIONS.map((h) => (
              <option key={h} value={h}>
                {h}h
              </option>
            ))}
          </select>
          <button
            type="button"
            className="planner-btn primary sm"
            onClick={handleConfirmAdHoc}
          >
            立即插单并重排
          </button>
          <button
            type="button"
            className="planner-btn ghost sm"
            onClick={() => setShowAdHocBar(false)}
          >
            取消
          </button>
        </div>
      )}

      {/* Clean Uncluttered Interactive Dropdown Task Table */}
      <div className="planner-table-wrap">
        <table className="planner-table">
          <thead>
            <tr>
              <th style={{ width: "36%" }}>任务内容</th>
              <th style={{ width: "13%" }}>优先级</th>
              <th style={{ width: "17%" }}>截止日期 (DDL)</th>
              <th style={{ width: "11%" }}>工作量</th>
              <th style={{ width: "15%" }}>进度 / 预计完成</th>
              <th style={{ width: "8%" }}>操作</th>
            </tr>
          </thead>
          <tbody>
            {config.tasks.length === 0 ? (
              <tr>
                <td colSpan={6} className="planner-empty-row">
                  暂无任务，点击上方「+ 添加任务」或「⚡ 临时插单」开始排期。
                </td>
              </tr>
            ) : (
              config.tasks.map((task) => {
                const prog = livePlan.taskProgress[task.id];
                const isDone =
                  prog &&
                  prog.remainingHours <= 0 &&
                  task.title.trim().length > 0;
                const willOverdue = prog?.willOverdue;
                const hourList = HOURS_OPTIONS.includes(task.hours)
                  ? HOURS_OPTIONS
                  : [...HOURS_OPTIONS, task.hours].sort((a, b) => a - b);

                return (
                  <tr
                    key={task.id}
                    className={`${isDone ? "is-done" : ""} ${task.inserted ? "is-inserted" : ""}`}
                  >
                    <td>
                      <div className="planner-title-cell">
                        {task.inserted && (
                          <span
                            className="planner-insert-chip"
                            title="⚡ 临时插单（无视一切最高优先级，点击可取消）"
                            onClick={() =>
                              handleTaskFieldSync(task.id, "inserted", false)
                            }
                          >
                            ⚡插单
                          </span>
                        )}
                        <input
                          type="text"
                          className="planner-input"
                          placeholder="输入要做的事情，修改后点击「更新计划」..."
                          value={task.title}
                          onChange={(e) =>
                            handleTaskFieldLocal(task.id, "title", e.target.value)
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              regeneratePlan();
                            }
                          }}
                        />
                      </div>
                    </td>
                    <td>
                      <select
                        className={`planner-select prio-${task.priority.toLowerCase()}`}
                        value={task.priority}
                        onChange={(e) =>
                          handleTaskFieldSync(
                            task.id,
                            "priority",
                            e.target.value as PriorityLevel
                          )
                        }
                      >
                        {PRIORITY_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <DdlPickerButton
                        value={task.ddl}
                        onChange={(nextDdl) =>
                          handleTaskFieldSync(task.id, "ddl", nextDdl)
                        }
                      />
                    </td>
                    <td>
                      <select
                        className="planner-select compact"
                        value={task.hours}
                        onChange={(e) =>
                          handleTaskFieldLocal(
                            task.id,
                            "hours",
                            Number(e.target.value)
                          )
                        }
                      >
                        {hourList.map((h) => (
                          <option key={h} value={h}>
                            {h}h
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      {isDone ? (
                        <span className="planner-status done">
                          <CheckCircle2 size={13} /> 已完成
                        </span>
                      ) : willOverdue ? (
                        <span
                          className="planner-status overdue"
                          title={`预计完成日期 ${prog?.finishDate} 晚于 DDL ${task.ddl}`}
                        >
                          <AlertTriangle size={13} /> 预计超期 (
                          {prog?.finishDate?.slice(5)})
                        </span>
                      ) : prog ? (
                        <span className="planner-status active">
                          {prog.doneHours > 0
                            ? `已做 ${formatHours(prog.doneHours)} · `
                            : ""}
                          {prog.finishDate
                            ? `预计 ${prog.finishDate.slice(5)}`
                            : "待排期"}
                        </span>
                      ) : (
                        <span className="planner-status">待填写</span>
                      )}
                    </td>
                    <td>
                      <div className="planner-row-actions">
                        <button
                          type="button"
                          className={`planner-icon-btn ${task.inserted ? "active-urgent" : ""}`}
                          title={
                            task.inserted
                              ? "取消临时插单（恢复正常排期）"
                              : "设为临时插单（无视一切立刻最高优处理）"
                          }
                          onClick={() =>
                            handleTaskFieldSync(
                              task.id,
                              "inserted",
                              !task.inserted
                            )
                          }
                        >
                          <Zap size={13} />
                        </button>
                        <button
                          type="button"
                          className="planner-icon-btn danger"
                          title="删除此任务"
                          onClick={() => handleDeleteTask(task.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="planner-footer-hint">
        <span>
          核心时段：工作日 09:00–11:45、14:00–17:30；周一/二/四晚 19:00–20:30；≥1.5h 任务间自动休息 15 分钟 · 任一处修改优先级或 DDL 三区自动同步重排，未完成任务可在上方「每日待办事项」右侧点击「+ 加时」
        </span>
      </div>
    </NodeViewWrapper>
  );
};

export const TodoPlannerBlock = Node.create({
  name: "todoPlanner",
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      rawJson: {
        default: "{}",
        parseHTML: (el) => el.getAttribute("data-config") || "{}",
        renderHTML: (attrs) => ({ "data-config": attrs.rawJson }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="todo-planner"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "todo-planner" }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(TodoPlannerView, {
      stopEvent: () => true,
    });
  },
});
