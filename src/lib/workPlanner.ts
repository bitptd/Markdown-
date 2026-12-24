export type PriorityLevel = "P0" | "P1" | "P2" | "P3";

export type FixedRecurrence =
  | "weekly-end" // 每周五（若月末周六工作则为周六）
  | "daily" // 每个工作日
  | "weekly-mon"
  | "weekly-tue"
  | "weekly-wed"
  | "weekly-thu"
  | "weekly-fri"
  | "biweekly-mon"
  | "biweekly-tue"
  | "biweekly-wed"
  | "biweekly-thu"
  | "biweekly-fri";

export interface FixedRoutineTask {
  id: string;
  enabled: boolean;
  title: string;
  recurrence: FixedRecurrence;
  startTime: string; // "HH:MM", e.g. "17:00"
  endTime: string; // "HH:MM", e.g. "17:30"
  /** Reference date for biweekly schedules (e.g. "2026-12-22" -> next is "2027-01-05") */
  anchorDate?: string;
}

/** One-off task with an explicit, user-fixed date and time slot */
export interface ScheduledTask {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  startTime: string; // "HH:MM", e.g. "14:00"
  endTime: string; // "HH:MM", e.g. "15:30"
  completed?: boolean; // synced across 每日待办事项 / 每日日程时间表 / 定点任务表
}

export interface PlannerTask {
  id: string;
  title: string;
  priority: PriorityLevel;
  ddl: string; // YYYY-MM-DD or "" (no deadline)
  hours: number; // total estimated hours (in 0.25h steps)
  inserted?: boolean; // ad-hoc urgent insertion flag (Tier -1 absolute priority)
  completed?: boolean; // synced across 每日待办事项 / 每日日程时间表 / 任务总表
}

export interface PlannerConfig {
  normalHours: number; // default 6
  warnHours: number; // default 8
  /** Explicit Saturday overrides: { "YYYY-MM-DD": true (work) | false (rest) } */
  satOverrides: Record<string, boolean>;
  /** Standalone editable list of one-off fixed-time tasks */
  scheduledTasks: ScheduledTask[];
  /** Standalone editable list of fixed recurring tasks */
  fixedTasks: FixedRoutineTask[];
  /** Completion map for fixed tasks on specific dates: { "fx-id:YYYY-MM-DD": true } */
  completedFixed: Record<string, boolean>;
  tasks: PlannerTask[];
  /** Signature stamped when the top checklist & schedule were last synced with this config */
  syncedSig?: string;
}

export const DEFAULT_FIXED_TASKS: FixedRoutineTask[] = [
  {
    id: "fx-weekly-report",
    enabled: true,
    title: "撰写周报",
    recurrence: "weekly-end",
    startTime: "17:00",
    endTime: "17:30",
  },
  {
    id: "fx-group-meeting",
    enabled: true,
    title: "组会",
    recurrence: "biweekly-tue",
    startTime: "19:00",
    endTime: "20:30",
    anchorDate: "2026-12-22", // This week's Tuesday -> next is 2027-01-05
  },
];

export interface FixedOccurrence {
  id: string; // routine id or scheduled task id
  occurrenceKey: string; // `${id}:${date}`
  kind: "fixed" | "scheduled";
  title: string;
  date: string;
  startMin: number;
  endMin: number;
  hours: number;
  completed: boolean;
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
  isFixed?: boolean;
  isScheduled?: boolean;
  fixedTimeRange?: string;
  completed?: boolean;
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
  cleanTitle: string; // title without 📌/⏰ prefix or progress tag for matching
  priority?: PriorityLevel;
  taskCumulativeHours?: number; // cumulative task hours completed by end of this slot
  taskTotalHours?: number; // total estimated hours of the task
  taskProgressPct?: number; // 0..100 rounded cumulative target percentage
  slotLabel:
    | "核心白班"
    | "核心晚班"
    | "加班"
    | "严重加班"
    | "已完成"
    | "休息"
    | "固定日程"
    | "定点任务";
  completed: boolean;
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
  nowMinutes: number;
  days: PlannedDay[];
  todayDay: PlannedDay;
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
      completed: boolean;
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

/** Current local time rounded up to nearest 5 minutes so tasks NEVER start in the past. */
export function getCurrentStartMinutes(): number {
  const now = new Date();
  const raw = now.getHours() * 60 + now.getMinutes();
  return Math.min(23 * 60 + 55, Math.ceil(raw / 5) * 5);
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

export function getThisWeekDeadlineDate(
  fromDateStr?: string,
  satOverrides?: Record<string, boolean>
): string {
  const today = fromDateStr || getTodayDateStr();
  const wd = getWeekday(today);

  let friDate: string;
  let satDate: string;
  if (wd === 0) {
    friDate = addDays(today, 5);
    satDate = addDays(today, 6);
  } else if (wd === 6) {
    const todayIsSatWork =
      satOverrides?.[today] === true ||
      (isLastSaturdayOfMonth(today) &&
        !getChineseHoliday(today) &&
        satOverrides?.[today] !== false);
    if (todayIsSatWork) return today;
    friDate = addDays(today, 6);
    satDate = addDays(today, 7);
  } else {
    friDate = addDays(today, 5 - wd);
    satDate = addDays(today, 6 - wd);
  }

  const satIsWorking =
    satOverrides?.[satDate] === true ||
    (isLastSaturdayOfMonth(satDate) &&
      !getChineseHoliday(satDate) &&
      satOverrides?.[satDate] !== false);

  return satIsWorking ? satDate : friDate;
}

export function isWorkingDay(
  dateStr: string,
  satOverrides: Record<string, boolean>
): boolean {
  const wd = getWeekday(dateStr);
  if (wd === 0) return false;
  if (wd === 6) {
    return satOverrides[dateStr] === true;
  }
  return true;
}

function roundQuarter(hours: number): number {
  return Math.round(hours * 12) / 12;
}

function floorQuarter(hours: number): number {
  return Math.floor(hours * 12 + 1e-9) / 12;
}

function ceilQuarter(hours: number): number {
  return Math.ceil(hours * 12 - 1e-9) / 12;
}

export function formatHours(h: number): string {
  const mins = Math.round(h * 60);
  if (mins <= 0) return "0h";
  if (mins < 30) return `${mins}分钟`;
  if (mins % 60 === 0) return `${mins / 60}h`;
  if (mins % 15 === 0) return `${Number((mins / 60).toFixed(2))}h`;
  if (mins < 60) return `${mins}分钟`;
  return `${Math.floor(mins / 60)}h${mins % 60}m`;
}

export function parseHHMMToMinutes(hhmm: string, fallbackMin: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || "").trim());
  if (!m) return fallbackMin;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 24 || min < 0 || min > 59) return fallbackMin;
  return h * 60 + min;
}

export function minutesToHHMM(totalMin: number): string {
  const clamped = Math.min(24 * 60, Math.max(0, totalMin));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function computeTimeRangeHours(
  startTime: string,
  endTime: string
): number {
  const start = parseHHMMToMinutes(startTime, 17 * 60);
  const end = parseHHMMToMinutes(endTime, 17 * 60 + 30);
  if (end <= start) return 0.5;
  return Math.max(0.25, roundQuarter((end - start) / 60));
}

export function computeFixedTaskHours(task: {
  startTime: string;
  endTime: string;
}): number {
  return computeTimeRangeHours(task.startTime, task.endTime);
}

const RECURRENCE_WEEKDAY: Partial<Record<FixedRecurrence, number>> = {
  "weekly-mon": 1,
  "weekly-tue": 2,
  "weekly-wed": 3,
  "weekly-thu": 4,
  "weekly-fri": 5,
  "biweekly-mon": 1,
  "biweekly-tue": 2,
  "biweekly-wed": 3,
  "biweekly-thu": 4,
  "biweekly-fri": 5,
};

export function doesFixedTaskOccurOnDate(
  task: FixedRoutineTask,
  dateStr: string,
  satOverrides: Record<string, boolean>
): boolean {
  if (!task.enabled || !task.title.trim()) return false;
  const wd = getWeekday(dateStr);

  if (task.recurrence === "daily") {
    return isWorkingDay(dateStr, satOverrides);
  }

  if (task.recurrence === "weekly-end") {
    if (wd === 6) {
      return isLastSaturdayOfMonth(dateStr) && satOverrides[dateStr] === true;
    }
    if (wd === 5) {
      const nextSat = addDays(dateStr, 1);
      const satIsMonthEndWorking =
        isLastSaturdayOfMonth(nextSat) && satOverrides[nextSat] === true;
      return !satIsMonthEndWorking;
    }
    return false;
  }

  const targetWd = RECURRENCE_WEEKDAY[task.recurrence];
  if (targetWd === undefined || wd !== targetWd) return false;

  if (task.recurrence.startsWith("biweekly-")) {
    const anchor = task.anchorDate || "2026-12-22";
    const diff = diffCalendarDays(anchor, dateStr);
    return diff >= 0 && diff % 14 === 0;
  }

  return true;
}

/**
 * Get all reserved time-locked occurrences (both fixed recurring routines AND one-off scheduled tasks)
 * for `dateStr`.
 * By default (`onlyExactToday = true`), they ONLY appear on TODAY (`dateStr === today`)!
 */
export function getFixedOccurrencesForDay(
  dateStr: string,
  today: string,
  nowMinutes: number,
  satOverrides: Record<string, boolean>,
  fixedTasks: FixedRoutineTask[],
  completedFixed: Record<string, boolean> = {},
  onlyExactToday = true,
  scheduledTasks: ScheduledTask[] = []
): FixedOccurrence[] {
  if (onlyExactToday && dateStr !== today) {
    return [];
  }
  const list: FixedOccurrence[] = [];
  for (const task of fixedTasks) {
    if (!doesFixedTaskOccurOnDate(task, dateStr, satOverrides)) continue;
    const startMin = parseHHMMToMinutes(task.startTime, 17 * 60);
    const endMin = Math.max(
      startMin + 15,
      parseHHMMToMinutes(task.endTime, startMin + 30)
    );
    const occKey = `${task.id}:${dateStr}`;
    const completed = Boolean(completedFixed[occKey]);
    // Show on today if not yet past endMin OR already completed today
    if (dateStr > today || nowMinutes < endMin || completed) {
      list.push({
        id: task.id,
        occurrenceKey: occKey,
        kind: "fixed",
        title: task.title.trim(),
        date: dateStr,
        startMin,
        endMin,
        hours: Math.max(0.25, roundQuarter((endMin - startMin) / 60)),
        completed,
      });
    }
  }

  for (const st of scheduledTasks) {
    if (!st.title.trim() || st.date !== dateStr) continue;
    const startMin = parseHHMMToMinutes(st.startTime, 10 * 60);
    const endMin = Math.max(
      startMin + 15,
      parseHHMMToMinutes(st.endTime, startMin + 60)
    );
    list.push({
      id: st.id,
      occurrenceKey: `${st.id}:${dateStr}`,
      kind: "scheduled",
      title: st.title.trim(),
      date: dateStr,
      startMin,
      endMin,
      hours: Math.max(0.25, roundQuarter((endMin - startMin) / 60)),
      completed: Boolean(st.completed),
    });
  }

  list.sort((a, b) => a.startMin - b.startMin);
  return list;
}

export function getNextFixedOccurrenceDate(
  task: FixedRoutineTask,
  fromDate: string,
  nowMinutes: number,
  satOverrides: Record<string, boolean>
): string | null {
  if (!task.enabled || !task.title.trim()) return null;
  const endMin = parseHHMMToMinutes(task.endTime, 17 * 60 + 30);
  for (let i = 0; i <= 28; i++) {
    const d = addDays(fromDate, i);
    if (!doesFixedTaskOccurOnDate(task, d, satOverrides)) continue;
    if (d === fromDate && nowMinutes >= endMin) continue;
    return d;
  }
  return null;
}

interface TimeWindow {
  startMin: number;
  endMin: number;
  label: "核心白班" | "核心晚班" | "加班" | "严重加班";
  isOvertime: boolean;
  isSevere: boolean;
  isSliverRest?: boolean; // <= 20 min core sliver left after clipping/fixed task -> rest only!
}

const CORE_WINDOW_TAIL_BUFFER_MIN = 20;

function buildDayTimeWindowsRaw(
  weekday: number,
  startFromMin: number,
  reservedFixed: FixedOccurrence[] = []
): TimeWindow[] {
  const hasCoreEvening = weekday === 1 || weekday === 2 || weekday === 4;
  const raw: TimeWindow[] = [
    {
      startMin: 9 * 60,
      endMin: 11 * 60 + 45,
      label: "核心白班",
      isOvertime: false,
      isSevere: false,
    },
    {
      startMin: 14 * 60,
      endMin: 17 * 60 + 30,
      label: "核心白班",
      isOvertime: false,
      isSevere: false,
    },
  ];

  if (hasCoreEvening) {
    raw.push({
      startMin: 19 * 60,
      endMin: 20 * 60 + 30,
      label: "核心晚班",
      isOvertime: false,
      isSevere: false,
    });
    raw.push({
      startMin: 20 * 60 + 30,
      endMin: 24 * 60,
      label: "加班",
      isOvertime: true,
      isSevere: false,
    });
  } else {
    raw.push({
      startMin: 19 * 60,
      endMin: 24 * 60,
      label: "加班",
      isOvertime: true,
      isSevere: false,
    });
  }

  let windows: TimeWindow[] = [];
  for (const w of raw) {
    if (w.endMin <= startFromMin) continue;
    windows.push({
      ...w,
      startMin: Math.max(w.startMin, startFromMin),
    });
  }

  // Subtract ALL reserved fixed/scheduled intervals on this day so regular tasks NEVER overlap them
  for (const fx of reservedFixed) {
    const nextWindows: TimeWindow[] = [];
    for (const w of windows) {
      if (fx.endMin <= w.startMin || fx.startMin >= w.endMin) {
        nextWindows.push(w);
      } else {
        if (fx.startMin > w.startMin) {
          nextWindows.push({ ...w, endMin: fx.startMin });
        }
        if (fx.endMin < w.endMin) {
          nextWindows.push({ ...w, startMin: fx.endMin });
        }
      }
    }
    windows = nextWindows;
  }

  // Mark any <= 20 min core sliver (e.g. 11:30-11:45 left after a 09:00-11:30 fixed/scheduled task)
  // as rest-only so regular tasks are NEVER crammed into tiny fragments!
  return windows.map((w) => {
    if (
      !w.isOvertime &&
      w.endMin - w.startMin > 0 &&
      w.endMin - w.startMin <= CORE_WINDOW_TAIL_BUFFER_MIN
    ) {
      return { ...w, isSliverRest: true };
    }
    return w;
  });
}

function buildDayTimeWindows(
  weekday: number,
  startFromMin: number,
  reservedFixed: FixedOccurrence[] = []
): TimeWindow[] {
  return buildDayTimeWindowsRaw(weekday, startFromMin, reservedFixed).filter(
    (w) => !w.isSliverRest
  );
}

interface WindowCursor {
  windows: TimeWindow[];
  winIdx: number;
  curMin: number;
}

function createWindowCursor(windows: TimeWindow[]): WindowCursor {
  return {
    windows,
    winIdx: 0,
    curMin: windows.length > 0 ? windows[0].startMin : 0,
  };
}

function getRemainingCursorMinutes(cursor: WindowCursor): number {
  let total = 0;
  for (let i = cursor.winIdx; i < cursor.windows.length; i++) {
    const w = cursor.windows[i];
    const start = i === cursor.winIdx ? Math.max(w.startMin, cursor.curMin) : w.startMin;
    if (w.endMin > start) {
      total += w.endMin - start;
    }
  }
  return total;
}

function advanceWindowCursor(cursor: WindowCursor, minutes: number): void {
  let left = minutes;
  while (left > 0 && cursor.winIdx < cursor.windows.length) {
    const w = cursor.windows[cursor.winIdx];
    if (cursor.curMin < w.startMin) cursor.curMin = w.startMin;
    const avail = w.endMin - cursor.curMin;
    if (avail <= 0) {
      cursor.winIdx++;
      if (cursor.winIdx < cursor.windows.length) {
        cursor.curMin = cursor.windows[cursor.winIdx].startMin;
      }
      continue;
    }
    const take = Math.min(left, avail);
    cursor.curMin += take;
    left -= take;
    if (cursor.curMin >= w.endMin) {
      cursor.winIdx++;
      if (cursor.winIdx < cursor.windows.length) {
        cursor.curMin = cursor.windows[cursor.winIdx].startMin;
      }
    }
  }
}

function advanceWindowCursorBreak(
  cursor: WindowCursor,
  includePostTaskBreak: boolean
): void {
  if (cursor.winIdx >= cursor.windows.length) return;
  const w = cursor.windows[cursor.winIdx];
  if (cursor.curMin <= w.startMin || cursor.curMin >= w.endMin) return;

  if (includePostTaskBreak) {
    const breakMin = Math.min(15, w.endMin - cursor.curMin);
    if (breakMin > 0) {
      cursor.curMin += breakMin;
    }
  }

  // End-of-core-session 20-minute buffer rule:
  // If a task just ended and <= 20 minutes remain before the end of a core session
  // (morning 11:45, afternoon 17:30/fixed slot, evening 20:30), do NOT start a new task —
  // leave the remaining <= 20 minutes for rest and advance to the next session!
  if (!w.isOvertime && cursor.curMin < w.endMin) {
    const rem = w.endMin - cursor.curMin;
    if (rem <= CORE_WINDOW_TAIL_BUFFER_MIN) {
      cursor.curMin = w.endMin;
    }
  }

  if (cursor.curMin >= w.endMin) {
    cursor.winIdx++;
    if (cursor.winIdx < cursor.windows.length) {
      cursor.curMin = cursor.windows[cursor.winIdx].startMin;
    }
  }
}

export function getAvailableCoreHours(
  dateStr: string,
  today: string,
  nowMinutes: number,
  satOverrides: Record<string, boolean>,
  fixedTasks: FixedRoutineTask[] = DEFAULT_FIXED_TASKS,
  completedFixed: Record<string, boolean> = {},
  scheduledTasks: ScheduledTask[] = []
): number {
  if (!isWorkingDay(dateStr, satOverrides)) return 0;
  const wd = getWeekday(dateStr);
  const startFrom = dateStr === today ? nowMinutes : 0;
  const fixed = getFixedOccurrencesForDay(
    dateStr,
    today,
    nowMinutes,
    satOverrides,
    fixedTasks,
    completedFixed,
    false,
    scheduledTasks
  );
  const windows = buildDayTimeWindows(wd, startFrom, fixed);
  let totalMin = 0;
  for (const w of windows) {
    if (!w.isOvertime) {
      totalMin += Math.max(0, w.endMin - w.startMin);
    }
  }
  return floorQuarter(totalMin / 60);
}

function getAvailableMaxHours(
  dateStr: string,
  today: string,
  nowMinutes: number,
  satOverrides: Record<string, boolean>,
  hardDailyCap: number,
  fixedTasks: FixedRoutineTask[],
  completedFixed: Record<string, boolean>,
  scheduledTasks: ScheduledTask[] = []
): number {
  if (!isWorkingDay(dateStr, satOverrides)) return 0;
  const wd = getWeekday(dateStr);
  const startFrom = dateStr === today ? nowMinutes : 0;
  const fixed = getFixedOccurrencesForDay(
    dateStr,
    today,
    nowMinutes,
    satOverrides,
    fixedTasks,
    completedFixed,
    false,
    scheduledTasks
  );
  const allFixedHours = roundQuarter(
    fixed.reduce((s, f) => s + f.hours, 0)
  );
  const windows = buildDayTimeWindows(wd, startFrom, fixed);
  let totalMin = 0;
  for (const w of windows) {
    totalMin += Math.max(0, w.endMin - w.startMin);
  }
  return Math.max(
    0,
    Math.min(
      roundQuarter(hardDailyCap - allFixedHours),
      floorQuarter(totalMin / 60)
    )
  );
}

function getNormalDayCapacity(
  dateStr: string,
  today: string,
  nowMinutes: number,
  normalHours: number,
  doneHoursOnDay: number,
  satOverrides: Record<string, boolean>,
  fixedTasks: FixedRoutineTask[],
  completedFixed: Record<string, boolean>,
  scheduledTasks: ScheduledTask[] = []
): number {
  if (!isWorkingDay(dateStr, satOverrides)) return 0;
  const fixed = getFixedOccurrencesForDay(
    dateStr,
    today,
    nowMinutes,
    satOverrides,
    fixedTasks,
    completedFixed,
    false,
    scheduledTasks
  );
  const allFixedHours = roundQuarter(
    fixed.reduce((s, f) => s + f.hours, 0)
  );
  const coreAvail = getAvailableCoreHours(
    dateStr,
    today,
    nowMinutes,
    satOverrides,
    fixedTasks,
    completedFixed,
    scheduledTasks
  );
  const quotaLeft = Math.max(
    0,
    roundQuarter(normalHours - doneHoursOnDay - allFixedHours)
  );
  return roundQuarter(Math.min(quotaLeft, coreAvail));
}

function sumNormalCapacityRange(
  startDate: string,
  endDate: string,
  today: string,
  nowMinutes: number,
  normalHours: number,
  doneToday: number,
  satOverrides: Record<string, boolean>,
  fixedTasks: FixedRoutineTask[],
  completedFixed: Record<string, boolean>,
  scheduledTasks: ScheduledTask[] = []
): number {
  if (endDate < startDate) return 0;
  let sum = 0;
  let cur = startDate;
  while (cur <= endDate) {
    sum += getNormalDayCapacity(
      cur,
      today,
      nowMinutes,
      normalHours,
      cur === today ? doneToday : 0,
      satOverrides,
      fixedTasks,
      completedFixed,
      scheduledTasks
    );
    cur = addDays(cur, 1);
  }
  return roundQuarter(sum);
}

function sumCappedCapacityRange(
  startDate: string,
  endDate: string,
  today: string,
  nowMinutes: number,
  dailyLimit: number,
  doneToday: number,
  satOverrides: Record<string, boolean>,
  fixedTasks: FixedRoutineTask[],
  completedFixed: Record<string, boolean>,
  scheduledTasks: ScheduledTask[] = []
): number {
  if (endDate < startDate) return 0;
  let sum = 0;
  let cur = startDate;
  while (cur <= endDate) {
    if (isWorkingDay(cur, satOverrides)) {
      const done = cur === today ? doneToday : 0;
      const avail = getAvailableMaxHours(
        cur,
        today,
        nowMinutes,
        satOverrides,
        dailyLimit,
        fixedTasks,
        completedFixed,
        scheduledTasks
      );
      sum += Math.max(0, roundQuarter(Math.min(dailyLimit - done, avail)));
    }
    cur = addDays(cur, 1);
  }
  return roundQuarter(sum);
}

function countWorkingDaysWithCapacity(
  startDate: string,
  endDate: string,
  today: string,
  nowMinutes: number,
  hardDailyCap: number,
  satOverrides: Record<string, boolean>,
  fixedTasks: FixedRoutineTask[],
  completedFixed: Record<string, boolean>,
  scheduledTasks: ScheduledTask[] = []
): number {
  if (endDate < startDate) return 0;
  let count = 0;
  let cur = startDate;
  while (cur <= endDate) {
    if (
      getAvailableMaxHours(
        cur,
        today,
        nowMinutes,
        satOverrides,
        hardDailyCap,
        fixedTasks,
        completedFixed,
        scheduledTasks
      ) > 0
    ) {
      count++;
    }
    cur = addDays(cur, 1);
  }
  return count;
}

function mapTasksToScheduleSlots(
  weekday: number,
  startFromMin: number,
  completedItems: CheckedRecord[],
  todoItems: PlannedTodoItem[],
  fixedOccurrences: FixedOccurrence[],
  completedHoursToday: number,
  normalHours: number,
  warnHours: number,
  allowOvertime = true
): ScheduleSlot[] {
  const doneSlots: ScheduleSlot[] = [];

  for (const c of completedItems) {
    if (c.hours > 0) {
      doneSlots.push({
        start: "已完成",
        end: "",
        hours: c.hours,
        taskId: c.taskId || "",
        title: c.title,
        cleanTitle: c.title,
        priority: "P2",
        slotLabel: "已完成",
        completed: true,
        isOvertime: false,
        isSevere: false,
      });
    }
  }

  const timedEntries: { sortMin: number; slot: ScheduleSlot }[] = [];

  for (const fx of fixedOccurrences) {
    const isScheduled = fx.kind === "scheduled";
    timedEntries.push({
      sortMin: fx.startMin,
      slot: {
        start: minutesToHHMM(fx.startMin),
        end: minutesToHHMM(fx.endMin),
        hours: fx.hours,
        taskId: fx.id,
        title: isScheduled ? `⏰ ${fx.title}` : `📌 ${fx.title}`,
        cleanTitle: fx.title,
        slotLabel: isScheduled ? "定点任务" : "固定日程",
        completed: fx.completed,
        isOvertime: false,
        isSevere: false,
      },
    });
  }

  const regularItems = todoItems.filter(
    (t) => !t.isFixed && !t.isScheduled && t.hours > 0
  );
  const rawAllWindows = buildDayTimeWindowsRaw(
    weekday,
    startFromMin,
    fixedOccurrences
  );

  // Emit rest slots for any <= 20 min core sliver left right after a fixed/scheduled task
  // (e.g., 考试 09:00-11:30 leaves 11:30-11:45 = 15m -> ☕ 休息放松!)
  for (const w of rawAllWindows) {
    if (w.isSliverRest) {
      const precededByFixed = fixedOccurrences.some(
        (fx) => fx.endMin === w.startMin
      );
      if (precededByFixed || regularItems.length > 0) {
        timedEntries.push({
          sortMin: w.startMin,
          slot: {
            start: minutesToHHMM(w.startMin),
            end: minutesToHHMM(w.endMin),
            hours: 0,
            breakMinutes: w.endMin - w.startMin,
            taskId: "",
            title: "☕ 休息放松",
            cleanTitle: "",
            priority: "P3",
            slotLabel: "休息",
            completed: false,
            isOvertime: false,
            isSevere: false,
          },
        });
      }
    }
  }

  const allWindows = rawAllWindows.filter((w) => !w.isSliverRest);
  const windows = allowOvertime
    ? allWindows
    : allWindows.filter((w) => !w.isOvertime);

  if (regularItems.length > 0 && windows.length > 0) {
    let winIdx = 0;
    let curMin = windows[0].startMin;
    const allFixedHours = fixedOccurrences.reduce((s, f) => s + f.hours, 0);
    let cumulativeMin = Math.round((completedHoursToday + allFixedHours) * 60);
    const normalMin = Math.round(normalHours * 60);
    const warnMin = Math.round(warnHours * 60);

    const allocate = (item: PlannedTodoItem) => {
      let leftMin = Math.round(item.hours * 60);
      let taskDoneSoFar = roundQuarter(
        Math.max(0, item.cumulativeDoneAfter - item.hours)
      );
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
        const takeHours = roundQuarter(take / 60);
        taskDoneSoFar = roundQuarter(
          Math.min(item.totalHours, taskDoneSoFar + takeHours)
        );
        const progressPct =
          item.totalHours > 0
            ? Math.min(100, Math.round((taskDoneSoFar / item.totalHours) * 100))
            : 100;
        const nextCum = cumulativeMin + take;

        let slotLabel: ScheduleSlot["slotLabel"] = win.label;
        let isOvertime = win.isOvertime;
        let isSevere = false;

        if (nextCum > warnMin) {
          isOvertime = true;
          isSevere = true;
          slotLabel = "严重加班";
        } else if (nextCum > normalMin || win.isOvertime) {
          isOvertime = true;
          if (win.label === "核心晚班") {
            slotLabel = "核心晚班";
          } else if (win.label === "核心白班") {
            slotLabel = "核心白班";
          } else {
            slotLabel = "加班";
          }
        }

        timedEntries.push({
          sortMin: curMin,
          slot: {
            start: minutesToHHMM(curMin),
            end: minutesToHHMM(curMin + take),
            hours: takeHours,
            taskId: item.taskId,
            title: item.title,
            cleanTitle: item.title,
            priority: item.priority,
            taskCumulativeHours: taskDoneSoFar,
            taskTotalHours: item.totalHours,
            taskProgressPct: progressPct,
            slotLabel,
            completed: Boolean(item.completed),
            isOvertime,
            isSevere,
          },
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

    for (let i = 0; i < regularItems.length; i++) {
      const item = regularItems[i];
      allocate(item);

      const hasNextTask = i < regularItems.length - 1;
      if (winIdx < windows.length) {
        const win = windows[winIdx];
        if (curMin > win.startMin && curMin < win.endMin) {
          const restStart = curMin;
          let restMin = 0;

          if (hasNextTask && item.hours >= 1.5) {
            const breakMin = Math.min(15, win.endMin - curMin);
            if (breakMin > 0) {
              restMin += breakMin;
              curMin += breakMin;
            }
          }

          // End-of-core-session <= 20 min tail buffer: leave for rest instead of starting a new task!
          if (!win.isOvertime && curMin < win.endMin) {
            const rem = win.endMin - curMin;
            if (rem > 0 && rem <= CORE_WINDOW_TAIL_BUFFER_MIN) {
              restMin += rem;
              curMin = win.endMin;
            }
          }

          if (restMin > 0) {
            timedEntries.push({
              sortMin: restStart,
              slot: {
                start: minutesToHHMM(restStart),
                end: minutesToHHMM(restStart + restMin),
                hours: 0,
                breakMinutes: restMin,
                taskId: "",
                title: "☕ 休息放松",
                cleanTitle: "",
                priority: "P3",
                slotLabel: "休息",
                completed: false,
                isOvertime: false,
                isSevere: false,
              },
            });
            if (curMin >= win.endMin) {
              winIdx++;
              if (winIdx < windows.length) curMin = windows[winIdx].startMin;
            }
          }
        }
      }
    }
  }

  timedEntries.sort((a, b) => a.sortMin - b.sortMin);
  return [...doneSlots, ...timedEntries.map((e) => e.slot)];
}

const MAX_PHYSICAL_HOURS_PER_DAY = 11;

/**
 * Core Dynamic Work Planning Engine:
 * - Simulates all future days internally for accurate DDL/overtime warnings & finish dates;
 * - Top 每日待办事项 & 每日日程时间表 render ONLY TODAY (`todayDay`);
 * - Fixed recurring tasks (撰写周报 / 组会 / user-added fixed tasks) ONLY appear in today's
 *   Todo & Schedule on their EXACT occurrence day (`date === today`).
 * - Completion state (`task.completed` / `completedFixed`) stays 3-way synced!
 */
export function generateWorkPlan(
  config: PlannerConfig,
  checkedRecords: CheckedRecord[],
  todayOverride?: string,
  nowMinutesOverride?: number
): WorkPlanResult {
  const today = todayOverride || getTodayDateStr();
  const nowMinutes =
    typeof nowMinutesOverride === "number"
      ? nowMinutesOverride
      : getCurrentStartMinutes();
  const normalHours = Math.max(1, Number(config.normalHours) || 6);
  const warnHours = Math.max(normalHours, Number(config.warnHours) || 8);
  const satOverrides = config.satOverrides || {};
  const fixedTasks = Array.isArray(config.fixedTasks)
    ? config.fixedTasks
    : DEFAULT_FIXED_TASKS;
  const scheduledTasks: ScheduledTask[] = Array.isArray(config.scheduledTasks)
    ? config.scheduledTasks.map((st) => ({ ...st }))
    : [];
  const completedFixed: Record<string, boolean> = {
    ...(config.completedFixed || {}),
  };

  // Sync checkedRecords from today's markdown into done maps
  const doneByTitleToday = new Map<string, number>();
  const checkedTodayRecords: CheckedRecord[] = [];
  const fixedTitleSet = new Set(fixedTasks.map((f) => f.title.trim()));
  const scheduledTodayTitleSet = new Set(
    scheduledTasks
      .filter((st) => st.date === today && st.title.trim())
      .map((st) => st.title.trim())
  );

  for (const rec of checkedRecords) {
    if (rec.date === today) {
      const recTitle = rec.title.trim();
      const matchingFixed = fixedTasks.find((f) => f.title.trim() === recTitle);
      const matchingSched = scheduledTasks.find(
        (st) => st.date === today && st.title.trim() === recTitle
      );
      if (matchingFixed) {
        completedFixed[`${matchingFixed.id}:${today}`] = true;
      } else if (matchingSched) {
        matchingSched.completed = true;
      } else {
        checkedTodayRecords.push(rec);
        doneByTitleToday.set(
          recTitle,
          roundQuarter((doneByTitleToday.get(recTitle) || 0) + rec.hours)
        );
      }
    }
  }

  // Also include regular tasks marked `completed: true` in Task Table if not already in checkedTodayRecords
  for (const t of config.tasks) {
    if (t.completed && t.title.trim()) {
      const title = t.title.trim();
      if (
        !doneByTitleToday.has(title) &&
        !fixedTitleSet.has(title) &&
        !scheduledTodayTitleSet.has(title)
      ) {
        const ddlTag = t.ddl ? ` @ddl(${t.ddl})` : " `无DDL`";
        checkedTodayRecords.push({
          date: today,
          taskId: t.id,
          title,
          hours: roundQuarter(t.hours),
          rawLine: `- [x] [${t.priority}] **${title}**（${formatHours(t.hours)}）${ddlTag}`,
        });
        doneByTitleToday.set(title, roundQuarter(t.hours));
      }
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
      const title = t.title.trim();
      const done = t.completed
        ? roundQuarter(t.hours)
        : roundQuarter(doneByTitleToday.get(title) || 0);
      const remaining = t.completed
        ? 0
        : Math.max(0, roundQuarter(t.hours - done));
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
    checkedTodayRecords.reduce((s, r) => s + r.hours, 0)
  );

  let worstFeasibilityLevel: "none" | "overtime" | "severe" | "doomed" = "none";
  let worstFeasibilityMsg = "";

  for (const ddl of uniqueDdls) {
    const cumNeed = roundQuarter(
      activeInitial
        .filter((t) => t.ddl && t.ddl <= ddl)
        .reduce((s, t) => s + t.remaining, 0)
    );
    const normalCap = sumNormalCapacityRange(
      today,
      ddl,
      today,
      nowMinutes,
      normalHours,
      alreadyDoneToday,
      satOverrides,
      fixedTasks,
      completedFixed,
      scheduledTasks
    );
    const warnCap = sumCappedCapacityRange(
      today,
      ddl,
      today,
      nowMinutes,
      warnHours,
      alreadyDoneToday,
      satOverrides,
      fixedTasks,
      completedFixed,
      scheduledTasks
    );
    const hardCap = sumCappedCapacityRange(
      today,
      ddl,
      today,
      nowMinutes,
      MAX_PHYSICAL_HOURS_PER_DAY,
      alreadyDoneToday,
      satOverrides,
      fixedTasks,
      completedFixed,
      scheduledTasks
    );

    if (cumNeed > hardCap) {
      const gap = roundQuarter(cumNeed - hardCap);
      worstFeasibilityLevel = "doomed";
      worstFeasibilityMsg =
        hardCap <= 0
          ? `**注定逾期预警**：截至 \`${ddl}\` 仍有 ${formatHours(cumNeed)} 任务待完成，但当前时间之后已无可用工作时段（可检查是否开启周六工作或调整 DDL）。`
          : `**注定逾期预警**：截至 \`${ddl}\` 累计需 ${formatHours(cumNeed)}，即使加班至极限也仅有 ${formatHours(hardCap)} 可用（缺口 ${formatHours(gap)}），最开始即注定会有任务逾期，建议尽早沟通延期或削减工作量！`;
      break;
    } else if (cumNeed > warnCap && worstFeasibilityLevel !== "severe") {
      worstFeasibilityLevel = "severe";
      worstFeasibilityMsg = `**严重加班警告**：截至 \`${ddl}\` 累计需 ${formatHours(cumNeed)}，超出每日 ${warnHours}h 警戒线总量（${formatHours(warnCap)}），将触发 >${warnHours}h 严重加班安排以保住不逾期！`;
    } else if (cumNeed > normalCap && worstFeasibilityLevel === "none") {
      worstFeasibilityLevel = "overtime";
      worstFeasibilityMsg = `**加班提示**：截至 \`${ddl}\` 累计需 ${formatHours(cumNeed)}，超出正常可用工时（${formatHours(normalCap)}），将按需安排必要加班以保证所有任务不逾期。`;
    }
  }

  if (worstFeasibilityLevel === "doomed" || worstFeasibilityLevel === "severe") {
    alerts.push({ level: "danger", message: worstFeasibilityMsg });
  } else if (worstFeasibilityLevel === "overtime") {
    alerts.push({ level: "warning", message: worstFeasibilityMsg });
  }

  // 2. Day-by-Day Full Horizon Simulation (today always simulated first)
  const days: PlannedDay[] = [];
  let cursorDate = today;
  const maxDaysSpan = 180;
  let iter = 0;

  while (
    (iter === 0 || workingTasks.some((t) => t.remaining > 0)) &&
    iter < maxDaysSpan
  ) {
    iter++;
    const dayDate = cursorDate;
    cursorDate = addDays(cursorDate, 1);

    const wd = getWeekday(dayDate);
    const working = isWorkingDay(dayDate, satOverrides);
    const dayChecked = dayDate === today ? checkedTodayRecords : [];
    const doneH = roundQuarter(dayChecked.reduce((s, r) => s + r.hours, 0));

    // Fixed & scheduled time-locked tasks ONLY appear on their exact day when rendering today!
    // (For future simulation days, their intervals still reserve capacity properly!)
    const fixedOnDay = getFixedOccurrencesForDay(
      dayDate,
      today,
      nowMinutes,
      satOverrides,
      fixedTasks,
      completedFixed,
      false,
      scheduledTasks
    );
    const fixedForDisplay = dayDate === today ? fixedOnDay : [];

    if (!working) {
      if (dayDate === today) {
        const fixedH = roundQuarter(
          fixedForDisplay.reduce((s, f) => s + f.hours, 0)
        );
        const todoItems: PlannedTodoItem[] = fixedForDisplay.map((fx) => ({
          taskId: fx.id,
          title: fx.title,
          priority: "P1",
          ddl: fx.date,
          hours: fx.hours,
          totalHours: fx.hours,
          cumulativeDoneAfter: fx.hours,
          inserted: false,
          isFixed: fx.kind === "fixed",
          isScheduled: fx.kind === "scheduled",
          fixedTimeRange: `${minutesToHHMM(fx.startMin)}–${minutesToHHMM(fx.endMin)}`,
          completed: fx.completed,
          isOverdue: false,
          isDueToday: true,
        }));
        days.push({
          date: dayDate,
          weekday: wd,
          weekdayLabel: WEEKDAY_CN[wd],
          isToday: true,
          isLastSaturday: isLastSaturdayOfMonth(dayDate),
          isSaturdayWork: false,
          holidayName: getChineseHoliday(dayDate),
          completedItems: dayChecked,
          todoItems,
          scheduleSlots: mapTasksToScheduleSlots(
            wd,
            nowMinutes,
            dayChecked,
            todoItems,
            fixedForDisplay,
            doneH,
            normalHours,
            warnHours
          ),
          completedHours: doneH,
          plannedHours: fixedH,
          totalHours: roundQuarter(doneH + fixedH),
          loadStatus: "normal",
        });
      }
      continue;
    }

    const remainingList = workingTasks.filter((t) => t.remaining > 0);
    const normalSlotToday = getNormalDayCapacity(
      dayDate,
      today,
      nowMinutes,
      normalHours,
      doneH,
      satOverrides,
      fixedTasks,
      completedFixed,
      scheduledTasks
    );
    const physicalMaxToday = Math.max(
      0,
      roundQuarter(
        Math.min(
          MAX_PHYSICAL_HOURS_PER_DAY - doneH,
          getAvailableMaxHours(
            dayDate,
            today,
            nowMinutes,
            satOverrides,
            MAX_PHYSICAL_HOURS_PER_DAY,
            fixedTasks,
            completedFixed,
            scheduledTasks
          )
        )
      )
    );

    const urgentTodayNeed = roundQuarter(
      remainingList
        .filter((t) => t.inserted || (t.ddl && t.ddl <= dayDate))
        .reduce((s, t) => s + t.remaining, 0)
    );

    const nextDay = addDays(dayDate, 1);
    const futureDdls = Array.from(
      new Set(remainingList.map((t) => t.ddl).filter((d) => d && d > dayDate))
    ).sort();

    let neededExtraOvertime = Math.max(
      0,
      roundQuarter(urgentTodayNeed - normalSlotToday)
    );

    for (const ddl of futureDdls) {
      const cumNeed = roundQuarter(
        remainingList
          .filter((t) => t.ddl && t.ddl <= ddl)
          .reduce((s, t) => s + t.remaining, 0)
      );
      const futureNormCap = sumNormalCapacityRange(
        nextDay,
        ddl,
        today,
        nowMinutes,
        normalHours,
        0,
        satOverrides,
        fixedTasks,
        completedFixed,
        scheduledTasks
      );
      const totalNormWithToday = roundQuarter(normalSlotToday + futureNormCap);
      if (cumNeed > totalNormWithToday) {
        const deficit = roundQuarter(cumNeed - totalNormWithToday);
        const wDays = Math.max(
          1,
          countWorkingDaysWithCapacity(
            dayDate,
            ddl,
            today,
            nowMinutes,
            MAX_PHYSICAL_HOURS_PER_DAY,
            satOverrides,
            fixedTasks,
            completedFixed,
            scheduledTasks
          )
        );
        const spreadExtra = ceilQuarter(deficit / wDays);
        if (spreadExtra > neededExtraOvertime) {
          neededExtraOvertime = spreadExtra;
        }
      }
    }

    const allowOvertimeToday = neededExtraOvertime > 0;
    const startFromMin = dayDate === today ? nowMinutes : 0;
    const rawDayWindows = buildDayTimeWindows(wd, startFromMin, fixedOnDay);
    const allowedWindows = allowOvertimeToday
      ? rawDayWindows
      : rawDayWindows.filter((w) => !w.isOvertime);
    const windowCursor = createWindowCursor(allowedWindows);

    let slotLeft =
      remainingList.length > 0
        ? Math.min(
            physicalMaxToday,
            roundQuarter(normalSlotToday + neededExtraOvertime)
          )
        : 0;

    const todoItems: PlannedTodoItem[] = [];

    const pickNextTask = (availHours: number): WorkingTask | null => {
      const pool = workingTasks.filter((t) => t.remaining > 0);
      if (pool.length === 0) return null;

      let activeCriticalDdl: string | null = null;
      for (const ddl of futureDdls) {
        const cumNeedNow = roundQuarter(
          pool
            .filter((t) => t.ddl && t.ddl <= ddl)
            .reduce((s, t) => s + t.remaining, 0)
        );
        const futureCap = sumNormalCapacityRange(
          nextDay,
          ddl,
          today,
          nowMinutes,
          normalHours,
          0,
          satOverrides,
          fixedTasks,
          completedFixed,
          scheduledTasks
        );
        if (cumNeedNow > futureCap) {
          activeCriticalDdl = ddl;
          break;
        }
      }

      const scored = pool.map((t) => {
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
          if (a.t.ddl !== b.t.ddl) return a.t.ddl.localeCompare(b.t.ddl);
          if (PRIORITY_RANK[a.t.priority] !== PRIORITY_RANK[b.t.priority]) {
            return PRIORITY_RANK[a.t.priority] - PRIORITY_RANK[b.t.priority];
          }
          return a.t.remaining - b.t.remaining;
        }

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
      const windowAvailHours = floorQuarter(
        getRemainingCursorMinutes(windowCursor) / 60
      );
      const effectiveAvail = roundQuarter(Math.min(slotLeft, windowAvailHours));
      if (effectiveAvail <= 0) break;

      const next = pickNextTask(effectiveAvail);
      if (!next) break;
      const take = roundQuarter(Math.min(next.remaining, effectiveAvail));
      if (take <= 0) break;

      next.remaining = roundQuarter(next.remaining - take);
      next.doneHours = roundQuarter(next.doneHours + take);
      if (next.remaining <= 0) {
        next.finishDate = dayDate;
      }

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
          completed: false,
          isOverdue: Boolean(next.ddl && dayDate > next.ddl),
          isDueToday: Boolean(next.ddl && dayDate === next.ddl),
        });
      }

      slotLeft = roundQuarter(slotLeft - take);
      advanceWindowCursor(windowCursor, Math.round(take * 60));

      // Account for 15-minute post-task break (when >= 1.5h and more tasks follow)
      // AND the 20-minute end-of-core-session buffer so fragmented tasks NEVER start in the last <= 20 min!
      const moreTasksWaiting =
        slotLeft > 0 && workingTasks.some((t) => t.remaining > 0);
      advanceWindowCursorBreak(
        windowCursor,
        take >= 1.5 && moreTasksWaiting
      );
    }

    // Add fixed routine & scheduled time-locked items ONLY for today's display (fixedForDisplay)
    for (const fx of fixedForDisplay) {
      todoItems.push({
        taskId: fx.id,
        title: fx.title,
        priority: "P1",
        ddl: fx.date,
        hours: fx.hours,
        totalHours: fx.hours,
        cumulativeDoneAfter: fx.hours,
        inserted: false,
        isFixed: fx.kind === "fixed",
        isScheduled: fx.kind === "scheduled",
        fixedTimeRange: `${minutesToHHMM(fx.startMin)}–${minutesToHHMM(fx.endMin)}`,
        completed: fx.completed,
        isOverdue: false,
        isDueToday: true,
      });
    }

    const plannedH = roundQuarter(todoItems.reduce((s, i) => s + i.hours, 0));
    const totalH = roundQuarter(doneH + plannedH);

    const scheduleSlots = mapTasksToScheduleSlots(
      wd,
      startFromMin,
      dayChecked,
      todoItems,
      fixedForDisplay,
      doneH,
      normalHours,
      warnHours,
      allowOvertimeToday
    );

    const hasOvertimeSlot = scheduleSlots.some((s) => s.isOvertime);
    const hasSevereSlot = scheduleSlots.some((s) => s.isSevere);
    const loadStatus: DayLoadStatus =
      totalH > warnHours || hasSevereSlot
        ? "severe"
        : totalH > normalHours || hasOvertimeSlot
          ? "overtime"
          : "normal";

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

  const todayDay: PlannedDay =
    days.find((d) => d.isToday) || {
      date: today,
      weekday: getWeekday(today),
      weekdayLabel: WEEKDAY_CN[getWeekday(today)],
      isToday: true,
      isLastSaturday: isLastSaturdayOfMonth(today),
      isSaturdayWork: false,
      holidayName: getChineseHoliday(today),
      completedItems: checkedTodayRecords,
      todoItems: [],
      scheduleSlots: [],
      completedHours: alreadyDoneToday,
      plannedHours: 0,
      totalHours: alreadyDoneToday,
      loadStatus: "normal",
    };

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

  // 4. Detect upcoming month-end Saturdays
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
    const origDone = t.completed
      ? t.hours
      : roundQuarter(doneByTitleToday.get(t.title.trim()) || 0);
    taskProgress[t.id] = {
      doneHours: Math.min(t.hours, origDone),
      remainingHours: t.completed
        ? 0
        : Math.max(0, roundQuarter(t.hours - origDone)),
      finishDate: t.finishDate,
      willOverdue: Boolean(t.ddl && t.finishDate && t.finishDate > t.ddl),
      completed: Boolean(t.completed || origDone >= t.hours),
    };
  }

  return {
    today,
    nowMinutes,
    days,
    todayDay,
    alerts,
    pendingLastSaturdays,
    upcomingSaturday,
    taskProgress,
  };
}

// ============================================================================
// Markdown Serialization & Round-Trip Extraction Helpers (Today-Only View!)
// ============================================================================

const HEADING_TODO = "## 每日待办事项";
const HEADING_SCHEDULE = "## 每日日程时间表";
const HEADING_TABLE = "## 任务总表";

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
    const parseDur = (seg: string): number => {
      const hm = /([0-9]+)h\s*([0-9]+)m/i.exec(seg);
      if (hm) return roundQuarter(Number(hm[1]) + Number(hm[2]) / 60);
      const h = /([0-9]+(?:\.[0-9]+)?)h/i.exec(seg);
      if (h) return roundQuarter(Number(h[1]));
      const m = /([0-9]+)\s*分钟/.exec(seg);
      if (m) return roundQuarter(Number(m[1]) / 60);
      return 0;
    };
    const todaySegMatch = /[（(]\s*今日\s*([^/·）)]+)/.exec(body);
    if (todaySegMatch) {
      hours = parseDur(todaySegMatch[1]);
    } else {
      const parenMatch = /[（(]([^）)]+)[）)]/.exec(body);
      if (parenMatch) {
        hours = parseDur(parenMatch[1]);
      }
    }

    const boldTitleMatch = /\*\*([^*]+)\*\*/.exec(body);
    const cleanTitle = boldTitleMatch
      ? boldTitleMatch[1].trim()
      : body
          .replace(/<!--[\s\S]*?-->/g, "")
          .replace(/\[P[0-3]\]/gi, "")
          .replace(/@ddl\(\d{4}-\d{2}-\d{2}\)/gi, "")
          .replace(/⚡\s*临时插单/g, "")
          .replace(/📌\s*固定/g, "")
          .replace(/⏰\s*定点/g, "")
          .replace(/[（(][^）)]*(?:h|分钟)[^）)]*[）)]/g, "")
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
    return `> [!TIP] 排期状态正常\n> 今日排期已按当前时间（${minutesToHHMM(plan.nowMinutes)}）动态规划，无需加班、无逾期风险。`;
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
  const tags: string[] = [day.weekdayLabel, "今天"];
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
    return `⚠️ 加班提示 ${formatHours(day.totalHours)}（含必要加班以防逾期）`;
  }
  return `✅ 正常 ${formatHours(day.totalHours)}`;
}

/**
 * Render TODAY ONLY in 每日待办事项!
 */
function renderTodoSectionMarkdown(
  plan: WorkPlanResult,
  config: PlannerConfig
): string {
  const day = plan.todayDay;
  const header = `### ${day.date}（${formatDayHeadingTag(day)}） · ${formatLoadBadge(day, config)}`;
  const lines: string[] = [];

  for (const c of day.completedItems) {
    lines.push(c.rawLine);
  }

  for (const item of day.todoItems) {
    const checkMark = item.completed ? "x" : " ";
    if (item.isFixed) {
      lines.push(
        `- [${checkMark}] 📌固定 **${item.title}**（${formatHours(item.hours)} · ${item.fixedTimeRange || ""}）`
      );
      continue;
    }
    if (item.isScheduled) {
      lines.push(
        `- [${checkMark}] ⏰定点 **${item.title}**（${formatHours(item.hours)} · ${item.fixedTimeRange || ""}）`
      );
      continue;
    }
    const insertTag = item.inserted ? "⚡临时插单 " : "";
    const targetPct =
      item.totalHours > 0
        ? Math.min(
            100,
            Math.round((item.cumulativeDoneAfter / item.totalHours) * 100)
          )
        : 100;
    const progressText =
      item.hours < item.totalHours
        ? `今日 ${formatHours(item.hours)} / 共 ${formatHours(item.totalHours)} · ${targetPct}%`
        : `${formatHours(item.hours)}`;
    const statusTag = item.isOverdue
      ? " 🚨预计逾期"
      : item.isDueToday
        ? " 🔥今日截止"
        : "";
    const ddlTag = item.ddl ? ` @ddl(${item.ddl})` : " `无DDL`";
    lines.push(
      `- [${checkMark}] [${item.priority}] ${insertTag}**${item.title}**（${progressText}）${ddlTag}${statusTag}`
    );
  }

  if (lines.length === 0) {
    return `${header}\n\n_今日暂无待办安排 🎉（其余任务已顺延至后续工作日，可在下方「任务总表」查看预计完成日期）。_`;
  }

  return `${header}\n\n${lines.join("\n")}`;
}

/**
 * Render TODAY ONLY in 每日日程时间表 with rightmost "完成" checkbox column (☐ / ☑)
 * and per-slot cumulative progress pills (e.g. `至 33% (1/3h)`) for multi-slot / cross-day tasks!
 */
function renderScheduleSectionMarkdown(
  plan: WorkPlanResult,
  config: PlannerConfig
): string {
  const day = plan.todayDay;
  const header = `### ${day.date}（${formatDayHeadingTag(day)}） · 共 ${formatHours(day.totalHours)}`;

  if (day.scheduleSlots.length === 0) {
    return `${header}\n\n_今日当前时刻之后暂无待排程的工作时段。_`;
  }

  const slotCountByTaskId = new Map<string, number>();
  for (const s of day.scheduleSlots) {
    if (s.taskId && s.slotLabel !== "已完成" && s.slotLabel !== "休息") {
      slotCountByTaskId.set(
        s.taskId,
        (slotCountByTaskId.get(s.taskId) || 0) + 1
      );
    }
  }

  const rows = day.scheduleSlots.map((slot) => {
    if (slot.slotLabel === "休息") {
      const mins = slot.breakMinutes || 15;
      return `| ${slot.start}–${slot.end} | ${mins}分钟 | ${slot.title} | - | 任务间休息 | - |`;
    }
    const doneMark = slot.completed ? "☑" : "☐";
    if (slot.slotLabel === "已完成") {
      return `| 已完成 | ${formatHours(slot.hours)} | ${slot.title} | - | ✅ 已完成 | ☑ |`;
    }
    if (slot.slotLabel === "固定日程") {
      return `| ${slot.start}–${slot.end} | ${formatHours(slot.hours)} | ${slot.title} | - | 📌 固定日程 | ${doneMark} |`;
    }
    if (slot.slotLabel === "定点任务") {
      return `| ${slot.start}–${slot.end} | ${formatHours(slot.hours)} | ${slot.title} | - | ⏰ 定点任务 | ${doneMark} |`;
    }
    const note =
      slot.slotLabel === "严重加班"
        ? "🚨 严重加班（>8h）"
        : slot.slotLabel === "加班"
          ? "⚠️ 加班时段"
          : slot.slotLabel;

    let displayTitle = slot.title;
    if (
      slot.taskTotalHours &&
      slot.taskCumulativeHours !== undefined &&
      slot.taskProgressPct !== undefined
    ) {
      const isSplitOrPartial =
        (slotCountByTaskId.get(slot.taskId) || 0) > 1 ||
        slot.taskCumulativeHours < slot.taskTotalHours ||
        slot.hours < slot.taskTotalHours;
      if (isSplitOrPartial) {
        displayTitle = `${slot.title} \`${slot.taskProgressPct}%\``;
      }
    }

    return `| ${slot.start}–${slot.end} | ${formatHours(slot.hours)} | ${displayTitle} | [${slot.priority || "P1"}] | ${note} | ${doneMark} |`;
  });

  const warnLine =
    day.loadStatus === "severe"
      ? `\n\n> [!CAUTION] 当日超负荷提醒\n> 今日排期合计 **${formatHours(day.totalHours)}**，已超过 **${config.warnHours}h** 严重警戒线，晚间已安排加班时段，建议评估是否调整截止日期或寻求协助。`
      : day.loadStatus === "overtime"
        ? `\n\n> [!WARNING] 当日加班提醒\n> 为保证临期任务不逾期，今日已安排必要加班时段（合计 **${formatHours(day.totalHours)}**）。`
        : "";

  return `${header}\n\n| 时间段 | 时长 | 任务内容 | 优先级 | 时段说明 | 完成 |\n| :---: | :---: | :--- | :---: | :---: | :---: |\n${rows.join("\n")}${warnLine}`;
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
  const normFixed = (config.fixedTasks || []).map((f) => [
    f.id,
    Boolean(f.enabled),
    f.title.trim(),
    f.recurrence,
    f.startTime,
    f.endTime,
    f.anchorDate || "",
  ]);
  const normScheduled = (config.scheduledTasks || []).map((st) => [
    st.id,
    st.title.trim(),
    st.date,
    st.startTime,
    st.endTime,
    Boolean(st.completed),
  ]);
  const normDoneFixed = Object.keys(config.completedFixed || {})
    .filter((k) => config.completedFixed[k])
    .sort();
  const normTasks = (config.tasks || [])
    .filter((t) => t.title.trim().length > 0 && t.hours > 0)
    .map((t) => [
      t.id,
      t.title.trim(),
      t.priority,
      (t.ddl || "").trim(),
      roundQuarter(t.hours),
      Boolean(t.inserted),
      Boolean(t.completed),
    ]);
  const normChecked = checkedRecords
    .map((r) => [r.date, r.title.trim(), roundQuarter(r.hours)])
    .sort(
      (a, b) =>
        String(a[0]).localeCompare(String(b[0])) ||
        String(a[1]).localeCompare(String(b[1]))
    );
  return JSON.stringify({
    today,
    n: Number(config.normalHours) || 6,
    w: Number(config.warnHours) || 8,
    s: normSat,
    sc: normScheduled,
    f: normFixed,
    df: normDoneFixed,
    t: normTasks,
    c: normChecked,
  });
}

export function buildOrUpdatePlannerMarkdown(
  config: PlannerConfig,
  existingMarkdown?: string,
  todayOverride?: string,
  nowMinutesOverride?: number
): { markdown: string; plan: WorkPlanResult } {
  const checked = existingMarkdown
    ? extractCheckedRecordsFromMarkdown(existingMarkdown)
    : [];
  const plan = generateWorkPlan(
    config,
    checked,
    todayOverride,
    nowMinutesOverride
  );

  const syncedConfig: PlannerConfig = {
    ...config,
    syncedSig: computePlanSignature(config, checked, plan.today),
  };

  const alertsMd = renderAlertsMarkdown(plan);
  const todoMd = renderTodoSectionMarkdown(plan, syncedConfig);
  const scheduleMd = renderScheduleSectionMarkdown(plan, syncedConfig);
  const configJson = JSON.stringify(syncedConfig, null, 2);

  let titleLine = "# 工作待办与日程排期";
  if (existingMarkdown) {
    const h1Match = /^#\s+.+$/m.exec(existingMarkdown);
    if (h1Match) titleLine = h1Match[0];
  }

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
    scheduledTasks: [],
    fixedTasks: DEFAULT_FIXED_TASKS.map((f) => ({ ...f })),
    completedFixed: {},
    tasks: [],
  };
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== "object") return fallback;

    let fixedTasks: FixedRoutineTask[];
    if (Array.isArray(parsed.fixedTasks)) {
      fixedTasks = parsed.fixedTasks.map(
        (f: Record<string, unknown>, idx: number) => ({
          id: String(f.id || `fx-${idx + 1}`),
          enabled: typeof f.enabled === "boolean" ? f.enabled : true,
          title: String(f.title || ""),
          recurrence: (typeof f.recurrence === "string"
            ? f.recurrence
            : "weekly-end") as FixedRecurrence,
          startTime:
            typeof f.startTime === "string" && f.startTime.trim()
              ? f.startTime.trim()
              : "17:00",
          endTime:
            typeof f.endTime === "string" && f.endTime.trim()
              ? f.endTime.trim()
              : "17:30",
          anchorDate:
            typeof f.anchorDate === "string" && f.anchorDate.trim()
              ? f.anchorDate.trim()
              : undefined,
        })
      );
    } else {
      // Migrate legacy fixedRoutines if present
      const legacy =
        parsed.fixedRoutines && typeof parsed.fixedRoutines === "object"
          ? (parsed.fixedRoutines as Record<string, unknown>)
          : {};
      fixedTasks = DEFAULT_FIXED_TASKS.map((d) => {
        if (d.id === "fx-weekly-report" && typeof legacy.weeklyReportEnabled === "boolean") {
          return { ...d, enabled: legacy.weeklyReportEnabled };
        }
        if (d.id === "fx-group-meeting") {
          return {
            ...d,
            enabled:
              typeof legacy.groupMeetingEnabled === "boolean"
                ? legacy.groupMeetingEnabled
                : d.enabled,
            anchorDate:
              typeof legacy.groupMeetingAnchorDate === "string"
                ? legacy.groupMeetingAnchorDate
                : d.anchorDate,
          };
        }
        return { ...d };
      });
    }

    const scheduledTasks: ScheduledTask[] = Array.isArray(parsed.scheduledTasks)
      ? parsed.scheduledTasks.map(
          (st: Record<string, unknown>, idx: number) => ({
            id: String(st.id || `sc-${idx + 1}`),
            title: String(st.title || ""),
            date:
              typeof st.date === "string" && st.date.trim()
                ? st.date.trim()
                : getTodayDateStr(),
            startTime:
              typeof st.startTime === "string" && st.startTime.trim()
                ? st.startTime.trim()
                : "14:00",
            endTime:
              typeof st.endTime === "string" && st.endTime.trim()
                ? st.endTime.trim()
                : "15:00",
            completed: Boolean(st.completed),
          })
        )
      : [];

    return {
      normalHours: Number(parsed.normalHours) || 6,
      warnHours: Number(parsed.warnHours) || 8,
      satOverrides:
        parsed.satOverrides && typeof parsed.satOverrides === "object"
          ? parsed.satOverrides
          : {},
      scheduledTasks,
      fixedTasks,
      completedFixed:
        parsed.completedFixed && typeof parsed.completedFixed === "object"
          ? parsed.completedFixed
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
            hours: Math.max(1 / 12, Number(t.hours) || 1),
            inserted: Boolean(t.inserted),
            completed: Boolean(t.completed),
          }))
        : [],
      syncedSig:
        typeof parsed.syncedSig === "string" ? parsed.syncedSig : undefined,
    };
  } catch {
    return fallback;
  }
}

export function createDefaultPlannerConfig(
  todayOverride?: string
): PlannerConfig {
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
    scheduledTasks: [],
    fixedTasks: DEFAULT_FIXED_TASKS.map((f) => ({ ...f })),
    completedFixed: {},
    tasks: [
      {
        id: "t1",
        title: "本周核心功能联调与交付",
        priority: "P0",
        ddl: nextWorkDay(2),
        hours: 6,
        inserted: false,
        completed: false,
      },
      {
        id: "t2",
        title: "需求评审文档整理与同步",
        priority: "P1",
        ddl: nextWorkDay(1),
        hours: 3,
        inserted: false,
        completed: false,
      },
      {
        id: "t3",
        title: "长期代码整理与文档沉淀",
        priority: "P2",
        ddl: "",
        hours: 2,
        inserted: false,
        completed: false,
      },
    ],
  };
}
