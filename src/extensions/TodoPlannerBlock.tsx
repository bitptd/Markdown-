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
  computeFixedTaskHours,
  computePlanSignature,
  computeTimeRangeHours,
  diffCalendarDays,
  extractCheckedRecordsFromMarkdown,
  formatHours,
  generateWorkPlan,
  getCurrentStartMinutes,
  getNextFixedOccurrenceDate,
  getThisWeekDeadlineDate,
  getTodayDateStr,
  parsePlannerConfig,
  type FixedRecurrence,
  type FixedRoutineTask,
  type PlannerConfig,
  type PlannerTask,
  type PriorityLevel,
  type ScheduledTask,
} from "../lib/workPlanner";
import {
  regeneratePlannerInEditor,
  syncTaskCompletionEverywhere,
} from "../lib/plannerEditorSync";
import { serializeProseMirrorToMarkdown } from "../lib/markdownSerializer";

const PRIORITY_OPTIONS: { value: PriorityLevel; label: string }[] = [
  { value: "P0", label: "P0 紧急" },
  { value: "P1", label: "P1 高优" },
  { value: "P2", label: "P2 普通" },
  { value: "P3", label: "P3 低优" },
];

const RECURRENCE_OPTIONS: { value: FixedRecurrence; label: string }[] = [
  { value: "weekly-end", label: "每周五（月末周六）" },
  { value: "daily", label: "每个工作日" },
  { value: "weekly-mon", label: "每周一" },
  { value: "weekly-tue", label: "每周二" },
  { value: "weekly-wed", label: "每周三" },
  { value: "weekly-thu", label: "每周四" },
  { value: "weekly-fri", label: "每周五" },
  { value: "biweekly-mon", label: "隔周一" },
  { value: "biweekly-tue", label: "隔周二" },
  { value: "biweekly-wed", label: "隔周三" },
  { value: "biweekly-thu", label: "隔周四" },
  { value: "biweekly-fri", label: "隔周五" },
];

const HOURS_MINUTES_OPTIONS = [
  10, 15, 20, 30, 60, 90, 120, 150, 180, 210, 240, 300, 360, 420, 480, 600, 720,
  960, 1200, 1440,
];

function formatDurationOptionLabel(mins: number): string {
  return formatHours(mins / 60);
}

const NORMAL_HOURS_OPTIONS = [4, 5, 6, 7, 8];

const DdlPickerButton: React.FC<{
  value: string;
  onChange: (nextDate: string) => void;
  satOverrides?: Record<string, boolean>;
  compact?: boolean;
  hideNoneOption?: boolean;
  placeholder?: string;
}> = ({ value, onChange, satOverrides, compact, hideNoneOption, placeholder }) => {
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
        Math.max(12, window.innerWidth - 284)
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
  const thisWeekEnd = getThisWeekDeadlineDate(today, satOverrides);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`planner-ddl-trigger ${value ? "has-date" : "no-date"} ${compact ? "compact" : ""}`}
        onClick={toggleOpen}
        title={
          hideNoneOption
            ? value
              ? `安排日期 ${value}（点击修改）`
              : "点击选择日期"
            : value
              ? `截止日期 ${value}（点击修改或设为无 Deadline）`
              : "点击设置截止日期或保持无 Deadline"
        }
      >
        <Calendar size={12} />
        <span>{value || placeholder || "无 Deadline"}</span>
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
                title={`本周截止：${thisWeekEnd}`}
                onClick={() => pick(thisWeekEnd)}
              >
                本周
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
                if (hideNoneOption && !e.target.value) return;
                pick(e.target.value || "");
              }}
            />
            {!hideNoneOption && (
              <button
                type="button"
                className={`ddl-picker-none-action ${!value ? "is-active" : ""}`}
                onClick={() => pick("")}
              >
                无 Deadline（待定）
              </button>
            )}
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

  useEffect(() => {
    const onDocUpdate = () => setDocTick((n) => n + 1);
    editor.on("update", onDocUpdate);
    return () => {
      editor.off("update", onDocUpdate);
    };
  }, [editor]);

  const { livePlan, isPlanSynced } = useMemo(() => {
    void docTick;
    try {
      const currentMd = serializeProseMirrorToMarkdown(editor.state.doc);
      const checked = extractCheckedRecordsFromMarkdown(currentMd);
      const plan = generateWorkPlan(config, checked);
      const currentSig = computePlanSignature(config, checked, plan.today);
      return {
        livePlan: plan,
        isPlanSynced: Boolean(
          config.syncedSig && config.syncedSig === currentSig
        ),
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

  const handleToggleTaskComplete = (task: PlannerTask, checked: boolean) => {
    if (task.title.trim()) {
      syncTaskCompletionEverywhere(editor, task.title, checked, {
        taskId: task.id,
      });
    } else {
      handleTaskFieldLocal(task.id, "completed", checked);
    }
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
          completed: false,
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
          completed: false,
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

  // One-off Scheduled Tasks (定点任务) handlers
  const handleScheduledFieldLocal = <K extends keyof ScheduledTask>(
    id: string,
    field: K,
    value: ScheduledTask[K]
  ) => {
    const next: PlannerConfig = {
      ...config,
      scheduledTasks: (config.scheduledTasks || []).map((st) =>
        st.id === id ? { ...st, [field]: value } : st
      ),
    };
    saveConfigOnly(next);
  };

  const handleScheduledFieldSync = <K extends keyof ScheduledTask>(
    id: string,
    field: K,
    value: ScheduledTask[K]
  ) => {
    const next: PlannerConfig = {
      ...config,
      scheduledTasks: (config.scheduledTasks || []).map((st) =>
        st.id === id ? { ...st, [field]: value } : st
      ),
    };
    regeneratePlan(next);
  };

  const handleToggleScheduledComplete = (
    st: ScheduledTask,
    checked: boolean
  ) => {
    if (st.date === getTodayDateStr() && st.title.trim()) {
      syncTaskCompletionEverywhere(editor, st.title, checked, {
        scheduledTaskId: st.id,
      });
    } else {
      handleScheduledFieldSync(st.id, "completed", checked);
    }
  };

  const handleAddScheduledTask = () => {
    const id = `sc-${Date.now().toString(36).slice(-5)}`;
    const next: PlannerConfig = {
      ...config,
      scheduledTasks: [
        ...(config.scheduledTasks || []),
        {
          id,
          title: "",
          date: getTodayDateStr(),
          startTime: "14:00",
          endTime: "15:00",
          completed: false,
        },
      ],
    };
    saveConfigOnly(next);
  };

  const handleDeleteScheduledTask = (id: string) => {
    const next: PlannerConfig = {
      ...config,
      scheduledTasks: (config.scheduledTasks || []).filter(
        (st) => st.id !== id
      ),
    };
    regeneratePlan(next);
  };

  // Fixed Recurring Tasks handlers (standalone editable table, no priority)
  const handleFixedFieldLocal = <K extends keyof FixedRoutineTask>(
    id: string,
    field: K,
    value: FixedRoutineTask[K]
  ) => {
    const next: PlannerConfig = {
      ...config,
      fixedTasks: config.fixedTasks.map((f) =>
        f.id === id ? { ...f, [field]: value } : f
      ),
    };
    saveConfigOnly(next);
  };

  const handleFixedFieldSync = <K extends keyof FixedRoutineTask>(
    id: string,
    field: K,
    value: FixedRoutineTask[K]
  ) => {
    const next: PlannerConfig = {
      ...config,
      fixedTasks: config.fixedTasks.map((f) =>
        f.id === id ? { ...f, [field]: value } : f
      ),
    };
    regeneratePlan(next);
  };

  const handleAddFixedTask = () => {
    const id = `fx-${Date.now().toString(36).slice(-5)}`;
    const next: PlannerConfig = {
      ...config,
      fixedTasks: [
        ...config.fixedTasks,
        {
          id,
          enabled: true,
          title: "",
          recurrence: "weekly-fri",
          startTime: "17:00",
          endTime: "17:30",
          anchorDate: getTodayDateStr(),
        },
      ],
    };
    saveConfigOnly(next);
  };

  const handleDeleteFixedTask = (id: string) => {
    const next: PlannerConfig = {
      ...config,
      fixedTasks: config.fixedTasks.filter((f) => f.id !== id),
    };
    regeneratePlan(next);
  };

  const upcomingSat = livePlan.upcomingSaturday;
  const pendingLastSats = livePlan.pendingLastSaturdays;
  const todayStr = getTodayDateStr();
  const nowMin = getCurrentStartMinutes();

  return (
    <NodeViewWrapper
      className="todo-planner-stack"
      contentEditable={false}
      onKeyDown={(e: React.KeyboardEvent) => e.stopPropagation()}
      onMouseDown={(e: React.MouseEvent) => e.stopPropagation()}
    >
      {/* =======================================================
          CARD 1: 常规任务输入总表 (with embedded left checkbox)
         ======================================================= */}
      <div className="todo-planner-board">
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
                onChange={(e) =>
                  handleNormalHoursChange(Number(e.target.value))
                }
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
                title="上方待办与日程表已与当前任务总表同步（点击可按当前时刻刷新）"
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
              onChange={(e) =>
                setAdHocPriority(e.target.value as PriorityLevel)
              }
            >
              {PRIORITY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <DdlPickerButton
              value={adHocDdl}
              onChange={setAdHocDdl}
              satOverrides={config.satOverrides}
              compact
            />
            <select
              className="planner-select compact"
              value={Math.round(adHocHours * 60)}
              onChange={(e) => setAdHocHours(Number(e.target.value) / 60)}
            >
              {HOURS_MINUTES_OPTIONS.map((mins) => (
                <option key={mins} value={mins}>
                  {formatDurationOptionLabel(mins)}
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

        <div className="planner-table-wrap">
          <table className="planner-table">
            <thead>
              <tr>
                <th style={{ width: "37%" }}>任务内容</th>
                <th style={{ width: "13%" }}>优先级</th>
                <th style={{ width: "17%" }}>截止日期 (DDL)</th>
                <th style={{ width: "10%" }}>工作量</th>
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
                  const isDone = Boolean(
                    task.completed ||
                      (prog &&
                        prog.remainingHours <= 0 &&
                        task.title.trim().length > 0)
                  );
                  const willOverdue = !isDone && prog?.willOverdue;
                  const taskMins = Math.max(5, Math.round(task.hours * 60));
                  const minsList = HOURS_MINUTES_OPTIONS.includes(taskMins)
                    ? HOURS_MINUTES_OPTIONS
                    : [...HOURS_MINUTES_OPTIONS, taskMins].sort((a, b) => a - b);

                  return (
                    <tr
                      key={task.id}
                      className={`${isDone ? "is-done" : ""} ${task.inserted ? "is-inserted" : ""}`}
                    >
                      <td>
                        <div className="planner-title-cell">
                          <input
                            type="checkbox"
                            className="planner-task-checkbox"
                            checked={isDone}
                            title={
                              isDone
                                ? "标记为未完成（同步更新待办与日程表）"
                                : "标记为已完成（同步更新待办与日程表）"
                            }
                            onChange={(e) =>
                              handleToggleTaskComplete(task, e.target.checked)
                            }
                          />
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
                            className={`planner-input ${isDone ? "is-done-text" : ""}`}
                            placeholder="输入要做的事情，修改后点击「更新计划」..."
                            value={task.title}
                            onChange={(e) =>
                              handleTaskFieldLocal(
                                task.id,
                                "title",
                                e.target.value
                              )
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
                          satOverrides={config.satOverrides}
                          onChange={(nextDdl) =>
                            handleTaskFieldSync(task.id, "ddl", nextDdl)
                          }
                        />
                      </td>
                      <td>
                        <select
                          className="planner-select compact"
                          value={taskMins}
                          onChange={(e) =>
                            handleTaskFieldLocal(
                              task.id,
                              "hours",
                              Number(e.target.value) / 60
                            )
                          }
                        >
                          {minsList.map((mins) => (
                            <option key={mins} value={mins}>
                              {formatDurationOptionLabel(mins)}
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
            上方仅展示今日动态排期（从当前时刻起排、非必要不加班、允许跨天），勾选「是否完成」在待办事项 / 日程时间表 / 任务总表三处实时同步
          </span>
        </div>
      </div>

      {/* =======================================================
          CARD 2: 独立可编辑「⏰ 定点任务」表格 (明确指定日期与时间段)
         ======================================================= */}
      <div className="todo-planner-board scheduled-tasks-board">
        <div className="planner-toolbar">
          <div className="planner-toolbar-left">
            <span className="planner-board-title">⏰ 定点任务</span>
            <span className="planner-fixed-panel-hint">
              明确知道具体日期和时间的单次事项（如会议、评审、面试），自动预留时段并仅在当天显示
            </span>
          </div>
          <div className="planner-toolbar-right">
            <button
              type="button"
              className="planner-btn secondary"
              onClick={handleAddScheduledTask}
            >
              <Plus size={14} />
              <span>添加定点任务</span>
            </button>
          </div>
        </div>

        <div className="planner-table-wrap">
          <table className="planner-table">
            <thead>
              <tr>
                <th style={{ width: "32%" }}>任务内容</th>
                <th style={{ width: "20%" }}>指定日期</th>
                <th style={{ width: "30%" }}>指定时段</th>
                <th style={{ width: "12%" }}>状态</th>
                <th style={{ width: "6%" }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {(config.scheduledTasks || []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="planner-empty-row">
                    暂无定点任务，点击上方「+ 添加定点任务」录入明确指定日期与时间段的事项。
                  </td>
                </tr>
              ) : (
                (config.scheduledTasks || []).map((st) => {
                  const isDone = Boolean(st.completed);
                  const durH = computeTimeRangeHours(st.startTime, st.endTime);
                  const dayDiff = diffCalendarDays(todayStr, st.date);

                  return (
                    <tr key={st.id} className={isDone ? "is-done" : ""}>
                      <td>
                        <div className="planner-title-cell">
                          <input
                            type="checkbox"
                            className="planner-task-checkbox"
                            checked={isDone}
                            title={
                              isDone
                                ? "标记为未完成（当天事项将三端实时同步）"
                                : "标记为已完成（当天事项将三端实时同步）"
                            }
                            onChange={(e) =>
                              handleToggleScheduledComplete(
                                st,
                                e.target.checked
                              )
                            }
                          />
                          <input
                            type="text"
                            className={`planner-input ${isDone ? "is-done-text" : ""}`}
                            placeholder="输入确定时间的事项，回车同步计划..."
                            value={st.title}
                            onChange={(e) =>
                              handleScheduledFieldLocal(
                                st.id,
                                "title",
                                e.target.value
                              )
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
                        <DdlPickerButton
                          value={st.date}
                          satOverrides={config.satOverrides}
                          hideNoneOption
                          placeholder="选择日期"
                          onChange={(nextDate) => {
                            if (nextDate) {
                              handleScheduledFieldSync(st.id, "date", nextDate);
                            }
                          }}
                        />
                      </td>
                      <td>
                        <div className="planner-time-range-cell">
                          <input
                            type="time"
                            className="planner-time-input"
                            value={st.startTime}
                            onChange={(e) =>
                              handleScheduledFieldSync(
                                st.id,
                                "startTime",
                                e.target.value
                              )
                            }
                          />
                          <span className="planner-time-sep">–</span>
                          <input
                            type="time"
                            className="planner-time-input"
                            value={st.endTime}
                            onChange={(e) =>
                              handleScheduledFieldSync(
                                st.id,
                                "endTime",
                                e.target.value
                              )
                            }
                          />
                          <span className="planner-fixed-hours-pill">
                            {formatHours(durH)}
                          </span>
                        </div>
                      </td>
                      <td>
                        {isDone ? (
                          <span className="planner-status done">
                            <CheckCircle2 size={13} /> 已完成
                          </span>
                        ) : dayDiff === 0 ? (
                          <span className="planner-fixed-thisweek-badge">
                            今天
                          </span>
                        ) : dayDiff > 0 ? (
                          <span className="planner-fixed-next-date">
                            {dayDiff === 1 ? "明天" : `${dayDiff}天后`}
                          </span>
                        ) : (
                          <span className="planner-status overdue">已过日期</span>
                        )}
                      </td>
                      <td>
                        <div className="planner-row-actions">
                          <button
                            type="button"
                            className="planner-icon-btn danger"
                            title="删除该定点任务"
                            onClick={() => handleDeleteScheduledTask(st.id)}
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
      </div>

      {/* =======================================================
          CARD 3: 独立可编辑「📌 固定周期日程」表格 (无优先级，横向时长)
         ======================================================= */}
      <div className="todo-planner-board fixed-routines-board">
        <div className="planner-toolbar">
          <div className="planner-toolbar-left">
            <span className="planner-board-title">📌 固定周期日程</span>
            <span className="planner-fixed-panel-hint">
              必做的周期例行事项，仅在轮到当天时自动出现在上方「每日待办事项」与「每日日程时间表」
            </span>
          </div>
          <div className="planner-toolbar-right">
            <button
              type="button"
              className="planner-btn secondary"
              onClick={handleAddFixedTask}
            >
              <Plus size={14} />
              <span>添加固定日程</span>
            </button>
          </div>
        </div>

        <div className="planner-table-wrap">
          <table className="planner-table">
            <thead>
              <tr>
                <th style={{ width: "28%" }}>固定事项</th>
                <th style={{ width: "24%" }}>重复周期</th>
                <th style={{ width: "30%" }}>固定时段</th>
                <th style={{ width: "12%" }}>下次日期</th>
                <th style={{ width: "6%" }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {config.fixedTasks.length === 0 ? (
                <tr>
                  <td colSpan={5} className="planner-empty-row">
                    暂无固定周期日程，点击上方「+ 添加固定日程」创建。
                  </td>
                </tr>
              ) : (
                config.fixedTasks.map((fx) => {
                  const nextDate = getNextFixedOccurrenceDate(
                    fx,
                    todayStr,
                    nowMin,
                    config.satOverrides
                  );
                  const isTodayOcc = nextDate === todayStr;
                  const durH = computeFixedTaskHours(fx);
                  const isBiweekly = fx.recurrence.startsWith("biweekly-");

                  return (
                    <tr
                      key={fx.id}
                      className={!fx.enabled ? "is-done" : ""}
                    >
                      <td>
                        <div className="planner-title-cell">
                          <input
                            type="checkbox"
                            className="planner-task-checkbox"
                            checked={fx.enabled}
                            title={fx.enabled ? "暂停该固定日程" : "启用该固定日程"}
                            onChange={(e) =>
                              handleFixedFieldSync(
                                fx.id,
                                "enabled",
                                e.target.checked
                              )
                            }
                          />
                          <input
                            type="text"
                            className="planner-input"
                            placeholder="固定事项名称..."
                            value={fx.title}
                            onChange={(e) =>
                              handleFixedFieldLocal(
                                fx.id,
                                "title",
                                e.target.value
                              )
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
                        <div className="planner-recur-cell">
                          <select
                            className="planner-select"
                            value={fx.recurrence}
                            onChange={(e) =>
                              handleFixedFieldSync(
                                fx.id,
                                "recurrence",
                                e.target.value as FixedRecurrence
                              )
                            }
                          >
                            {RECURRENCE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          {isBiweekly && (
                            <input
                              type="date"
                              className="planner-anchor-date"
                              value={fx.anchorDate || "2026-12-22"}
                              title="隔周基准日期（上次举办日期，每 14 天循环）"
                              onChange={(e) => {
                                if (e.target.value) {
                                  handleFixedFieldSync(
                                    fx.id,
                                    "anchorDate",
                                    e.target.value
                                  );
                                }
                              }}
                            />
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="planner-time-range-cell">
                          <input
                            type="time"
                            className="planner-time-input"
                            value={fx.startTime}
                            onChange={(e) =>
                              handleFixedFieldSync(
                                fx.id,
                                "startTime",
                                e.target.value
                              )
                            }
                          />
                          <span className="planner-time-sep">–</span>
                          <input
                            type="time"
                            className="planner-time-input"
                            value={fx.endTime}
                            onChange={(e) =>
                              handleFixedFieldSync(
                                fx.id,
                                "endTime",
                                e.target.value
                              )
                            }
                          />
                          <span className="planner-fixed-hours-pill">
                            {formatHours(durH)}
                          </span>
                        </div>
                      </td>
                      <td>
                        {!fx.enabled ? (
                          <span className="planner-status">已暂停</span>
                        ) : isTodayOcc ? (
                          <span className="planner-fixed-thisweek-badge">
                            今天 ({nextDate?.slice(5)})
                          </span>
                        ) : (
                          <span className="planner-fixed-next-date">
                            {nextDate || "待定"}
                          </span>
                        )}
                      </td>
                      <td>
                        <div className="planner-row-actions">
                          <button
                            type="button"
                            className="planner-icon-btn danger"
                            title="删除该固定日程"
                            onClick={() => handleDeleteFixedTask(fx.id)}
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
