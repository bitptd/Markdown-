export type PriorityLevel = "P0" | "P1" | "P2" | "P3";

export interface PlannerTask {
  id: string;
  title: string;
  priority: PriorityLevel;
  ddl: string; // YYYY-MM-DD
  hours: number; // total estimated hours (in 0.25h steps)
  inserted?: boolean; // ad-hoc urgent insertion flag
}

export interface PlannerConfig {
  normalHours: number; // default 6
  warnHours: number; // default 8
  /** Explicit Saturday overrides: { "YYYY-MM-DD": true (work) | false (rest) } */
  satOverrides: Record<string, boolean>;
  tasks: PlannerTask[];
  /** Signature stamped when the top checklist & schedule were last synced with this config */
  syncedSig?: string;
}

export interface CheckedRecord {
  date: string; // YYYY-MM-DD
  taskId?: string;
  title: string;
  hours: number;
  rawLine: string; // original markdown line (e.g. "- [x] ...")
}

export interface PlannedTodoItem {
  taskId: string;
  title: string;
  priority: PriorityLevel;
  ddl: string;
  hours: number; // hours allocated today
  totalHours: number;
  cumulativeDoneAfter: number;
  inserted: boolean;
  isOverdue: boolean;
  isDueToday: boolean;
}

export interface ScheduleSlot {
  start: string; // HH:MM
  end: string; // HH:MM
  hours: number;
  breakMinutes?: number;
  taskId: string;
  title: string;
  priority: PriorityLevel;
  slotLabel: "核心白班" | "核心晚班" | "加班" | "严重加班" | "已完成" | "休息";
  isOvertime: boolean;
  isSevere: boolean;
}

export type DayLoadStatus = "normal" | "overtime" | "severe";

export interface PlannedDay {
  date: string; // YYYY-MM-DD
  weekday: number; // 0=Sun..6=Sat
  weekdayLabel: string;
  isToday: boolean;
  isLastSaturday: boolean;
  isSaturdayWork: boolean;
  holidayName?: string;
  completedItems: CheckedRecord[];
  todoItems: PlannedTodoItem[];
  scheduleSlots: ScheduleSlot[];
  completedHours: number;
  plannedHours: number;
  totalHours: number;
  loadStatus: DayLoadStatus;
}

export interface PendingLastSaturday {
  date: string;
  label: string;
}

export interface PlannerAlert {
  level: "danger" | "warning" | "info";
  message: string;
}

export interface WorkPlanResult {
  today: string;
  days: PlannedDay[];
  alerts: PlannerAlert[];
  pendingLastSaturdays: PendingLastSaturday[];
  upcomingSaturday: {
    date: string;
    isLastSaturday: boolean;
    holidayName?: string;
    enabled: boolean;
  };
  taskProgress: Record<
    string,
    {
      doneHours: number;
      remainingHours: number;
      finishDate: string | null;
      willOverdue: boolean;
    }
  >;
}

const PRIORITY_RANK: Record<PriorityLevel, number> = {
  P0: 0,
  P1: 1,
  P2: 2,
  P3: 3,
};

const WEEKDAY_CN = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

/**
 * China statutory holidays (2025–2027) used to automatically skip month-end Saturdays
 * that fall on statutory holidays without asking the user.
 */
const CN_HOLIDAY_MAP: Record<string, string> = {
  // 2025
  "2025-01-01": "元旦",
  "2025-01-28": "春节",
  "2025-01-29": "春节",
  "2025-01-30": "春节",
  "2025-01-31": "春节",
  "2025-02-01": "春节",
  "2025-02-02": "春节",
  "2025-02-03": "春节",
  "2025-02-04": "春节",
  "2025-04-04": "清明节",
  "2025-04-05": "清明节",
  "2025-04-06": "清明节",
  "2025-05-01": "劳动节",
  "2025-05-02": "劳动节",
  "2025-05-03": "劳动节",
  "2025-05-04": "劳动节",
  "2025-05-05": "劳动节",
  "2025-05-31": "端午节",
  "2025-06-01": "端午节",
  "2025-06-02": "端午节",
  "2025-10-01": "国庆节",
  "2025-10-02": "国庆节",
  "2025-10-03": "国庆节",
  "2025-10-04": "国庆节",
  "2025-10-05": "国庆节",
  "2025-10-06": "中秋节",
  "2025-10-07": "国庆节",
  "2025-10-08": "国庆节",
  // 2026
  "2026-01-01": "元旦",
  "2026-01-02": "元旦",
  "2026-01-03": "元旦",
  "2026-02-15": "春节",
  "2026-02-16": "春节",
  "2026-02-17": "春节",
  "2026-02-18": "春节",
  "2026-02-19": "春节",
  "2026-02-20": "春节",
  "2026-02-21": "春节",
  "2026-02-22": "春节",
  "2026-02-23": "春节",
  "2026-04-04": "清明节",
  "2026-04-05": "清明节",
  "2026-04-06": "清明节",
  "2026-05-01": "劳动节",
  "2026-05-02": "劳动节",
  "2026-05-03": "劳动节",
  "2026-05-04": "劳动节",
  "2026-05-05": "劳动节",
  "2026-06-19": "端午节",
  "2026-06-20": "端午节",
  "2026-06-21": "端午节",
  "2026-09-25": "中秋节",
  "2026-09-26": "中秋节",
  "2026-09-27": "中秋节",
  "2026-10-01": "国庆节",
  "2026-10-02": "国庆节",
  "2026-10-03": "国庆节",
  "2026-10-04": "国庆节",
  "2026-10-05": "国庆节",
  "2026-10-06": "国庆节",
  "2026-10-07": "国庆节",
  // 2027
  "2027-01-01": "元旦",
  "2027-01-02": "元旦",
  "2027-01-03": "元旦",
  "2027-02-05": "春节",
  "2027-02-06": "春节",
  "2027-02-07": "春节",
  "2027-02-08": "春节",
  "2027-02-09": "春节",
  "2027-02-10": "春节",
  "2027-02-11": "春节",
  "2027-04-03": "清明节",
  "2027-04-04": "清明节",
  "2027-04-05": "清明节",
  "2027-05-01": "劳动节",
  "2027-05-02": "劳动节",
  "2027-05-03": "劳动节",
  "2027-05-04": "劳动节",
  "2027-05-05": "劳动节",
  "2027-06-09": "端午节",
  "2027-06-10": "端午节",
  "2027-06-11": "端午节",
  "2027-09-15": "中秋节",
  "2027-09-16": "中秋节",
  "2027-09-17": "中秋节",
  "2027-10-01": "国庆节",
  "2027-10-02": "国庆节",
  "2027-10-03": "国庆节",
  "2027-10-04": "国庆节",
  "2027-10-05": "国庆节",
  "2027-10-06": "国庆节",
  "2027-10-07": "国庆节",
};

export function formatLocalDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function getTodayDateStr(): string {
  return formatLocalDate(new Date());
}

export function parseLocalDate(dateStr: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function addDays(dateStr: string, offset: number): string {
  const d = parseLocalDate(dateStr);
  d.setDate(d.getDate() + offset);
  return formatLocalDate(d);
}

export function diffCalendarDays(a: string, b: string): number {
  const da = parseLocalDate(a);
  const db = parseLocalDate(b);
  return Math.round((db.getTime() - da.getTime()) / (1000 * 60 * 60 * 24));
}

export function getWeekday(dateStr: string): number {
  return parseLocalDate(dateStr).getDay();
}

export function getChineseHoliday(dateStr: string): string | undefined {
  return CN_HOLIDAY_MAP[dateStr];
}

export function isLastSaturdayOfMonth(dateStr: string): boolean {
  const d = parseLocalDate(dateStr);
  if (d.getDay() !== 6) return false;
  const nextWeek = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7);
  return nextWeek.getMonth() !== d.getMonth();
}

export function getUpcomingSaturday(fromDateStr: string): string {
  const wd = getWeekday(fromDateStr);
  if (wd === 6) return fromDateStr;
  const delta = (6 - wd + 7) % 7;
  return addDays(fromDateStr, delta);
}

export function isWorkingDay(
  dateStr: string,
  satOverrides: Record<string, boolean>
): boolean {
  const wd = getWeekday(dateStr);
  if (wd === 0) return false; // Sunday always off
  if (wd === 6) {
    // Statutory holiday on month-end Saturday -> off unless user explicitly forces true
    if (satOverrides[dateStr] === true) return true;
    return false;
  }
  return true;
}

export function countWorkingDaysInclusive(
  startDate: string,
  endDate: string,
  satOverrides: Record<string, boolean>
): number {
  if (endDate < startDate) return 0;
  let count = 0;
  let cur = startDate;
  while (cur <= endDate) {
    if (isWorkingDay(cur, satOverrides)) count++;
    cur = addDays(cur, 1);
  }
  return count;
}

function roundQuarter(hours: number): number {
  return Math.round(hours * 4) / 4;
}

function ceilQuarter(hours: number): number {
  return Math.ceil(hours * 4 - 1e-9) / 4;
}

export function formatHours(h: number): string {
  const rounded = roundQuarter(h);
  if (Number.isInteger(rounded)) return `${rounded}h`;
  return `${Number(rounded.toFixed(2))}h`;
}

function minutesToHHMM(totalMin: number): string {
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

interface TimeWindow {
  startMin: number;
  endMin: number;
  label: "核心白班" | "核心晚班" | "加班" | "严重加班";
  isOvertime: boolean;
  isSevere: boolean;
}

/**
 * Exact working time windows for a given day:
 * - Mon–Fri: 09:00–11:45 (2.75h) + 14:00–17:30 (3.5h) = 6.25h core daytime
 * - Mon, Tue, Thu ONLY: 19:00–20:30 (1.5h) core evening
 * - Saturday (confirmed): 09:00–11:45 + 14:00–17:30 (no evening core)
 * - Overtime extends evening windows and marks severe (>8h) clearly.
 */
function buildDayTimeWindows(
  weekday: number,
  normalHours: number,
  warnHours: number
): TimeWindow[] {
  const hasCoreEvening = weekday === 1 || weekday === 2 || weekday === 4;
  const windows: TimeWindow[] = [
    {
      startMin: 9 * 60, // 09:00
      endMin: 11 * 60 + 45, // 11:45 (2.75h)
      label: "核心白班",
      isOvertime: false,
      isSevere: false,
    },
    {
      startMin: 14 * 60, // 14:00
      endMin: 17 * 60 + 30, // 17:30 (3.5h, cumulative 6.25h)
      label: "核心白班",
      isOvertime: false,
      isSevere: false,
    },
  ];

  if (hasCoreEvening) {
    windows.push({
      startMin: 19 * 60, // 19:00
      endMin: 20 * 60 + 30, // 20:30 (1.5h, cumulative 7.75h)
      label: "核心晚班",
      isOvertime: false,
      isSevere: false,
    });
    windows.push({
      startMin: 20 * 60 + 30, // 20:30
      endMin: 24 * 60, // late overtime if severe
      label: "加班",
      isOvertime: true,
      isSevere: false,
    });
  } else {
    // Wed, Fri, or confirmed Saturday: evening is NOT core
    windows.push({
      startMin: 19 * 60, // 19:00
      endMin: 24 * 60,
      label: "加班",
      isOvertime: true,
      isSevere: false,
    });
  }

  // Keep lint happy on parameters used by caller
  void normalHours;
  void warnHours;
  return windows;
}

/**
 * Map a day's completed + planned tasks onto exact clock time slots.
 */
function mapTasksToScheduleSlots(
  weekday: number,
  completedItems: CheckedRecord[],
  todoItems: PlannedTodoItem[],
  normalHours: number,
  warnHours: number
): ScheduleSlot[] {
  const windows = buildDayTimeWindows(weekday, normalHours, warnHours);
  const slots: ScheduleSlot[] = [];

  let winIdx = 0;
  let curMin = windows[0].startMin;
  let cumulativeMin = 0;
  const normalMin = Math.round(normalHours * 60);
  const warnMin = Math.round(warnHours * 60);

  const allocate = (
    item: {
      taskId: string;
      title: string;
      priority: PriorityLevel;
      hours: number;
      completed?: boolean;
    }
  ) => {
    let leftMin = Math.round(item.hours * 60);
    while (leftMin > 0 && winIdx < windows.length) {
      const win = windows[winIdx];
      if (curMin < win.startMin) curMin = win.startMin;
      const avail = win.endMin - curMin;
      if (avail <= 0) {
        winIdx++;
        if (winIdx < windows.length) curMin = windows[winIdx].startMin;
        continue;
      }

      const take = Math.min(leftMin, avail);
      const nextCum = cumulativeMin + take;

      let slotLabel: ScheduleSlot["slotLabel"] = item.completed
        ? "已完成"
        : win.label;
      let isOvertime = win.isOvertime;
      let isSevere = false;

      if (!item.completed) {
        if (nextCum > warnMin) {
          isOvertime = true;
          isSevere = true;
          slotLabel = "严重加班";
        } else if (nextCum > normalMin) {
          isOvertime = true;
          if (win.label === "核心晚班") {
            slotLabel = "核心晚班";
          } else if (win.label === "核心白班") {
            slotLabel = "核心白班";
          } else {
            slotLabel = "加班";
          }
        }
      }

      slots.push({
        start: minutesToHHMM(curMin),
        end: minutesToHHMM(curMin + take),
        hours: roundQuarter(take / 60),
        taskId: item.taskId,
        title: item.title,
        priority: item.priority,
        slotLabel,
        isOvertime,
        isSevere,
      });

      curMin += take;
      cumulativeMin = nextCum;
      leftMin -= take;

      if (curMin >= win.endMin) {
        winIdx++;
        if (winIdx < windows.length) curMin = windows[winIdx].startMin;
      }
    }
  };

  const allItems: {
    taskId: string;
    title: string;
    priority: PriorityLevel;
    hours: number;
    completed?: boolean;
  }[] = [
    ...completedItems
      .filter((c) => c.hours > 0)
      .map((c) => ({
        taskId: c.taskId || "",
        title: c.title,
        priority: "P2" as PriorityLevel,
        hours: c.hours,
        completed: true,
      })),
    ...todoItems
      .filter((t) => t.hours > 0)
      .map((t) => ({
        taskId: t.taskId,
        title: t.title,
        priority: t.priority,
        hours: t.hours,
        completed: false,
      })),
  ];

  for (let i = 0; i < allItems.length; i++) {
    const item = allItems[i];
    allocate(item);

    // Insert a 15-minute break between tasks when this task >= 1.5h and another task follows
    const hasNextTask = i < allItems.length - 1;
    if (hasNextTask && item.hours >= 1.5 && winIdx < windows.length) {
      const win = windows[winIdx];
      // Only add break if we are mid-window (lunch/dinner gaps between windows already provide rest)
      if (curMin > win.startMin && curMin < win.endMin) {
        const breakMin = Math.min(15, win.endMin - curMin);
        if (breakMin > 0) {
          slots.push({
            start: minutesToHHMM(curMin),
            end: minutesToHHMM(curMin + breakMin),
            hours: 0,
            breakMinutes: breakMin,
            taskId: "",
            title: "☕ 休息放松",
            priority: "P3",
            slotLabel: "休息",
            isOvertime: false,
            isSevere: false,
          });
          curMin += breakMin;
          if (curMin >= win.endMin) {
            winIdx++;
            if (winIdx < windows.length) curMin = windows[winIdx].startMin;
          }
        }
      }
    }
  }

  return slots;
}

const MAX_PHYSICAL_HOURS_PER_DAY = 11; // hard ceiling per day; anything above spills to next day & flags overdue

/**
 * Core Work Planning Engine:
 * 1. Overdue prevention STRICTLY outranks priority (even P3 about to miss DDL runs before safe P0).
 * 2. Upfront feasibility check warns immediately if any task is already overdue or doomed to miss DDL.
 * 3. Daily target = 6h normal -> dynamically scales up to 6–8h (overtime warning) -> >8h (severe warning) ONLY when needed to prevent overdue.
 * 4. Preserves all checked [x] items and subtracts their completed hours before planning remaining work.
 * 5. Handles ad-hoc urgent insertions (inserted=true) by prioritizing them into today while protecting overdue tasks.
 * 6. Weekends off by default, upcoming Saturday toggle, and automatic month-end Saturday detection skipping Chinese statutory holidays.
 */
export function generateWorkPlan(
  config: PlannerConfig,
  checkedRecords: CheckedRecord[],
  todayOverride?: string
): WorkPlanResult {
  const today = todayOverride || getTodayDateStr();
  const normalHours = Math.max(1, Number(config.normalHours) || 6);
  const warnHours = Math.max(normalHours, Number(config.warnHours) || 8);
  const satOverrides = config.satOverrides || {};

  // Aggregate already-checked hours per task & per date
  const doneByTaskId = new Map<string, number>();
  const doneByTitle = new Map<string, number>();
  const checkedByDate = new Map<string, CheckedRecord[]>();

  for (const rec of checkedRecords) {
    const list = checkedByDate.get(rec.date) || [];
    list.push(rec);
    checkedByDate.set(rec.date, list);

    if (rec.taskId) {
      doneByTaskId.set(
        rec.taskId,
        roundQuarter((doneByTaskId.get(rec.taskId) || 0) + rec.hours)
      );
    } else if (rec.title) {
      doneByTitle.set(
        rec.title.trim(),
        roundQuarter((doneByTitle.get(rec.title.trim()) || 0) + rec.hours)
      );
    }
  }

  interface WorkingTask extends PlannerTask {
    doneHours: number;
    remaining: number;
    finishDate: string | null;
  }

  const workingTasks: WorkingTask[] = config.tasks
    .filter((t) => t.title.trim().length > 0 && t.hours > 0)
    .map((t) => {
      const done = roundQuarter(
        (doneByTaskId.get(t.id) || 0) +
          (doneByTaskId.has(t.id) ? 0 : doneByTitle.get(t.title.trim()) || 0)
      );
      const remaining = Math.max(0, roundQuarter(t.hours - done));
      return {
        ...t,
        hours: roundQuarter(t.hours),
        doneHours: Math.min(roundQuarter(t.hours), done),
        remaining,
        finishDate: remaining <= 0 ? today : null,
      };
    });

  const alerts: PlannerAlert[] = [];

  // 1. Upfront Feasibility & Doomed-to-Overdue Check
  const activeInitial = workingTasks.filter((t) => t.remaining > 0);
  const alreadyOverdue = activeInitial.filter((t) => t.ddl && t.ddl < today);
  if (alreadyOverdue.length > 0) {
    alerts.push({
      level: "danger",
      message: `**已逾期任务（共 ${alreadyOverdue.length} 项）**：${alreadyOverdue
        .map((t) => `「${t.title}」(DDL ${t.ddl}, 剩 ${formatHours(t.remaining)})`)
        .join("、")}，已强制置顶最优先安排！`,
    });
  }

  const uniqueDdls = Array.from(
    new Set(activeInitial.map((t) => t.ddl).filter((d) => d && d >= today))
  ).sort();

  const alreadyDoneToday = roundQuarter(
    (checkedByDate.get(today) || []).reduce((s, r) => s + r.hours, 0)
  );

  let worstFeasibilityLevel: "none" | "overtime" | "severe" | "doomed" = "none";
  let worstFeasibilityMsg = "";

  for (const ddl of uniqueDdls) {
    const cumNeed = roundQuarter(
      activeInitial
        .filter((t) => t.ddl && t.ddl <= ddl)
        .reduce((s, t) => s + t.remaining, 0)
    );
    const workDays = countWorkingDaysInclusive(today, ddl, satOverrides);
    const todayIsWork = isWorkingDay(today, satOverrides);

    const normalCap = Math.max(
      0,
      workDays * normalHours - (todayIsWork ? alreadyDoneToday : 0)
    );
    const warnCap = Math.max(
      0,
      workDays * warnHours - (todayIsWork ? alreadyDoneToday : 0)
    );
    const hardCap = Math.max(
      0,
      workDays * MAX_PHYSICAL_HOURS_PER_DAY -
        (todayIsWork ? alreadyDoneToday : 0)
    );

    if (workDays === 0 || cumNeed > hardCap) {
      const gap = roundQuarter(cumNeed - hardCap);
      worstFeasibilityLevel = "doomed";
      worstFeasibilityMsg =
        workDays === 0
          ? `**注定逾期预警**：截至 \`${ddl}\` 仍有 ${formatHours(cumNeed)} 任务待完成，但期间无可用工作日（可检查是否开启周六工作或调整 DDL）。`
          : `**注定逾期预警**：截至 \`${ddl}\` 累计需 ${formatHours(cumNeed)}，即使按每天 ${MAX_PHYSICAL_HOURS_PER_DAY}h 极限加班也仅有 ${formatHours(hardCap)}（缺口 ${formatHours(gap)}），最开始即注定会有任务逾期，建议尽早沟通延期或削减工作量！`;
      break;
    } else if (cumNeed > warnCap && worstFeasibilityLevel !== "severe") {
      worstFeasibilityLevel = "severe";
      worstFeasibilityMsg = `**严重加班警告**：截至 \`${ddl}\` 累计需 ${formatHours(cumNeed)}，超出每日 ${warnHours}h 警戒线总量（${formatHours(warnCap)}），将触发每日 >${warnHours}h 的严重加班安排以保住不逾期！`;
    } else if (cumNeed > normalCap && worstFeasibilityLevel === "none") {
      worstFeasibilityLevel = "overtime";
      worstFeasibilityMsg = `**加班提示**：截至 \`${ddl}\` 累计需 ${formatHours(cumNeed)}，超出每日 ${normalHours}h 正常总量（${formatHours(normalCap)}），将在 ${normalHours}h–${warnHours}h 区间自动安排加班以保证所有任务不逾期。`;
    }
  }

  if (worstFeasibilityLevel === "doomed" || worstFeasibilityLevel === "severe") {
    alerts.push({ level: "danger", message: worstFeasibilityMsg });
  } else if (worstFeasibilityLevel === "overtime") {
    alerts.push({ level: "warning", message: worstFeasibilityMsg });
  }

  // 2. Day-by-Day Allocation (EDF Overdue Protection > Priority)
  const days: PlannedDay[] = [];
  let cursorDate = today;
  const maxDaysSpan = 180;
  let iter = 0;

  // Include any past dates that have checked items so history isn't lost
  const pastCheckedDates = Array.from(checkedByDate.keys())
    .filter((d) => d < today)
    .sort();
  for (const pd of pastCheckedDates) {
    const items = checkedByDate.get(pd) || [];
    const wd = getWeekday(pd);
    const doneH = roundQuarter(items.reduce((s, r) => s + r.hours, 0));
    days.push({
      date: pd,
      weekday: wd,
      weekdayLabel: WEEKDAY_CN[wd],
      isToday: false,
      isLastSaturday: isLastSaturdayOfMonth(pd),
      isSaturdayWork: wd === 6,
      holidayName: getChineseHoliday(pd),
      completedItems: items,
      todoItems: [],
      scheduleSlots: [],
      completedHours: doneH,
      plannedHours: 0,
      totalHours: doneH,
      loadStatus: "normal",
    });
  }

  // Track if we need to schedule remaining tasks
  while (
    workingTasks.some((t) => t.remaining > 0) &&
    iter < maxDaysSpan
  ) {
    iter++;
    const dayDate = cursorDate;
    cursorDate = addDays(cursorDate, 1);

    const wd = getWeekday(dayDate);
    const working = isWorkingDay(dayDate, satOverrides);
    const dayChecked = checkedByDate.get(dayDate) || [];
    const doneH = roundQuarter(dayChecked.reduce((s, r) => s + r.hours, 0));

    if (!working) {
      // Keep non-working day only if it already had checked records
      if (dayChecked.length > 0) {
        days.push({
          date: dayDate,
          weekday: wd,
          weekdayLabel: WEEKDAY_CN[wd],
          isToday: dayDate === today,
          isLastSaturday: isLastSaturdayOfMonth(dayDate),
          isSaturdayWork: false,
          holidayName: getChineseHoliday(dayDate),
          completedItems: dayChecked,
          todoItems: [],
          scheduleSlots: [],
          completedHours: doneH,
          plannedHours: 0,
          totalHours: doneH,
          loadStatus: "normal",
        });
      }
      continue;
    }

    const remainingList = workingTasks.filter((t) => t.remaining > 0);
    if (remainingList.length === 0) break;

    // Determine daily target hours (normal 6h, scaling up ONLY when needed to prevent overdue or handle immediate ad-hoc insertions)
    const dueNowHours = roundQuarter(
      remainingList
        .filter((t) => t.inserted || (t.ddl && t.ddl <= dayDate))
        .reduce((s, t) => s + t.remaining, 0)
    );

    const futureDdls = Array.from(
      new Set(remainingList.map((t) => t.ddl).filter((d) => d && d >= dayDate))
    ).sort();

    let requiredTotalToday = normalHours;
    if (dueNowHours + doneH > requiredTotalToday) {
      requiredTotalToday = dueNowHours + doneH;
    }

    // Check lookahead pace for every future deadline
    for (const ddl of futureDdls) {
      const cumNeed = roundQuarter(
        remainingList
          .filter((t) => t.ddl && t.ddl <= ddl)
          .reduce((s, t) => s + t.remaining, 0)
      );
      const wDays = countWorkingDaysInclusive(dayDate, ddl, satOverrides);
      if (wDays > 0) {
        const paceNeeded = ceilQuarter((cumNeed + doneH) / wDays);
        if (paceNeeded > requiredTotalToday) {
          requiredTotalToday = paceNeeded;
        }
      }
    }

    // Cap at physical max per day so excess spills cleanly to next day
    const cappedTotalToday = Math.min(
      MAX_PHYSICAL_HOURS_PER_DAY,
      roundQuarter(requiredTotalToday)
    );
    let slotLeft = Math.max(0, roundQuarter(cappedTotalToday - doneH));

    // Also compute cumulative normal-capacity pressure AFTER today:
    // Any deadline D where total remaining for ddl <= D exceeds futureNormalCap(dayDate+1 .. D)
    // MUST make progress today (deficit > 0) -> strictly outranks safe higher-priority tasks!
    const nextDay = addDays(dayDate, 1);
    const criticalCutoffDdls = new Map<string, number>();
    for (const ddl of futureDdls) {
      const cumNeed = roundQuarter(
        remainingList
          .filter((t) => t.ddl && t.ddl <= ddl)
          .reduce((s, t) => s + t.remaining, 0)
      );
      const futureCap =
        countWorkingDaysInclusive(nextDay, ddl, satOverrides) * normalHours;
      if (cumNeed > futureCap) {
        criticalCutoffDdls.set(ddl, roundQuarter(cumNeed - futureCap));
      }
    }

    const earliestCriticalDdl = Array.from(criticalCutoffDdls.keys()).sort()[0];

    const todoItems: PlannedTodoItem[] = [];

    const pickNextTask = (availHours: number): WorkingTask | null => {
      const pool = workingTasks.filter((t) => t.remaining > 0);
      if (pool.length === 0) return null;

      // Recompute live remaining critical deficit so once urgent cohort is safe,
      // remaining daily budget flows to highest priority (or inserted urgent) tasks!
      let activeCriticalDdl: string | null = null;
      if (earliestCriticalDdl) {
        for (const ddl of futureDdls) {
          const cumNeedNow = roundQuarter(
            pool
              .filter((t) => t.ddl && t.ddl <= ddl)
              .reduce((s, t) => s + t.remaining, 0)
          );
          const futureCap =
            countWorkingDaysInclusive(nextDay, ddl, satOverrides) * normalHours;
          if (cumNeedNow > futureCap) {
            activeCriticalDdl = ddl;
            break;
          }
        }
      }

      const scored = pool.map((t) => {
        // Tier -1: ⚡ 临时插单 (Ad-hoc urgent insertion) — ABSOLUTE HIGHEST PRIORITY, overrides everything!
        // Tier 0: Already overdue (ddl < dayDate)
        // Tier 1: Due today (ddl === dayDate)
        // Tier 2: Must progress today to avoid future overdue (ddl <= activeCriticalDdl)
        // Tier 3: Safe tasks (Priority > DDL > clean fit)
        let tier = 3;
        if (t.inserted) {
          tier = -1;
        } else if (t.ddl && t.ddl < dayDate) {
          tier = 0;
        } else if (t.ddl && t.ddl === dayDate) {
          tier = 1;
        } else if (activeCriticalDdl && t.ddl && t.ddl <= activeCriticalDdl) {
          tier = 2;
        }

        const cleanFit =
          tier === 3 && t.remaining <= availHours && availHours < normalHours
            ? 0
            : 1;

        return { t, tier, cleanFit };
      });

      scored.sort((a, b) => {
        if (a.tier !== b.tier) return a.tier - b.tier;
        if (a.tier === -1) {
          // Multiple ad-hoc insertions: priority -> earliest DDL -> smaller remaining
          if (PRIORITY_RANK[a.t.priority] !== PRIORITY_RANK[b.t.priority]) {
            return PRIORITY_RANK[a.t.priority] - PRIORITY_RANK[b.t.priority];
          }
          if (a.t.ddl !== b.t.ddl) {
            if (!a.t.ddl) return 1;
            if (!b.t.ddl) return -1;
            return a.t.ddl.localeCompare(b.t.ddl);
          }
          return a.t.remaining - b.t.remaining;
        }
        if (a.tier <= 2) {
          // Overdue-critical tiers: Earliest DDL strictly FIRST!
          if (a.t.ddl !== b.t.ddl) return a.t.ddl.localeCompare(b.t.ddl);
          if (PRIORITY_RANK[a.t.priority] !== PRIORITY_RANK[b.t.priority]) {
            return PRIORITY_RANK[a.t.priority] - PRIORITY_RANK[b.t.priority];
          }
          return a.t.remaining - b.t.remaining;
        }

        // Tier 3 (safely non-overdue): Priority -> DDL -> clean-fit
        if (PRIORITY_RANK[a.t.priority] !== PRIORITY_RANK[b.t.priority]) {
          return PRIORITY_RANK[a.t.priority] - PRIORITY_RANK[b.t.priority];
        }
        if (a.t.ddl !== b.t.ddl) {
          if (!a.t.ddl) return 1;
          if (!b.t.ddl) return -1;
          return a.t.ddl.localeCompare(b.t.ddl);
        }
        if (a.cleanFit !== b.cleanFit) return a.cleanFit - b.cleanFit;
        return a.t.remaining - b.t.remaining;
      });

      return scored[0].t;
    };

    while (slotLeft > 0) {
      const next = pickNextTask(slotLeft);
      if (!next) break;
      const take = roundQuarter(Math.min(next.remaining, slotLeft));
      if (take <= 0) break;

      next.remaining = roundQuarter(next.remaining - take);
      next.doneHours = roundQuarter(next.doneHours + take);
      if (next.remaining <= 0) {
        next.finishDate = dayDate;
      }

      // Merge if same task already added to today's list
      const existingItem = todoItems.find((x) => x.taskId === next.id);
      if (existingItem) {
        existingItem.hours = roundQuarter(existingItem.hours + take);
        existingItem.cumulativeDoneAfter = next.doneHours;
      } else {
        todoItems.push({
          taskId: next.id,
          title: next.title,
          priority: next.priority,
          ddl: next.ddl,
          hours: take,
          totalHours: next.hours,
          cumulativeDoneAfter: next.doneHours,
          inserted: Boolean(next.inserted),
          isOverdue: Boolean(next.ddl && dayDate > next.ddl),
          isDueToday: Boolean(next.ddl && dayDate === next.ddl),
        });
      }

      slotLeft = roundQuarter(slotLeft - take);
    }

    const plannedH = roundQuarter(todoItems.reduce((s, i) => s + i.hours, 0));
    const totalH = roundQuarter(doneH + plannedH);
    const loadStatus: DayLoadStatus =
      totalH > warnHours
        ? "severe"
        : totalH > normalHours
          ? "overtime"
          : "normal";

    const scheduleSlots = mapTasksToScheduleSlots(
      wd,
      dayChecked,
      todoItems,
      normalHours,
      warnHours
    );

    days.push({
      date: dayDate,
      weekday: wd,
      weekdayLabel: WEEKDAY_CN[wd],
      isToday: dayDate === today,
      isLastSaturday: isLastSaturdayOfMonth(dayDate),
      isSaturdayWork: wd === 6,
      holidayName: getChineseHoliday(dayDate),
      completedItems: dayChecked,
      todoItems,
      scheduleSlots,
      completedHours: doneH,
      plannedHours: plannedH,
      totalHours: totalH,
      loadStatus,
    });
  }

  // Ensure any date >= today that had checked [x] items isn't dropped when all tasks finish
  const scheduledDateSet = new Set(days.map((d) => d.date));
  const extraCheckedDates = Array.from(checkedByDate.keys())
    .filter((d) => d >= today && !scheduledDateSet.has(d))
    .sort();
  for (const ed of extraCheckedDates) {
    const items = checkedByDate.get(ed) || [];
    const wd = getWeekday(ed);
    const doneH = roundQuarter(items.reduce((s, r) => s + r.hours, 0));
    days.push({
      date: ed,
      weekday: wd,
      weekdayLabel: WEEKDAY_CN[wd],
      isToday: ed === today,
      isLastSaturday: isLastSaturdayOfMonth(ed),
      isSaturdayWork: wd === 6 && satOverrides[ed] === true,
      holidayName: getChineseHoliday(ed),
      completedItems: items,
      todoItems: [],
      scheduleSlots: mapTasksToScheduleSlots(wd, items, [], normalHours, warnHours),
      completedHours: doneH,
      plannedHours: 0,
      totalHours: doneH,
      loadStatus:
        doneH > warnHours ? "severe" : doneH > normalHours ? "overtime" : "normal",
    });
  }
  days.sort((a, b) => a.date.localeCompare(b.date));

  // 3. Detect any tasks that ended up finishing after their DDL
  const overdueFinished = workingTasks.filter(
    (t) => t.ddl && t.finishDate && t.finishDate > t.ddl
  );
  if (overdueFinished.length > 0 && worstFeasibilityLevel !== "doomed") {
    alerts.push({
      level: "danger",
      message: `**排期逾期警告**：以下任务预计将晚于截止日期完成：${overdueFinished
        .map(
          (t) =>
            `「${t.title}」(DDL ${t.ddl} → 预计 ${t.finishDate} 完成)`
        )
        .join("、")}。`,
    });
  }

  // 4. Detect upcoming month-end Saturdays (within next 35 days or planning horizon)
  const horizonEnd =
    days.length > 0
      ? days[days.length - 1].date > addDays(today, 35)
        ? days[days.length - 1].date
        : addDays(today, 35)
      : addDays(today, 35);

  const pendingLastSaturdays: PendingLastSaturday[] = [];
  let scan = today;
  while (scan <= horizonEnd) {
    if (isLastSaturdayOfMonth(scan)) {
      const holiday = getChineseHoliday(scan);
      if (!holiday && satOverrides[scan] === undefined) {
        pendingLastSaturdays.push({
          date: scan,
          label: `${scan}（${Number(scan.slice(5, 7))}月月末周六）`,
        });
      }
    }
    scan = addDays(scan, 1);
  }

  const upcomingSatDate = getUpcomingSaturday(today);
  const upcomingSatHoliday = getChineseHoliday(upcomingSatDate);
  const upcomingSaturday = {
    date: upcomingSatDate,
    isLastSaturday: isLastSaturdayOfMonth(upcomingSatDate),
    holidayName: upcomingSatHoliday,
    enabled: satOverrides[upcomingSatDate] === true,
  };

  if (pendingLastSaturdays.length > 0) {
    const first = pendingLastSaturdays[0];
    alerts.push({
      level: "info",
      message: `检测到月末周六 **${first.label}**（非法定节假日），请在下方任务总表顶部确认「这周六工作」或「休息」（工作时段：09:00–11:45、14:00–17:30，晚间不工作）。`,
    });
  }

  const taskProgress: WorkPlanResult["taskProgress"] = {};
  for (const t of workingTasks) {
    const origDone = roundQuarter(
      (doneByTaskId.get(t.id) || 0) +
        (doneByTaskId.has(t.id) ? 0 : doneByTitle.get(t.title.trim()) || 0)
    );
    taskProgress[t.id] = {
      doneHours: Math.min(t.hours, origDone),
      remainingHours: Math.max(0, roundQuarter(t.hours - origDone)),
      finishDate: t.finishDate,
      willOverdue: Boolean(t.ddl && t.finishDate && t.finishDate > t.ddl),
    };
  }

  return {
    today,
    days,
    alerts,
    pendingLastSaturdays,
    upcomingSaturday,
    taskProgress,
  };
}

// ============================================================================
// Markdown Serialization & Round-Trip Extraction Helpers (Zero HTML Comments!)
// ============================================================================

const HEADING_TODO = "## 每日待办事项";
const HEADING_SCHEDULE = "## 每日日程时间表";
const HEADING_TABLE = "## 任务总表";

/**
 * Extract already checked [x] todo items from the existing Markdown document
 * so re-planning preserves completed work and deducts completed hours.
 */
export function extractCheckedRecordsFromMarkdown(
  markdown: string
): CheckedRecord[] {
  const todoStart = markdown.indexOf(HEADING_TODO);
  const schedStart = markdown.indexOf(HEADING_SCHEDULE);
  const section =
    todoStart !== -1 && schedStart !== -1 && schedStart > todoStart
      ? markdown.slice(todoStart + HEADING_TODO.length, schedStart)
      : markdown;

  const lines = section.split(/\r?\n/);
  const records: CheckedRecord[] = [];
  let currentDate = getTodayDateStr();

  for (const raw of lines) {
    const headingMatch = /^#{2,4}\s+(\d{4}-\d{2}-\d{2})\b/.exec(raw.trim());
    if (headingMatch) {
      currentDate = headingMatch[1];
      continue;
    }

    const checkedMatch = /^-\s+\[[xX]\]\s+(.+)$/.exec(raw.trim());
    if (!checkedMatch) continue;

    const body = checkedMatch[1];
    let hours = 0;
    const todayHrMatch = /[（(]\s*今日\s*([0-9]+(?:\.[0-9]+)?)h/.exec(body);
    if (todayHrMatch) {
      hours = Number(todayHrMatch[1]) || 0;
    } else {
      const simpleHrMatch = /[（(]\s*([0-9]+(?:\.[0-9]+)?)h\s*[）)]/.exec(body);
      if (simpleHrMatch) {
        hours = Number(simpleHrMatch[1]) || 0;
      }
    }

    // Prefer bolded task title **...** generated by the planner
    const boldTitleMatch = /\*\*([^*]+)\*\*/.exec(body);
    const cleanTitle = boldTitleMatch
      ? boldTitleMatch[1].trim()
      : body
          .replace(/<!--[\s\S]*?-->/g, "")
          .replace(/\[P[0-3]\]/gi, "")
          .replace(/@ddl\(\d{4}-\d{2}-\d{2}\)/gi, "")
          .replace(/⚡\s*临时插单/g, "")
          .replace(/[（(][^）)]*h[^）)]*[）)]/g, "")
          .replace(/`无DDL`/g, "")
          .replace(/⚠️[^\s]*/g, "")
          .replace(/🚨[^\s]*/g, "")
          .replace(/🔥[^\s]*/g, "")
          .trim();

    records.push({
      date: currentDate,
      title: cleanTitle,
      hours: roundQuarter(hours),
      rawLine: raw.trim(),
    });
  }

  return records;
}

function renderAlertsMarkdown(plan: WorkPlanResult): string {
  if (plan.alerts.length === 0) {
    return `> [!TIP] 排期状态正常\n> 所有未完成任务均可在每日正常工时内按期完成，无逾期风险。`;
  }

  return plan.alerts
    .map((a) => {
      const kind =
        a.level === "danger"
          ? "CAUTION"
          : a.level === "warning"
            ? "WARNING"
            : "NOTE";
      const title =
        a.level === "danger"
          ? "紧急提醒"
          : a.level === "warning"
            ? "加班提示"
            : "日程确认";
      return `> [!${kind}] ${title}\n> ${a.message}`;
    })
    .join("\n\n");
}

function formatDayHeadingTag(day: PlannedDay): string {
  const tags: string[] = [day.weekdayLabel];
  if (day.isToday) tags.push("今天");
  if (day.isLastSaturday && day.isSaturdayWork) tags.push("月末周六·工作");
  else if (day.isSaturdayWork) tags.push("周六·加班工作");
  if (day.holidayName) tags.push(day.holidayName);
  return tags.join(" · ");
}

function formatLoadBadge(day: PlannedDay, config: PlannerConfig): string {
  if (day.loadStatus === "severe") {
    return `🚨 严重警告 ${formatHours(day.totalHours)}（已超 ${config.warnHours}h 警戒线，需加班）`;
  }
  if (day.loadStatus === "overtime") {
    return `⚠️ 加班提示 ${formatHours(day.totalHours)}（超 ${config.normalHours}h 正常工时，${config.warnHours}h 内）`;
  }
  return `✅ 正常 ${formatHours(day.totalHours)}`;
}

function renderTodoSectionMarkdown(
  plan: WorkPlanResult,
  config: PlannerConfig
): string {
  if (plan.days.length === 0) {
    return `_当前所有任务已完成 🎉，可在下方「任务总表」添加新任务后点击「生成 / 更新每日计划」。_`;
  }

  const blocks: string[] = [];

  for (const day of plan.days) {
    if (day.completedItems.length === 0 && day.todoItems.length === 0) {
      continue;
    }
    const header = `### ${day.date}（${formatDayHeadingTag(day)}） · ${formatLoadBadge(day, config)}`;
    const lines: string[] = [];

    for (const c of day.completedItems) {
      lines.push(c.rawLine);
    }

    for (const item of day.todoItems) {
      const insertTag = item.inserted ? "⚡临时插单 " : "";
      const progressText =
        item.hours < item.totalHours
          ? `今日 ${formatHours(item.hours)} / 累计 ${formatHours(item.cumulativeDoneAfter)} / 共 ${formatHours(item.totalHours)}`
          : `${formatHours(item.hours)}`;
      const statusTag = item.isOverdue
        ? " 🚨预计逾期"
        : item.isDueToday
          ? " 🔥今日截止"
          : "";
      const ddlTag = item.ddl ? ` @ddl(${item.ddl})` : " `无DDL`";
      lines.push(
        `- [ ] [${item.priority}] ${insertTag}**${item.title}**（${progressText}）${ddlTag}${statusTag}`
      );
    }

    blocks.push(`${header}\n\n${lines.join("\n")}`);
  }

  return blocks.join("\n\n");
}

function renderScheduleSectionMarkdown(
  plan: WorkPlanResult,
  config: PlannerConfig
): string {
  const scheduledDays = plan.days.filter((d) => d.scheduleSlots.length > 0);
  if (scheduledDays.length === 0) {
    return `_暂无待排程的任务时间段。_`;
  }

  const blocks: string[] = [];

  for (const day of scheduledDays) {
    const header = `### ${day.date}（${formatDayHeadingTag(day)}） · 共 ${formatHours(day.totalHours)}`;
    const rows = day.scheduleSlots.map((slot) => {
      if (slot.slotLabel === "休息") {
        const mins = slot.breakMinutes || 15;
        return `| ${slot.start}–${slot.end} | ${mins}分钟 | ${slot.title} | - | 任务间休息 |`;
      }
      const note =
        slot.slotLabel === "严重加班"
          ? "🚨 严重加班（>8h）"
          : slot.slotLabel === "加班"
            ? "⚠️ 加班时段"
            : slot.slotLabel === "已完成"
              ? "✅ 已完成"
              : slot.slotLabel;
      const prio = slot.slotLabel === "已完成" ? "-" : `[${slot.priority}]`;
      return `| ${slot.start}–${slot.end} | ${formatHours(slot.hours)} | ${slot.title} | ${prio} | ${note} |`;
    });

    const warnLine =
      day.loadStatus === "severe"
        ? `\n\n> [!CAUTION] 当日超负荷提醒\n> 今日排期合计 **${formatHours(day.totalHours)}**，已超过 **${config.warnHours}h** 严重警戒线，晚间已安排加班时段，建议评估是否调整截止日期或寻求协助。`
        : day.loadStatus === "overtime"
          ? `\n\n> [!WARNING] 当日加班提醒\n> 今日排期合计 **${formatHours(day.totalHours)}**，超出 **${config.normalHours}h** 正常工时（在 ${config.warnHours}h 内），已自动启用晚间时段以保证任务不逾期。`
          : "";

    blocks.push(
      `${header}\n\n| 时间段 | 时长 | 任务内容 | 优先级 | 时段说明 |\n| :---: | :---: | :--- | :---: | :---: |\n${rows.join("\n")}${warnLine}`
    );
  }

  return blocks.join("\n\n");
}

export function computePlanSignature(
  config: PlannerConfig,
  checkedRecords: CheckedRecord[],
  todayOverride?: string
): string {
  const today = todayOverride || getTodayDateStr();
  const normSat = Object.keys(config.satOverrides || {})
    .sort()
    .map((k) => [k, Boolean(config.satOverrides[k])]);
  const normTasks = (config.tasks || [])
    .filter((t) => t.title.trim().length > 0 && t.hours > 0)
    .map((t) => [
      t.id,
      t.title.trim(),
      t.priority,
      (t.ddl || "").trim(),
      roundQuarter(t.hours),
      Boolean(t.inserted),
    ]);
  const normChecked = checkedRecords
    .map((r) => [r.date, r.title.trim(), roundQuarter(r.hours)])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[1]).localeCompare(String(b[1])));
  return JSON.stringify({
    today,
    n: Number(config.normalHours) || 6,
    w: Number(config.warnHours) || 8,
    s: normSat,
    t: normTasks,
    c: normChecked,
  });
}

/**
 * Rebuild a complete Todo Planner document (pure clean Markdown, zero HTML comments)
 * while preserving checked [x] items and any custom title/trailing notes.
 */
export function buildOrUpdatePlannerMarkdown(
  config: PlannerConfig,
  existingMarkdown?: string,
  todayOverride?: string
): { markdown: string; plan: WorkPlanResult } {
  const checked = existingMarkdown
    ? extractCheckedRecordsFromMarkdown(existingMarkdown)
    : [];
  const plan = generateWorkPlan(config, checked, todayOverride);

  const syncedConfig: PlannerConfig = {
    ...config,
    syncedSig: computePlanSignature(config, checked, plan.today),
  };

  const alertsMd = renderAlertsMarkdown(plan);
  const todoMd = renderTodoSectionMarkdown(plan, syncedConfig);
  const scheduleMd = renderScheduleSectionMarkdown(plan, syncedConfig);
  const configJson = JSON.stringify(syncedConfig, null, 2);

  // Preserve custom H1 heading if user renamed it
  let titleLine = "# 工作待办与日程排期";
  if (existingMarkdown) {
    const h1Match = /^#\s+.+$/m.exec(existingMarkdown);
    if (h1Match) titleLine = h1Match[0];
  }

  // Preserve any custom trailing notes user wrote after the ```todo-planner block
  let trailingNotes = "";
  if (existingMarkdown) {
    const blockMatch = /```todo-planner\r?\n[\s\S]*?```/.exec(existingMarkdown);
    if (blockMatch) {
      const after = existingMarkdown
        .slice(blockMatch.index + blockMatch[0].length)
        .trim();
      if (after) trailingNotes = `\n\n${after}`;
    }
  }

  const fullDoc = `${titleLine}

${alertsMd}

${HEADING_TODO}

${todoMd}

${HEADING_SCHEDULE}

${scheduleMd}

${HEADING_TABLE}

\`\`\`todo-planner
${configJson}
\`\`\`${trailingNotes}
`;

  return { markdown: fullDoc, plan };
}

export function parsePlannerConfig(rawJson: string): PlannerConfig {
  const fallback: PlannerConfig = {
    normalHours: 6,
    warnHours: 8,
    satOverrides: {},
    tasks: [],
  };
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== "object") return fallback;
    return {
      normalHours: Number(parsed.normalHours) || 6,
      warnHours: Number(parsed.warnHours) || 8,
      satOverrides:
        parsed.satOverrides && typeof parsed.satOverrides === "object"
          ? parsed.satOverrides
          : {},
      tasks: Array.isArray(parsed.tasks)
        ? parsed.tasks.map((t: Record<string, unknown>, idx: number) => ({
            id: String(t.id || `t-${idx + 1}`),
            title: String(t.title || ""),
            priority: (["P0", "P1", "P2", "P3"].includes(
              String(t.priority || "P1").toUpperCase()
            )
              ? String(t.priority).toUpperCase()
              : "P1") as PriorityLevel,
            ddl: typeof t.ddl === "string" ? t.ddl.trim() : "",
            hours: Math.max(0.25, Number(t.hours) || 1),
            inserted: Boolean(t.inserted),
          }))
        : [],
      syncedSig:
        typeof parsed.syncedSig === "string" ? parsed.syncedSig : undefined,
    };
  } catch {
    return fallback;
  }
}

export function createDefaultPlannerConfig(todayOverride?: string): PlannerConfig {
  const today = todayOverride || getTodayDateStr();
  const nextWorkDay = (offsetWorkDays: number): string => {
    let cur = today;
    let count = 0;
    while (count < offsetWorkDays) {
      cur = addDays(cur, 1);
      if (getWeekday(cur) !== 0 && getWeekday(cur) !== 6) count++;
    }
    return cur;
  };

  return {
    normalHours: 6,
    warnHours: 8,
    satOverrides: {},
    tasks: [
      {
        id: "t1",
        title: "本周核心功能联调与交付",
        priority: "P0",
        ddl: nextWorkDay(2),
        hours: 6,
        inserted: false,
      },
      {
        id: "t2",
        title: "需求评审文档整理与同步",
        priority: "P1",
        ddl: nextWorkDay(1),
        hours: 3,
        inserted: false,
      },
      {
        id: "t3",
        title: "长期代码整理与文档沉淀",
        priority: "P2",
        ddl: "",
        hours: 2,
        inserted: false,
      },
    ],
  };
}
