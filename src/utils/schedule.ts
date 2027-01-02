import type {
  AcademicModule,
  AcademicSubject,
  CalendarEventItem,
  CanvasAssignmentItem,
  ChecklistCategory,
  ExamItem,
  HabitItem,
  HabitLogsMap,
  RecurrenceFrequency,
  StudyWorkType,
  TaskHistoryEntry,
  TodoTaskItem,
} from '../types';

const HTML_ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
};

/**
 * Safely converts Canvas HTML descriptions into clean readable plain text
 * without touching DOM/innerHTML.
 */
export function stripHtmlToText(html: string | null | undefined): string {
  if (!html || typeof html !== 'string') return '';

  const withBreaks = html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ');

  const withoutTags = withBreaks.replace(/<[^>]+>/g, ' ');
  const decoded = withoutTags.replace(
    /&(amp|lt|gt|quot|#39|nbsp);/g,
    (match) => HTML_ENTITY_MAP[match] ?? ' '
  );

  return decoded
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * Returns true only when an assignment actually contains a readable text description.
 */
export function hasMeaningfulDescription(html: string | null | undefined): boolean {
  const plain = stripHtmlToText(html);
  return plain.length >= 4;
}

/**
 * Builds an RFC 5545 RRULE string compatible with Google Calendar's events.insert `recurrence` array.
 */
export function buildRRule(
  frequency: RecurrenceFrequency,
  dateStr?: string
): string | undefined {
  if (frequency === 'none') return undefined;
  if (frequency === 'daily') return 'RRULE:FREQ=DAILY';
  if (frequency === 'biweekly') {
    const dayCode = getWeekdayRRuleCode(dateStr);
    return dayCode
      ? `RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=${dayCode}`
      : 'RRULE:FREQ=WEEKLY;INTERVAL=2';
  }
  if (frequency === 'weekly') {
    const dayCode = getWeekdayRRuleCode(dateStr);
    return dayCode ? `RRULE:FREQ=WEEKLY;BYDAY=${dayCode}` : 'RRULE:FREQ=WEEKLY';
  }
  if (frequency === 'monthly') return 'RRULE:FREQ=MONTHLY';
  return undefined;
}

const RRULE_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
const HUMAN_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function getWeekdayIndex(dateStr?: string): number | null {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dt = new Date(year, month, day);
  return Number.isNaN(dt.getTime()) ? null : dt.getDay();
}

function getWeekdayRRuleCode(dateStr?: string): string | null {
  const idx = getWeekdayIndex(dateStr);
  return idx === null ? null : RRULE_DAYS[idx];
}

export function formatRRuleHuman(rrule?: string, fallbackDate?: string): string {
  if (!rrule) return '';
  const upper = rrule.toUpperCase();
  if (upper.includes('FREQ=DAILY')) return 'Repeats daily';
  if (upper.includes('FREQ=MONTHLY')) return 'Repeats monthly';
  if (upper.includes('FREQ=WEEKLY')) {
    const interval2 = upper.includes('INTERVAL=2');
    const byDayMatch = /BYDAY=([A-Z]{2})/.exec(upper);
    let dayLabel = '';
    if (byDayMatch) {
      const idx = RRULE_DAYS.indexOf(byDayMatch[1] as (typeof RRULE_DAYS)[number]);
      if (idx >= 0) dayLabel = ` · ${HUMAN_DAYS[idx]}`;
    } else if (fallbackDate) {
      const idx = getWeekdayIndex(fallbackDate);
      if (idx !== null) dayLabel = ` · ${HUMAN_DAYS[idx]}`;
    }
    return interval2 ? `Repeats every 2 weeks${dayLabel}` : `Repeats weekly${dayLabel}`;
  }
  return 'Repeats';
}

export function inferFrequencyFromRRule(rrule?: string): RecurrenceFrequency {
  if (!rrule) return 'none';
  const upper = rrule.toUpperCase();
  if (upper.includes('FREQ=DAILY')) return 'daily';
  if (upper.includes('FREQ=MONTHLY')) return 'monthly';
  if (upper.includes('FREQ=WEEKLY') && upper.includes('INTERVAL=2')) return 'biweekly';
  if (upper.includes('FREQ=WEEKLY')) return 'weekly';
  return 'none';
}

/**
 * Formats an event time span concisely (e.g. "3:30 PM – 4:30 PM" or "All day").
 */
export function formatEventTimeRange(
  event: Pick<CalendarEventItem, 'start' | 'end' | 'isAllDay' | 'isReminder' | 'workType'>
): string {
  if (event.isReminder) return 'Day reminder';
  if (event.isAllDay) return 'All day';
  const startDt = new Date(event.start);
  const endDt = new Date(event.end);
  const fmt = (d: Date) =>
    d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  if (event.workType === 'submission' && !Number.isNaN(endDt.getTime())) {
    return `Due ${fmt(endDt)}`;
  }

  if (Number.isNaN(startDt.getTime())) return event.start;
  if (Number.isNaN(endDt.getTime())) return fmt(startDt);
  return `${fmt(startDt)} – ${fmt(endDt)}`;
}

/**
 * Formats a due date into concise human text plus urgency level.
 */
export function formatDueStatus(
  dueIso: string | null,
  now: Date = new Date()
): { label: string; urgency: 'overdue' | 'soon' | 'normal' | 'none' } {
  if (!dueIso) return { label: 'No due date', urgency: 'none' };
  const due = new Date(dueIso);
  if (Number.isNaN(due.getTime())) return { label: dueIso, urgency: 'none' };

  const diffMs = due.getTime() - now.getTime();
  const diffHours = diffMs / (1000 * 60 * 60);
  const timeText = due.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });

  if (diffMs < 0) {
    return { label: `Overdue · ${shortDateOnly(due)}`, urgency: 'overdue' };
  }
  const shortDate = shortDateOnly(due);
  if (diffHours <= 48) {
    return { label: `${shortDate}, ${timeText}`, urgency: 'soon' };
  }
  return { label: `${shortDate}, ${timeText}`, urgency: 'normal' };
}

function shortDateOnly(dt: Date): string {
  return dt.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Formats an optional YYYY-MM-DD or ISO due string into consistent "Dec 11" style text.
 */
export function formatShortDueDate(dueIsoOrDate?: string): string {
  if (!dueIsoOrDate) return '';
  const dt =
    dueIsoOrDate.length === 10
      ? new Date(`${dueIsoOrDate}T12:00:00`)
      : new Date(dueIsoOrDate);
  if (Number.isNaN(dt.getTime())) return dueIsoOrDate;
  return shortDateOnly(dt);
}

/**
 * Classifies a Google TaskList title into one of the two user checklists.
 */
export function classifyChecklistCategory(listTitle: string): ChecklistCategory {
  const normalized = listTitle.toLowerCase();
  if (
    normalized.includes('study') ||
    (normalized.includes('uni') && !normalized.includes('daily')) ||
    normalized.includes('school') ||
    normalized.includes('class') ||
    normalized.includes('course') ||
    normalized.includes('homework') ||
    normalized.includes('project') ||
    /\bwork\b/.test(normalized)
  ) {
    return 'study_uni';
  }
  return 'daily_life';
}

export function sortAssignmentsByDue(assignments: CanvasAssignmentItem[]): CanvasAssignmentItem[] {
  return [...assignments].sort((a, b) => {
    if (!a.dueAt && !b.dueAt) return 0;
    if (!a.dueAt) return 1;
    if (!b.dueAt) return -1;
    return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();
  });
}

export function addMinutesToTimeString(dateStr: string, timeStr: string, minutesToAdd: number): { date: string; time: string } {
  const dt = new Date(`${dateStr}T${timeStr}:00`);
  if (Number.isNaN(dt.getTime())) {
    return { date: dateStr, time: timeStr };
  }
  dt.setMinutes(dt.getMinutes() + minutesToAdd);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}` };
}

export function normalizeParsedCanvasAssignment(
  raw: {
    courseCode?: string;
    courseName?: string;
    title?: string;
    dueAt?: string | null;
    pointsPossible?: number | null;
    description?: string | null;
    submitted?: boolean;
    submittedAt?: string | null;
    personalNote?: string | null;
  },
  index: number
): CanvasAssignmentItem {
  const rawDescription = raw.description ?? '';
  const plainDescription = stripHtmlToText(rawDescription);
  const hasDescription = hasMeaningfulDescription(rawDescription);

  const normalizedDueAt =
    typeof raw.dueAt === 'string' && raw.dueAt.trim() && raw.dueAt.trim().toLowerCase() !== 'null'
      ? raw.dueAt.trim()
      : null;

  const normalizedSubmittedAt =
    typeof raw.submittedAt === 'string' && raw.submittedAt.trim()
      ? raw.submittedAt.trim()
      : undefined;

  const normalizedNote =
    typeof raw.personalNote === 'string' && raw.personalNote.trim()
      ? raw.personalNote.trim()
      : undefined;

  return {
    id: `pasted-canvas-${Date.now()}-${index}`,
    courseId: raw.courseCode || `course-${index}`,
    courseCode: (raw.courseCode || 'COURSE').trim(),
    courseName: (raw.courseName || raw.courseCode || 'Course').trim(),
    title: (raw.title || 'Untitled Assignment').trim(),
    dueAt: normalizedDueAt,
    pointsPossible:
      typeof raw.pointsPossible === 'number' && !Number.isNaN(raw.pointsPossible) && raw.pointsPossible >= 0
        ? raw.pointsPossible
        : null,
    rawDescription,
    plainDescription,
    hasDescription,
    ...(raw.submitted ? { submitted: true } : {}),
    ...(normalizedSubmittedAt ? { submittedAt: normalizedSubmittedAt } : {}),
    ...(normalizedNote ? { personalNote: normalizedNote } : {}),
    source: 'canvas',
  };
}

export function toLocalDateKey(dateOrIso: Date | string): string {
  if (typeof dateOrIso === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateOrIso)) return dateOrIso;
    const utcMidnightMatch = /^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.000)?Z$/.exec(
      dateOrIso.trim()
    );
    if (utcMidnightMatch) return utcMidnightMatch[1];
    const dt = new Date(dateOrIso);
    if (Number.isNaN(dt.getTime())) return dateOrIso.slice(0, 10);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
      dt.getDate()
    ).padStart(2, '0')}`;
  }
  return `${dateOrIso.getFullYear()}-${String(dateOrIso.getMonth() + 1).padStart(2, '0')}-${String(
    dateOrIso.getDate()
  ).padStart(2, '0')}`;
}

export function getWeekDates(anchorDate: Date): Date[] {
  const start = new Date(anchorDate);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - start.getDay());
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
}

export function getRangeForCalendarView(
  anchorDate: Date,
  mode: 'day' | 'week' | 'schedule'
): { timeMin: string; timeMax: string } {
  const start = new Date(anchorDate);
  start.setHours(0, 0, 0, 0);

  if (mode === 'day') {
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { timeMin: start.toISOString(), timeMax: end.toISOString() };
  }

  if (mode === 'week') {
    const week = getWeekDates(start);
    const weekStart = week[0];
    const weekEnd = new Date(week[6]);
    weekEnd.setDate(weekEnd.getDate() + 1);
    return { timeMin: weekStart.toISOString(), timeMax: weekEnd.toISOString() };
  }

  const end = new Date(start);
  end.setDate(end.getDate() + 21);
  return { timeMin: start.toISOString(), timeMax: end.toISOString() };
}

export function parseLocalDateKey(dateKey: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) return new Date();
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const parsed = new Date(y, m - 1, d, 12, 0, 0);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

export function isTodayInCalendarView(
  anchorDate: Date,
  mode: 'day' | 'week',
  todayKey: string
): boolean {
  if (mode === 'day') {
    return toLocalDateKey(anchorDate) === todayKey;
  }
  return getWeekDates(anchorDate).some((day) => toLocalDateKey(day) === todayKey);
}

/**
 * Maps a real calendar date to its month week number (1..5):
 * Days 1-7 = Week 1, 8-14 = Week 2, 15-21 = Week 3, 22-28 = Week 4,
 * and days past day 28 (29-31, or 0 days in non-leap Feb, 1 in leap Feb) = Week 5.
 * Keeps habit cycles locked to exact calendar months and leap years (~4.34524 weeks/month).
 */
export function getHabitMonthWeekNumber(date: Date): 1 | 2 | 3 | 4 | 5 {
  const dayOfMonth = date.getDate();
  if (dayOfMonth <= 7) return 1;
  if (dayOfMonth <= 14) return 2;
  if (dayOfMonth <= 21) return 3;
  if (dayOfMonth <= 28) return 4;
  return 5;
}

export interface HabitWeekHeaderSegment {
  key: string;
  monthIndex: number;
  weekNumber: 1 | 2 | 3 | 4 | 5;
  colSpan: number;
}

export function getHabitWeekSegments(dates: Date[]): HabitWeekHeaderSegment[] {
  const segments: HabitWeekHeaderSegment[] = [];
  for (const date of dates) {
    const monthIndex = date.getMonth();
    const weekNumber = getHabitMonthWeekNumber(date);
    const last = segments[segments.length - 1];
    if (last && last.monthIndex === monthIndex && last.weekNumber === weekNumber) {
      last.colSpan += 1;
    } else {
      segments.push({
        key: `${date.getFullYear()}-${monthIndex + 1}-w${weekNumber}-${segments.length}`,
        monthIndex,
        weekNumber,
        colSpan: 1,
      });
    }
  }
  return segments;
}

export function getDaysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export interface HabitMonthWeekWindow {
  year: number;
  monthIndex: number;
  weekNumber: 1 | 2 | 3 | 4 | 5;
  dates: Date[];
}

/**
 * Returns the exact month-week window for a habit tracker offset from todayKey:
 * Weeks 1-4 always span 7 days (1-7, 8-14, 15-21, 22-28), while Week 5 covers
 * only the remaining days past week 4 (29-31, 29-30, leap Feb 29, or omitted in 28-day Feb).
 */
export function getHabitMonthWeekWindow(
  todayKey: string,
  weekShift: number
): HabitMonthWeekWindow {
  const anchor = parseLocalDateKey(todayKey);
  let year = anchor.getFullYear();
  let monthIndex = anchor.getMonth();
  let weekNumber: 1 | 2 | 3 | 4 | 5 = getHabitMonthWeekNumber(anchor);

  const monthWeeksCount = (y: number, m: number): 4 | 5 =>
    getDaysInMonth(y, m) > 28 ? 5 : 4;

  let remaining = Math.trunc(weekShift);
  while (remaining > 0) {
    const maxWeeks = monthWeeksCount(year, monthIndex);
    if (weekNumber < maxWeeks) {
      weekNumber = (weekNumber + 1) as 1 | 2 | 3 | 4 | 5;
    } else {
      monthIndex += 1;
      if (monthIndex > 11) {
        monthIndex = 0;
        year += 1;
      }
      weekNumber = 1;
    }
    remaining -= 1;
  }

  while (remaining < 0) {
    if (weekNumber > 1) {
      weekNumber = (weekNumber - 1) as 1 | 2 | 3 | 4 | 5;
    } else {
      monthIndex -= 1;
      if (monthIndex < 0) {
        monthIndex = 11;
        year -= 1;
      }
      weekNumber = monthWeeksCount(year, monthIndex);
    }
    remaining += 1;
  }

  const startDay = (weekNumber - 1) * 7 + 1;
  const endDay = Math.min(weekNumber * 7, getDaysInMonth(year, monthIndex));
  const dates: Date[] = [];
  for (let d = startDay; d <= endDay; d += 1) {
    dates.push(new Date(year, monthIndex, d, 12, 0, 0));
  }

  return {
    year,
    monthIndex,
    weekNumber,
    dates,
  };
}

export interface HabitMonthWeekGroup {
  weekNumber: 1 | 2 | 3 | 4 | 5;
  dates: Date[];
}

/**
 * Safely shifts a calendar (year, monthIndex) pair by any integer month delta.
 */
export function shiftMonth(
  year: number,
  monthIndex: number,
  delta: number
): { year: number; monthIndex: number } {
  const total = year * 12 + monthIndex + Math.trunc(delta);
  const nextYear = Math.floor(total / 12);
  const nextMonthIndex = ((total % 12) + 12) % 12;
  return { year: nextYear, monthIndex: nextMonthIndex };
}

/**
 * Groups every real calendar day of a month into Weeks 1–4 (7 days each)
 * plus an optional Week 5 (days 29–31 / 29–30 / leap Feb 29, omitted in 28-day Feb).
 */
export function getHabitMonthWeeks(
  year: number,
  monthIndex: number
): HabitMonthWeekGroup[] {
  const totalDays = getDaysInMonth(year, monthIndex);
  const groups: HabitMonthWeekGroup[] = [];
  for (let weekNumber = 1 as 1 | 2 | 3 | 4 | 5; weekNumber <= 5; weekNumber = (weekNumber + 1) as 1 | 2 | 3 | 4 | 5) {
    const startDay = (weekNumber - 1) * 7 + 1;
    if (startDay > totalDays) break;
    const endDay = Math.min(weekNumber * 7, totalDays);
    const dates: Date[] = [];
    for (let d = startDay; d <= endDay; d += 1) {
      dates.push(new Date(year, monthIndex, d, 12, 0, 0));
    }
    groups.push({ weekNumber, dates });
  }
  return groups;
}

/**
 * Updates a habit's default repeating weekdays and clears per-date overrides
 * for that weekday from the start of the edited month onward so the entire
 * repeating pattern (including future months & Week 5) stays consistent.
 */
export function buildHabitWeekdayToggleUpdate(
  habit: HabitItem,
  weekday: number,
  nextScheduled: boolean,
  currentOverrides: HabitScheduleOverridesMap,
  fromYear: number,
  fromMonthIndex: number
): { days: number[]; overrides: HabitScheduleOverridesMap } {
  const nextDays = nextScheduled
    ? Array.from(new Set([...habit.days, weekday])).sort((a, b) => a - b)
    : habit.days.filter((d) => d !== weekday);

  const monthStartKey = `${fromYear}-${String(fromMonthIndex + 1).padStart(2, '0')}-01`;
  const prefix = `${habit.id}|`;
  const nextOverrides: HabitScheduleOverridesMap = {};
  for (const [key, val] of Object.entries(currentOverrides)) {
    if (key.startsWith(prefix)) {
      const dateKey = key.slice(prefix.length);
      if (dateKey >= monthStartKey && parseLocalDateKey(dateKey).getDay() === weekday) {
        continue;
      }
    }
    nextOverrides[key] = val;
  }

  return { days: nextDays, overrides: nextOverrides };
}

/**
 * Duplicates a source month's effective habit schedule into the following month:
 * - Weeks 1–4 match by (weekNumber, weekday) so each weekday keeps its slot.
 * - Week 5 (days 29–31, variable length or absent in 28-day Feb) copies the
 *   source month's Week 5 weekday when available, otherwise falls back to the
 *   habit's repeating weekday majority across Weeks 1–4 (>= 3 of 4 weeks).
 */
export function copyHabitMonthPatternToNextMonth(
  habits: HabitItem[],
  currentOverrides: HabitScheduleOverridesMap,
  sourceYear: number,
  sourceMonthIndex: number
): { targetYear: number; targetMonthIndex: number; overrides: HabitScheduleOverridesMap } {
  const { year: targetYear, monthIndex: targetMonthIndex } = shiftMonth(
    sourceYear,
    sourceMonthIndex,
    1
  );
  const sourceWeeks = getHabitMonthWeeks(sourceYear, sourceMonthIndex);
  const targetWeeks = getHabitMonthWeeks(targetYear, targetMonthIndex);
  const targetPrefix = `${targetYear}-${String(targetMonthIndex + 1).padStart(2, '0')}-`;

  // Start by removing any existing overrides in the target month so copy is deterministic
  const nextOverrides: HabitScheduleOverridesMap = {};
  for (const [key, val] of Object.entries(currentOverrides)) {
    const sep = key.lastIndexOf('|');
    if (sep > 0 && key.slice(sep + 1).startsWith(targetPrefix)) {
      continue;
    }
    nextOverrides[key] = val;
  }

  for (const habit of habits) {
    const weekDaySlot = new Map<string, boolean>();
    const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];

    for (const wk of sourceWeeks) {
      for (const dt of wk.dates) {
        const wd = dt.getDay();
        const scheduled = isHabitScheduledOnDate(habit, dt, currentOverrides);
        weekDaySlot.set(`${wk.weekNumber}:${wd}`, scheduled);
        if (wk.weekNumber <= 4 && scheduled) {
          weekdayCounts[wd] += 1;
        }
      }
    }

    for (const wk of targetWeeks) {
      for (const dt of wk.dates) {
        const wd = dt.getDay();
        const baseScheduled = habit.days.includes(wd);
        let desired: boolean;
        if (wk.weekNumber <= 4) {
          desired = weekDaySlot.get(`${wk.weekNumber}:${wd}`) ?? baseScheduled;
        } else if (weekDaySlot.has(`5:${wd}`)) {
          desired = weekDaySlot.get(`5:${wd}`)!;
        } else {
          desired = weekdayCounts[wd] >= 3;
        }
        if (desired !== baseScheduled) {
          nextOverrides[getHabitScheduleOverrideKey(habit.id, toLocalDateKey(dt))] =
            desired;
        }
      }
    }
  }

  return { targetYear, targetMonthIndex, overrides: nextOverrides };
}

/**
 * Toggles a single habit date override and automatically duplicates that habit's
 * effective month pattern into the next month (handling unequal Week 5 via
 * source Week 5 weekday when available, otherwise majority >= 3 of Weeks 1–4).
 * Redundant overrides matching the habit's repeating weekday default are pruned.
 */
export function buildHabitDateToggleWithAutoSync(
  habit: HabitItem,
  dateKey: string,
  nextScheduled: boolean,
  currentOverrides: HabitScheduleOverridesMap
): HabitScheduleOverridesMap {
  const editedDate = parseLocalDateKey(dateKey);
  const sourceYear = editedDate.getFullYear();
  const sourceMonthIndex = editedDate.getMonth();
  const editedWeekday = editedDate.getDay();

  // First apply the single-date edit cleanly (prune if matching default weekday rule)
  const workingOverrides: HabitScheduleOverridesMap = { ...currentOverrides };
  const editKey = getHabitScheduleOverrideKey(habit.id, dateKey);
  if (nextScheduled === habit.days.includes(editedWeekday)) {
    delete workingOverrides[editKey];
  } else {
    workingOverrides[editKey] = nextScheduled;
  }

  // Automatically sync just this habit's month pattern into the next month
  const { year: targetYear, monthIndex: targetMonthIndex } = shiftMonth(
    sourceYear,
    sourceMonthIndex,
    1
  );
  const sourceWeeks = getHabitMonthWeeks(sourceYear, sourceMonthIndex);
  const targetWeeks = getHabitMonthWeeks(targetYear, targetMonthIndex);
  const habitPrefix = `${habit.id}|`;
  const targetPrefix = `${targetYear}-${String(targetMonthIndex + 1).padStart(2, '0')}-`;

  const nextOverrides: HabitScheduleOverridesMap = {};
  for (const [key, val] of Object.entries(workingOverrides)) {
    if (key.startsWith(habitPrefix) && key.slice(habitPrefix.length).startsWith(targetPrefix)) {
      continue;
    }
    nextOverrides[key] = val;
  }

  const weekDaySlot = new Map<string, boolean>();
  const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];

  for (const wk of sourceWeeks) {
    for (const dt of wk.dates) {
      const wd = dt.getDay();
      const scheduled = isHabitScheduledOnDate(habit, dt, workingOverrides);
      weekDaySlot.set(`${wk.weekNumber}:${wd}`, scheduled);
      if (wk.weekNumber <= 4 && scheduled) {
        weekdayCounts[wd] += 1;
      }
    }
  }

  for (const wk of targetWeeks) {
    for (const dt of wk.dates) {
      const wd = dt.getDay();
      const baseScheduled = habit.days.includes(wd);
      let desired: boolean;
      if (wk.weekNumber <= 4) {
        desired = weekDaySlot.get(`${wk.weekNumber}:${wd}`) ?? baseScheduled;
      } else if (weekDaySlot.has(`5:${wd}`)) {
        desired = weekDaySlot.get(`5:${wd}`)!;
      } else {
        desired = weekdayCounts[wd] >= 3;
      }
      if (desired !== baseScheduled) {
        nextOverrides[getHabitScheduleOverrideKey(habit.id, toLocalDateKey(dt))] = desired;
      }
    }
  }

  return nextOverrides;
}

/**
 * Shifts a local YYYY-MM-DD key by an integer number of days without UTC drift.
 */
export function shiftDateKey(dateKey: string, daysDelta: number): string {
  const dt = parseLocalDateKey(dateKey);
  dt.setDate(dt.getDate() + Math.trunc(daysDelta));
  return toLocalDateKey(dt);
}

/**
 * Shifts a calendar event's start/end strings onto `newDateKey` while preserving
 * its local time-of-day, duration, all-day, or reminder structure.
 */
export function shiftCalendarEventToDate(
  event: CalendarEventItem,
  newDateKey: string
): CalendarEventItem {
  if (event.isAllDay) {
    const startKey = toLocalDateKey(event.start);
    const endKey = toLocalDateKey(event.end || event.start);
    const spanDays =
      startKey && endKey && endKey > startKey
        ? Math.max(
            0,
            Math.round(
              (parseLocalDateKey(endKey).getTime() -
                parseLocalDateKey(startKey).getTime()) /
                86_400_000
            )
          )
        : 0;
    return {
      ...event,
      start: newDateKey,
      end: spanDays > 0 ? shiftDateKey(newDateKey, spanDays) : newDateKey,
    };
  }
  if (event.isReminder) {
    const reminderIso = new Date(`${newDateKey}T09:00:00`).toISOString();
    return {
      ...event,
      start: reminderIso,
      end: reminderIso,
    };
  }
  const startDt = new Date(event.start);
  const endDt = new Date(event.end);
  const durationMs =
    !Number.isNaN(startDt.getTime()) &&
    !Number.isNaN(endDt.getTime()) &&
    endDt.getTime() > startDt.getTime()
      ? endDt.getTime() - startDt.getTime()
      : 60 * 60 * 1000;
  const [y, m, d] = newDateKey.split('-').map(Number);
  const shiftedStart = new Date(
    y,
    (m || 1) - 1,
    d || 1,
    Number.isNaN(startDt.getTime()) ? 9 : startDt.getHours(),
    Number.isNaN(startDt.getTime()) ? 0 : startDt.getMinutes(),
    0,
    0
  );
  const shiftedEnd = new Date(shiftedStart.getTime() + durationMs);
  return {
    ...event,
    start: shiftedStart.toISOString(),
    end: shiftedEnd.toISOString(),
  };
}

export interface OverdueTaskContext {
  events?: CalendarEventItem[];
  assignments?: CanvasAssignmentItem[];
  history?: TaskHistoryEntry[];
  allTasks?: TodoTaskItem[];
}

function isTaskCoveredBySubmittedAssignment(
  task: Pick<TodoTaskItem, 'title' | 'category' | 'workType'>,
  assignments: CanvasAssignmentItem[],
  allTasks: TodoTaskItem[],
  history: TaskHistoryEntry[]
): boolean {
  if (assignments.length === 0) return false;
  if (task.category !== 'study_uni' && task.workType !== 'assignment') return false;
  const taskRawKey = normalizeKey(task.title);
  const taskCleanKey = normalizeTaskEventLinkKey(task.title);
  if (!taskRawKey && !taskCleanKey) return false;
  const taskExplicitCode = extractCourseCodeFromText(task.title);

  for (const assignment of assignments) {
    const isCompleted =
      Boolean(assignment.submitted) ||
      resolveAssignmentCompletion(assignment, allTasks, history).isCompleted;
    if (!isCompleted) continue;

    const assignTitleKey = normalizeKey(assignment.title);
    const assignCleanKey = normalizeTaskEventLinkKey(assignment.title);
    const titleMatched =
      (assignTitleKey.length >= 4 &&
        (taskRawKey.includes(assignTitleKey) || taskCleanKey.includes(assignTitleKey))) ||
      (assignCleanKey.length >= 4 &&
        (taskCleanKey.includes(assignCleanKey) || taskRawKey.includes(assignCleanKey)));
    if (!titleMatched) continue;

    if (taskExplicitCode && !isGenericCourseLabel(assignment.courseCode)) {
      if (normalizeKey(taskExplicitCode) !== normalizeKey(assignment.courseCode)) {
        continue;
      }
    }
    return true;
  }
  return false;
}

/**
 * Finds To-Do study/work tasks linked to a Canvas assignment by title and course code.
 */
export function findTasksMatchingAssignment(
  assignment: CanvasAssignmentItem,
  tasks: TodoTaskItem[]
): TodoTaskItem[] {
  const assignTitleKey = normalizeKey(assignment.title);
  const assignCleanKey = normalizeTaskEventLinkKey(assignment.title);
  if (!assignTitleKey && !assignCleanKey) return [];
  const courseCode = isGenericCourseLabel(assignment.courseCode)
    ? ''
    : normalizeKey(assignment.courseCode);

  return tasks.filter((task) => {
    if (task.category !== 'study_uni' && task.workType !== 'assignment') return false;
    const taskRawKey = normalizeKey(task.title);
    const taskCleanKey = normalizeTaskEventLinkKey(task.title);
    const titleMatched =
      (assignTitleKey.length >= 4 &&
        (taskRawKey.includes(assignTitleKey) || taskCleanKey.includes(assignTitleKey))) ||
      (assignCleanKey.length >= 4 &&
        (taskCleanKey.includes(assignCleanKey) || taskRawKey.includes(assignCleanKey)));
    if (!titleMatched) return false;
    if (courseCode) {
      const explicitCode = extractCourseCodeFromText(task.title);
      if (explicitCode && normalizeKey(explicitCode) !== courseCode) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Returns true ONLY when an uncompleted scheduled task's due date is strictly
 * before todayKey and it is not already covered by a rescheduled paired calendar
 * event (>= todayKey) or a submitted Canvas assignment.
 * Today's tasks and unscheduled tasks are never marked missed/overdue.
 */
export function isTaskOverdue(
  task: TodoTaskItem,
  todayKey: string,
  context?: OverdueTaskContext
): boolean {
  if (task.completed) return false;
  if (!task.due || !task.due.trim()) return false;
  if (toLocalDateKey(task.due) >= todayKey) return false;

  if (context?.events && context.events.length > 0) {
    const pairedEvents = findPairedEventsForTask(task, context.events);
    if (pairedEvents.some((ev) => toLocalDateKey(ev.start) >= todayKey)) {
      return false;
    }
  }

  if (context?.assignments && context.assignments.length > 0) {
    if (
      isTaskCoveredBySubmittedAssignment(
        task,
        context.assignments,
        context.allTasks ?? [],
        context.history ?? []
      )
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Collects genuinely missed tasks (scheduled for a past date strictly before todayKey,
 * still uncompleted, not rescheduled onto today/future on Calendar, and not submitted
 * in Canvas). Sorted oldest due date first.
 */
export function getOverdueReviewTasks(
  tasks: TodoTaskItem[],
  todayKey: string,
  context?: OverdueTaskContext
): TodoTaskItem[] {
  const fullContext: OverdueTaskContext = {
    ...context,
    allTasks: context?.allTasks ?? tasks,
  };
  return tasks
    .filter((task) => isTaskOverdue(task, todayKey, fullContext))
    .sort((a, b) => {
      const aKey = toLocalDateKey(a.due!);
      const bKey = toLocalDateKey(b.due!);
      if (aKey !== bKey) return aKey.localeCompare(bKey);
      return a.title.localeCompare(b.title);
    });
}


export interface PositionedCalendarEvent {
  event: CalendarEventItem;
  topPct: number;
  heightPct: number;
  colIndex: number;
  colCount: number;
}

export function computeDayEventLayout(
  dayEvents: CalendarEventItem[],
  startHour = 6,
  endHour = 24
): PositionedCalendarEvent[] {
  const minWindow = startHour * 60;
  const maxWindow = endHour * 60;
  const totalMinutes = maxWindow - minWindow;
  if (totalMinutes <= 0) return [];

  const timed = dayEvents
    .filter((ev) => !ev.isAllDay && !ev.isReminder)
    .map((ev) => {
      const s = new Date(ev.start);
      const e = new Date(ev.end);
      const rawStartMin = Number.isNaN(s.getTime())
        ? minWindow
        : s.getHours() * 60 + s.getMinutes();
      const rawEndMin = Number.isNaN(e.getTime())
        ? rawStartMin + 60
        : e.getHours() * 60 + e.getMinutes();

      const clampedStart = Math.max(minWindow, Math.min(maxWindow - 15, rawStartMin));
      const clampedEnd = Math.max(clampedStart + 15, Math.min(maxWindow, rawEndMin));

      return {
        event: ev,
        startMin: clampedStart,
        endMin: clampedEnd,
      };
    })
    .sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);

  const positioned: PositionedCalendarEvent[] = [];
  let cluster: Array<{ event: CalendarEventItem; startMin: number; endMin: number; col: number }> = [];
  let clusterMaxEnd = -1;

  const flushCluster = () => {
    if (cluster.length === 0) return;
    const colCount = Math.max(...cluster.map((c) => c.col)) + 1;
    for (const item of cluster) {
      positioned.push({
        event: item.event,
        topPct: ((item.startMin - minWindow) / totalMinutes) * 100,
        heightPct: ((item.endMin - item.startMin) / totalMinutes) * 100,
        colIndex: item.col,
        colCount,
      });
    }
    cluster = [];
    clusterMaxEnd = -1;
  };

  for (const item of timed) {
    if (cluster.length > 0 && item.startMin >= clusterMaxEnd) {
      flushCluster();
    }

    const usedCols = new Set<number>();
    for (const active of cluster) {
      if (active.endMin > item.startMin) {
        usedCols.add(active.col);
      }
    }

    let col = 0;
    while (usedCols.has(col)) col += 1;

    cluster.push({ ...item, col });
    if (item.endMin > clusterMaxEnd) {
      clusterMaxEnd = item.endMin;
    }
  }

  flushCluster();
  return positioned;
}

export interface GoogleColorOption {
  id: string;
  name: string;
  hex: string;
}

export const GOOGLE_CALENDAR_COLORS: GoogleColorOption[] = [
  { id: '9', name: 'Blue', hex: '#2563EB' },
  { id: '6', name: 'Orange', hex: '#EA580C' },
  { id: '2', name: 'Green', hex: '#16A34A' },
  { id: '3', name: 'Purple', hex: '#7C3AED' },
  { id: '5', name: 'Gold', hex: '#CA8A04' },
  { id: '7', name: 'Cyan', hex: '#0891B2' },
  { id: '4', name: 'Rose', hex: '#DB2777' },
  { id: '10', name: 'Lime', hex: '#65A30D' },
  { id: '1', name: 'Indigo', hex: '#4F46E5' },
  { id: '8', name: 'Slate', hex: '#64748B' },
  { id: '11', name: 'Crimson', hex: '#B42323' },
];

export function getGoogleColorHex(colorId?: string): string {
  return (
    GOOGLE_CALENDAR_COLORS.find((c) => c.id === colorId)?.hex ?? '#2B5B9E'
  );
}

export function getModuleConnectedEcs(mod: AcademicModule): number {
  return mod.subjects.reduce(
    (sum, s) => sum + (Number.isFinite(s.ecs) && s.ecs > 0 ? s.ecs : 0),
    0
  );
}

const EXAM_NON_EXAM_GUARD_RE =
  /^(?:study\s+for|studying\s+for|prep(?:are|aration)?\s+for|work(?:ing)?\s+on)\b|\b(exam[\s,:/-]+(?:prep|preparation|review|inspection|inzage|nabespreking|q\s*&\s*a|qa|info|information|briefing|discussion|feedback|walkthrough|debrief|clinic|help|office\s*hours?)|review[\s,:/-]+(?:exam|test|midterm|final)|(?:prep|preparation|study|studying|review|practice|mock|trial|sample)\s+(?:for\s+)?(?:the\s+|a\s+|an\s+)?(?:midterm|exam|test|quiz|tentamen|hertentamen|herkansing|resit|retake|final)|no\s+exam|user\s+test(?:ing)?|unit\s+test(?:ing)?|play\s*test(?:ing)?|a\/b\s+test(?:ing)?|usability\s+test(?:ing)?|stress\s+test(?:ing)?|prototype\s+test(?:ing)?|field\s+test(?:ing)?|beta\s+test(?:ing)?|testing\b)\b/i;

const EXAM_TEST_TITLE_RE =
  /\b(exam|exams|midterm|oral\s+exam|written\s+exam|resit|retake|re-sit|re-exam|reexam|tentamen|hertentamen|herkansing|toets|quiz|written\s+test|interim\s+test|partial\s+test|test)\b|\bfinal\b(?!\s+(?:upload|submission|draft|due|project|presentation|demo|pitch|prototype|report|paper|essay|lecture|tutorial|workshop|seminar|review|feedback|session|reflection|poster|exhibition|showcase|check|deliverable|version|build|video|code|meeting|class|round|week))/i;

export function inferWorkTypeFromText(text: string): StudyWorkType {
  const lower = text.toLowerCase();
  if (EXAM_NON_EXAM_GUARD_RE.test(lower)) {
    if (/\b(submit|submission|submissions|turn in|hand in|upload|deadline|due date)\b/.test(lower)) {
      return 'submission';
    }
    if (/\b(study|studying|review|prep|prepare|preparation|practice|mock|trial|sample|reading|slides|notes|flashcards|revise|revision|self[- ]?study|zelfstudie)\b/.test(lower)) {
      return 'study';
    }
    return 'assignment';
  }
  if (EXAM_TEST_TITLE_RE.test(lower)) {
    return 'test';
  }
  if (
    /\b(submit|submission|submissions|turn in|hand in|upload|deadline|due date|final upload|final draft)\b/.test(
      lower
    )
  ) {
    return 'submission';
  }
  if (
    /\b(work on|assignment|problem set|pset|homework|hw|lab|report|essay|project|paper|draft|deliverable|benchmark|benchmarks|linkedin|resume|cv|portfolio|internship|job app|job application)\b/.test(
      lower
    )
  ) {
    return 'assignment';
  }
  if (
    /\b(study|studying|self[- ]?study|zelfstudie|review|prep|prepare|reading|slides|notes|flashcards|practice|revise|revision)\b/.test(
      lower
    )
  ) {
    return 'study';
  }
  if (/\b(lecture|class|seminar|tutorial|workshop|practicum|colloquium|hoorcollege|werkcollege|instructie)\b/.test(lower)) {
    return 'assignment';
  }
  return 'study';
}

export function matchSubjectInModules(
  text: string,
  modules: AcademicModule[],
  explicitSubjectId?: string
): { module: AcademicModule; subject: AcademicSubject } | null {
  if (explicitSubjectId) {
    for (const mod of modules) {
      const found = mod.subjects.find((s) => s.id === explicitSubjectId);
      if (found) return { module: mod, subject: found };
    }
  }

  const normalizedText = text.toLowerCase();
  const compactText = normalizedText.replace(/[^a-z0-9]/g, '');

  // Pass 1: Explicit course code matches (e.g. "CS 301", "P&PC", "MATH2" / "Maths 2", uppercase "IV")
  for (const mod of modules) {
    for (const sub of mod.subjects) {
      const trimmedCode = sub.code.trim();
      const codeCompact = trimmedCode.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (codeCompact.length >= 3 && compactText.includes(codeCompact)) {
        return { module: mod, subject: sub };
      }
      if (
        codeCompact.length === 2 &&
        /^[A-Z0-9]{2}$/.test(trimmedCode.replace(/[^A-Za-z0-9]/g, '')) &&
        trimmedCode === trimmedCode.toUpperCase()
      ) {
        const pattern = trimmedCode
          .split('')
          .map((ch) => (/[A-Z0-9]/.test(ch) ? escapeRegExp(ch) : `\\s*${escapeRegExp(ch)}\\s*`))
          .join('');
        const exactUpperRe = new RegExp(`\\b${pattern}\\b`);
        if (exactUpperRe.test(text)) {
          return { module: mod, subject: sub };
        }
      }
      const codeWithNum = /^([a-z]{3,})s?\s*(\d{1,3}[a-z]?)$/i.exec(trimmedCode);
      if (codeWithNum) {
        const aliasRe = new RegExp(
          `\\b${escapeRegExp(codeWithNum[1].toLowerCase())}s?\\s*${escapeRegExp(codeWithNum[2].toLowerCase())}\\b`,
          'i'
        );
        if (aliasRe.test(normalizedText)) {
          return { module: mod, subject: sub };
        }
      }
    }
  }

  // Pass 2: Full subject name match across all subjects (longest match wins)
  let bestFullMatch: { module: AcademicModule; subject: AcademicSubject; len: number } | null = null;
  for (const mod of modules) {
    for (const sub of mod.subjects) {
      const nameLower = sub.name.trim().toLowerCase();
      if (
        nameLower.length >= 4 &&
        normalizedText.includes(nameLower) &&
        (!bestFullMatch || nameLower.length > bestFullMatch.len)
      ) {
        bestFullMatch = { module: mod, subject: sub, len: nameLower.length };
      }
    }
  }
  if (bestFullMatch) {
    return { module: bestFullMatch.module, subject: bestFullMatch.subject };
  }

  // Pass 3: Uniqueness-weighted token & prefix scoring so shared module-level words
  // (e.g. "Smart Environments") never mask specific subjects ("Project", "Programming").
  const tokenFreq = new Map<string, number>();
  for (const mod of modules) {
    const modTokens = new Set(mod.name.toLowerCase().split(/\s+/).filter((t) => t.length >= 4));
    for (const t of modTokens) {
      tokenFreq.set(t, (tokenFreq.get(t) ?? 0) + 1);
    }
    for (const sub of mod.subjects) {
      const subTokens = new Set(
        sub.name
          .trim()
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((t) => t.length >= 4)
      );
      for (const t of subTokens) {
        tokenFreq.set(t, (tokenFreq.get(t) ?? 0) + 1);
      }
    }
  }

  let bestScored: { module: AcademicModule; subject: AcademicSubject; score: number } | null = null;

  for (const mod of modules) {
    for (const sub of mod.subjects) {
      let score = 0;
      const nameLower = sub.name.trim().toLowerCase();
      const tokens = Array.from(
        new Set(nameLower.split(/[^a-z0-9]+/).filter((t) => t.length >= 4))
      );

      for (const tok of tokens) {
        const tokRe = new RegExp(`\\b${escapeRegExp(tok)}\\b`, 'i');
        if (tokRe.test(normalizedText)) {
          const freq = tokenFreq.get(tok) ?? 1;
          score += freq === 1 ? 10 : 1;
        }
      }

      const alphaPrefixMatch = /^([a-z]{3,})/i.exec(sub.code.trim().toLowerCase());
      if (alphaPrefixMatch) {
        const prefix = alphaPrefixMatch[1];
        const prefixRe = new RegExp(`\\b${escapeRegExp(prefix)}s?\\b`, 'i');
        if (prefixRe.test(normalizedText)) {
          const freq = tokenFreq.get(prefix) ?? 1;
          score += freq <= 2 ? 6 : 2;
        }
      }

      if (score > 0 && (!bestScored || score > bestScored.score)) {
        bestScored = { module: mod, subject: sub, score };
      }
    }
  }

  return bestScored ? { module: bestScored.module, subject: bestScored.subject } : null;
}

export const GENERAL_EVENT_COLOR_ID = '8';

const STUDY_LIGHTER_COLOR_MAP: Record<string, string> = {
  '9': '7',  // Cobalt Blue -> Sky Blue
  '7': '7',  // Peacock Sky -> Sky Blue (paired with lighter tint in UI)
  '10': '2', // Emerald -> Light Sage Green
  '2': '2',  // Sage -> Sage (paired with lighter tint in UI)
  '3': '3',  // Grape -> Purple (paired with lighter tint in UI)
  '1': '1',  // Lavender -> Lavender
  '6': '5',  // Tangerine -> Light Gold
  '5': '5',  // Banana -> Gold
  '11': '4', // Crimson -> Light Coral
  '4': '4',  // Flamingo -> Coral
  '8': '7',  // Graphite -> Sky Blue
};

const LIGHT_SHADE_HEX_BY_COLOR_ID: Record<string, string> = {
  '9': '#78A6F5',  // Lighter Blue
  '6': '#F3A073',  // Lighter Orange
  '2': '#72CF94',  // Lighter Green
  '3': '#B594F5',  // Lighter Purple
  '5': '#E2C058',  // Lighter Gold
  '7': '#6AC4DC',  // Lighter Cyan
  '4': '#EC88B7',  // Lighter Rose
  '10': '#A7CF64', // Lighter Lime
  '1': '#9490F0',  // Lighter Indigo
  '8': '#94A3B8',  // Lighter Slate
  '11': '#DF8888', // Lighter Crimson
};

export function resolveStudyBlockColorId(
  workType: StudyWorkType,
  subject?: AcademicSubject | null,
  module?: AcademicModule | null
): string {
  if (workType === 'test') {
    return '11';
  }
  const baseColor = subject?.colorId ?? module?.colorId;
  if (workType === 'study') {
    if (baseColor) {
      return STUDY_LIGHTER_COLOR_MAP[baseColor] ?? '7';
    }
    return '7';
  }
  if (baseColor) {
    return baseColor;
  }
  return '6';
}

export function getSubjectWorkHex(
  workType: StudyWorkType,
  subject?: AcademicSubject | null,
  module?: AcademicModule | null
): string {
  if (workType === 'test') {
    return '#B42323';
  }
  const baseColor = subject?.colorId ?? module?.colorId ?? '9';
  if (workType === 'study') {
    return LIGHT_SHADE_HEX_BY_COLOR_ID[baseColor] ?? '#7FA7DB';
  }
  return getGoogleColorHex(baseColor);
}

export interface InferredEventContext {
  category: ChecklistCategory;
  workType?: StudyWorkType;
  matchedSubject?: AcademicSubject;
  matchedModule?: AcademicModule;
  colorId: string;
  shadeHex: string;
  autoLabel: string;
}

const ACADEMIC_CONTEXT_RE =
  /\b(study|studying|exam|test|quiz|midterm|final|resit|retake|re-sit|tentamen|herkansing|lab|assignment|homework|pset|problem set|lecture|tutorial|seminar|paper|essay|project|linkedin|resume|cv|portfolio|internship|job app|job application|reading|prep|review|course|module|submit|submission|upload|turn in|hand in|deadline)\b|(?<!\b(?:yoga|spin|gym|boxing|dance|pilates|cooking|art|fitness|swim|zumba|crossfit|driving|music|pottery|ceramics)\s)\bclass\b/i;

/**
 * Automatically infers checklist category, work type, matched module/subject,
 * and correlated subject shade (lighter shade for studying, full shade for work/submissions, crimson for tests).
 */
export function inferEventContext(
  text: string,
  modules: AcademicModule[],
  explicitSubjectId?: string,
  forcedCategory?: ChecklistCategory
): InferredEventContext {
  const matched = matchSubjectInModules(text, modules, explicitSubjectId);
  const isAcademic =
    forcedCategory === 'study_uni' ||
    (forcedCategory !== 'daily_life' && (Boolean(matched) || ACADEMIC_CONTEXT_RE.test(text)));
  const category: ChecklistCategory = isAcademic ? 'study_uni' : 'daily_life';
  const workType: StudyWorkType | undefined = isAcademic
    ? inferWorkTypeFromText(text)
    : undefined;

  const colorId = workType
    ? resolveStudyBlockColorId(workType, matched?.subject, matched?.module)
    : GENERAL_EVENT_COLOR_ID;

  const shadeHex = workType
    ? getSubjectWorkHex(workType, matched?.subject, matched?.module)
    : getGoogleColorHex(GENERAL_EVENT_COLOR_ID);

  const typeLabel = workType ? formatWorkTypeLabel(workType) : 'Daily Life';
  const autoLabel = matched
    ? `${matched.subject.code} · ${typeLabel}`
    : typeLabel;

  return {
    category,
    workType,
    matchedSubject: matched?.subject,
    matchedModule: matched?.module,
    colorId,
    shadeHex,
    autoLabel,
  };
}

export interface DraftClassification {
  category: ChecklistCategory;
  isStudy: boolean;
  workType: 'study' | 'assignment' | undefined;
  subjectId: string | undefined;
  matchedSubject: AcademicSubject | undefined;
  matchedModule: AcademicModule | undefined;
  colorId: string;
}

/**
 * Single source of truth for classifying calendar/to-do drafts across
 * quick-create popovers, modals, and checklists.
 */
export function resolveDraftClassification(
  text: string,
  modules: AcademicModule[],
  options?: {
    forcedCategory?: ChecklistCategory;
    forcedWorkType?: StudyWorkType;
    explicitSubjectId?: string;
  }
): DraftClassification {
  const ctx = inferEventContext(
    text,
    modules,
    options?.explicitSubjectId,
    options?.forcedCategory
  );
  const isStudy = ctx.category === 'study_uni';
  const rawWorkType = isStudy
    ? options?.forcedWorkType ?? ctx.workType ?? inferWorkTypeFromText(text)
    : undefined;
  const workType: 'study' | 'assignment' | undefined =
    isStudy && rawWorkType
      ? rawWorkType === 'assignment'
        ? 'assignment'
        : 'study'
      : undefined;
  const colorId =
    isStudy && workType
      ? resolveStudyBlockColorId(workType, ctx.matchedSubject, ctx.matchedModule)
      : GENERAL_EVENT_COLOR_ID;

  return {
    category: ctx.category,
    isStudy,
    workType,
    subjectId: isStudy ? ctx.matchedSubject?.id : undefined,
    matchedSubject: ctx.matchedSubject,
    matchedModule: ctx.matchedModule,
    colorId,
  };
}

export function formatWorkTypeLabel(workType: StudyWorkType): string {
  if (workType === 'test') return 'Exam';
  if (workType === 'submission') return 'Submit';
  if (workType === 'assignment') return 'Work';
  return 'Study';
}

export function isExamPassed(dateTimeIso: string, now: Date = new Date()): boolean {
  if (!dateTimeIso) return false;
  const dt = new Date(dateTimeIso);
  if (Number.isNaN(dt.getTime())) return false;
  return dt.getTime() < now.getTime();
}

export function formatExamDaysLeft(
  dateTimeIso: string,
  now: Date = new Date()
): string | null {
  if (!dateTimeIso || isExamPassed(dateTimeIso, now)) return null;
  const dt = new Date(dateTimeIso);
  if (Number.isNaN(dt.getTime())) return null;

  const startOfExamDay = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round(
    (startOfExamDay.getTime() - startOfToday.getTime()) / (1000 * 60 * 60 * 24)
  );

  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return '1 day left';
  return `${diffDays} days left`;
}

export function sortExamsByDate(exams: ExamItem[]): ExamItem[] {
  return [...exams].sort((a, b) => {
    const ta = new Date(a.dateTime).getTime();
    const tb = new Date(b.dateTime).getTime();
    if (Number.isNaN(ta) && Number.isNaN(tb)) return 0;
    if (Number.isNaN(ta)) return 1;
    if (Number.isNaN(tb)) return -1;
    return ta - tb;
  });
}

export function formatExamDateTime(dateTimeIso: string): string {
  if (!dateTimeIso) return 'Date TBD';
  const dt = new Date(dateTimeIso);
  if (Number.isNaN(dt.getTime())) return dateTimeIso;
  const dateText = shortDateOnly(dt);
  const timeText = dt.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${dateText}, ${timeText}`;
}

export function normalizeParsedCanvasExam(
  raw: {
    courseCode?: string;
    courseName?: string;
    title?: string;
    dateTime?: string | null;
    location?: string | null;
    isRetake?: boolean;
  },
  index: number
): ExamItem {
  const title = (raw.title || 'Untitled Exam').trim();
  const inferredRetake = Boolean(raw.isRetake) || RETAKE_EXAM_RE.test(title);
  const dateRaw =
    typeof raw.dateTime === 'string' && raw.dateTime.trim() && raw.dateTime.trim().toLowerCase() !== 'null'
      ? raw.dateTime.trim()
      : '';

  return {
    id: `pasted-exam-${Date.now()}-${index}`,
    courseCode: (raw.courseCode || 'COURSE').trim(),
    courseName: (raw.courseName || raw.courseCode || 'Course').trim(),
    title,
    dateTime: dateRaw,
    location: typeof raw.location === 'string' && raw.location.trim() ? raw.location.trim() : undefined,
    isRetake: inferredRetake,
    source: 'canvas',
  };
}

const DEFAULT_MODULE_COLOR_CYCLE = ['9', '6', '2', '3', '5', '7', '4', '10', '1', '8'] as const;

/**
 * Formats a subject label cleanly without repeating the name when no distinct short code exists.
 */
export function formatSubjectDisplayLabel(
  subject: Pick<AcademicSubject, 'code' | 'name'>
): { primary: string; secondary?: string; isSame: boolean } {
  const code = subject.code.trim();
  const name = subject.name.trim();
  if (!name || code.toLowerCase() === name.toLowerCase()) {
    return { primary: name || code, isSame: true };
  }
  return { primary: code, secondary: name, isSame: false };
}

/**
 * Ensures every subject within a module uses a distinct non-exam colorId
 * so subjects never look alike or clash with crimson exam markers.
 */
export function ensureDistinctSubjectColors(
  modules: AcademicModule[]
): AcademicModule[] {
  const validSubjectColorIds = new Set<string>(DEFAULT_MODULE_COLOR_CYCLE);
  const similarPairs: Record<string, string[]> = {
    '2': ['10'],
    '10': ['2'],
    '9': ['1'],
    '1': ['9'],
  };

  return modules.map((mod) => {
    const used = new Set<string>();
    let changed = false;

    const hasConflict = (id: string): boolean => {
      if (used.has(id)) return true;
      const peers = similarPairs[id];
      return Boolean(peers && peers.some((p) => used.has(p)));
    };

    const nextSubjects = mod.subjects.map((sub, idx) => {
      const candidate = sub.colorId;
      const isUsable =
        typeof candidate === 'string' &&
        validSubjectColorIds.has(candidate) &&
        !hasConflict(candidate);

      if (isUsable) {
        used.add(candidate);
        return sub;
      }

      const nextDistinct =
        DEFAULT_MODULE_COLOR_CYCLE.find((c) => !hasConflict(c)) ??
        DEFAULT_MODULE_COLOR_CYCLE.find((c) => !used.has(c)) ??
        DEFAULT_MODULE_COLOR_CYCLE[idx % DEFAULT_MODULE_COLOR_CYCLE.length];
      used.add(nextDistinct);
      changed = true;
      return { ...sub, colorId: nextDistinct };
    });

    if (!changed) return mod;
    return { ...mod, subjects: nextSubjects };
  });
}

export function normalizeParsedAcademicModules(
  rawModules: Array<{
    name?: string;
    targetEcs?: number;
    colorId?: string;
    subjects?: Array<{
      code?: string;
      name?: string;
      ecs?: number;
      colorId?: string;
      linkGroup?: string;
      linkGroupTitle?: string;
      groupName?: string;
      unitName?: string;
    }>;
  }>
): AcademicModule[] {
  const validColorIds = new Set(GOOGLE_CALENDAR_COLORS.map((c) => c.id));
  const stamp = Date.now();

  return ensureDistinctSubjectColors(
    (Array.isArray(rawModules) ? rawModules : [])
      .filter((m) => typeof m?.name === 'string' && m.name.trim().length > 0)
      .map((mod, mIdx) => {
        const cycleModColor =
          DEFAULT_MODULE_COLOR_CYCLE[mIdx % DEFAULT_MODULE_COLOR_CYCLE.length];
        const modColor =
          typeof mod.colorId === 'string' && validColorIds.has(mod.colorId)
            ? mod.colorId
            : cycleModColor;
        const subjectsRaw = Array.isArray(mod.subjects) ? mod.subjects : [];
        const mappedSubjects: AcademicSubject[] = subjectsRaw
          .filter(
            (s) =>
              (typeof s?.code === 'string' && s.code.trim().length > 0) ||
              (typeof s?.name === 'string' && s.name.trim().length > 0)
          )
          .map((sub, sIdx) => {
            const fallbackSubColor =
              DEFAULT_MODULE_COLOR_CYCLE[(mIdx + sIdx) % DEFAULT_MODULE_COLOR_CYCLE.length];
            const ecsNum =
              typeof sub.ecs === 'number' && Number.isFinite(sub.ecs) && sub.ecs >= 0
                ? sub.ecs
                : 5;
            const code = (sub.code || sub.name || `SUB-${sIdx + 1}`).trim().toUpperCase();
            const name = (sub.name || sub.code || 'Subject').trim();
            const subColor =
              typeof sub.colorId === 'string' && validColorIds.has(sub.colorId)
                ? sub.colorId
                : validColorIds.has(fallbackSubColor)
                ? fallbackSubColor
                : modColor;
            const groupCandidates = [
              sub.linkGroupTitle,
              sub.groupName,
              sub.unitName,
              sub.linkGroup,
            ]
              .filter((val): val is string => typeof val === 'string')
              .map((val) => val.trim())
              .filter((val) => val.length > 0 && val.toLowerCase() !== 'null');
            const rawLinkGroup =
              groupCandidates.find((val) => !isGenericLinkGroupSlug(val)) ??
              groupCandidates[0];
            return {
              id: `sub-${stamp}-${mIdx}-${sIdx}`,
              code,
              name,
              ecs: ecsNum,
              colorId: subColor,
              ...(rawLinkGroup ? { linkGroup: rawLinkGroup } : {}),
            };
          });

        // Only keep linkGroup when 2+ subjects in the module share it
        const groupCounts = new Map<string, number>();
        for (const s of mappedSubjects) {
          if (s.linkGroup) {
            groupCounts.set(s.linkGroup, (groupCounts.get(s.linkGroup) ?? 0) + 1);
          }
        }
        const cleanedSubjects = mappedSubjects.map((s) =>
          s.linkGroup && (groupCounts.get(s.linkGroup) ?? 0) >= 2
            ? s
            : { ...s, linkGroup: undefined }
        );

        // Keep subjects sharing the same linkGroup adjacent so the connecting line is always continuous
        const orderedSubjects: AcademicSubject[] = [];
        const visited = new Set<number>();
        for (let i = 0; i < cleanedSubjects.length; i += 1) {
          if (visited.has(i)) continue;
          const cur = cleanedSubjects[i];
          visited.add(i);
          orderedSubjects.push(cur);
          if (cur.linkGroup) {
            for (let j = i + 1; j < cleanedSubjects.length; j += 1) {
              if (!visited.has(j) && cleanedSubjects[j].linkGroup === cur.linkGroup) {
                visited.add(j);
                orderedSubjects.push(cleanedSubjects[j]);
              }
            }
          }
        }

        const sumEcs = orderedSubjects.reduce((acc, s) => acc + s.ecs, 0);
        const targetEcs =
          typeof mod.targetEcs === 'number' && Number.isFinite(mod.targetEcs) && mod.targetEcs > 0
            ? mod.targetEcs
            : sumEcs > 0
            ? sumEcs
            : 15;

        return {
          id: `mod-${stamp}-${mIdx}`,
          name: mod.name!.trim(),
          targetEcs,
          colorId: modColor,
          subjects: orderedSubjects,
        };
      })
  );
}

export interface SubjectLinkCluster {
  id: string;
  isLinked: boolean;
  linkGroup?: string;
  combinedEcs: number;
  subjects: AcademicSubject[];
}

/**
 * Groups module subjects into visual clusters: 2+ subjects sharing a `linkGroup`
 * form a single linked cluster (with combined EC sum); others stand alone.
 */
export function groupModuleSubjects(subjects: AcademicSubject[]): SubjectLinkCluster[] {
  const counts = new Map<string, number>();
  for (const sub of subjects) {
    if (sub.linkGroup) {
      counts.set(sub.linkGroup, (counts.get(sub.linkGroup) ?? 0) + 1);
    }
  }

  const clusters: SubjectLinkCluster[] = [];
  const consumed = new Set<string>();

  for (const sub of subjects) {
    if (consumed.has(sub.id)) continue;
    const grp = sub.linkGroup;
    if (grp && (counts.get(grp) ?? 0) >= 2) {
      const members = subjects.filter((s) => s.linkGroup === grp);
      for (const m of members) consumed.add(m.id);
      const combinedEcs = members.reduce(
        (sum, m) => sum + (Number.isFinite(m.ecs) && m.ecs > 0 ? m.ecs : 0),
        0
      );
      clusters.push({
        id: `cluster-${grp}`,
        isLinked: true,
        linkGroup: grp,
        combinedEcs,
        subjects: members,
      });
    } else {
      consumed.add(sub.id);
      clusters.push({
        id: `cluster-${sub.id}`,
        isLinked: false,
        combinedEcs: Number.isFinite(sub.ecs) && sub.ecs > 0 ? sub.ecs : 0,
        subjects: [sub],
      });
    }
  }

  return clusters;
}

const GENERIC_LINK_GROUP_RE =
  /^(?:linked|group|cluster|unit|track|part)(?:[-_ ]*(?:[a-z0-9]{1,2}))?$/i;
const GENERIC_LINK_GROUP_NUM_RE = /^(?:group|linked|cluster)[-_ ]+[0-9]+$/i;
const LINK_TITLE_MINOR_WORDS = new Set([
  'a',
  'an',
  'and',
  'at',
  'by',
  'for',
  'in',
  'of',
  'on',
  'or',
  'the',
  'to',
  'with',
]);

export function isGenericLinkGroupSlug(raw?: string | null): boolean {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return true;
  return GENERIC_LINK_GROUP_RE.test(trimmed) || GENERIC_LINK_GROUP_NUM_RE.test(trimmed);
}

function formatLinkGroupTitle(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'Linked';
  if (!trimmed.includes(' ') && /[-_]/.test(trimmed) && trimmed === trimmed.toLowerCase()) {
    const words = trimmed.split(/[-_]+/).filter(Boolean);
    if (words.length > 0) {
      return words
        .map((w, idx) =>
          idx > 0 && LINK_TITLE_MINOR_WORDS.has(w)
            ? w
            : w.charAt(0).toUpperCase() + w.slice(1)
        )
        .join(' ');
    }
  }
  return trimmed;
}

const GENERIC_EXAM_MODIFIER_RE =
  /^(?:(?:part|section|group|block|session|slot|room|hall|retake|resit|re-?sit|make-?up|herkansing|herexamen|written|oral|practical|lab|lecture|tutorial|lectorial|workshop|seminar|colloquium|consultation|self[- ]?study|q\s*&\s*a|qa|other|exam\s+review|review|chromebook|online|digital|paper|exam|test|quiz|tentamen|midterm|final)(?:\s+(?:[0-9]+|[ivx]+|[a-z]))?|(?:written|oral|online|digital|chromebook|retake|resit|make-?up)\s+(?:exam|test|tentamen|herkansing|assessment)|(?:exam|test|tentamen)\s+(?:part|retake|resit|[0-9]+))$/i;

const CONDENSED_CALENDAR_WORD_ABBRS: ReadonlyArray<[RegExp, string]> = [
  [/\bIntroduction\b/gi, 'Intro'],
  [/\bEngineering\b/gi, 'Eng.'],
  [/\bEnvironments?\b/gi, 'Env.'],
  [/\bProgramming\b/gi, 'Prog.'],
  [/\bPhysical\b/gi, 'Phys.'],
  [/\bComputing\b/gi, 'Comp.'],
  [/\bMathematics\b/gi, 'Maths'],
  [/\bVisuali[sz]ation\b/gi, 'Vis.'],
  [/\bDevelopment\b/gi, 'Dev.'],
  [/\bProfessional\b/gi, 'Prof.'],
  [/\bLectures?\b/gi, 'Lect.'],
];

/**
 * Formats an event title cleanly when rendered in a narrow side-by-side
 * split column (`colCount >= 2` in Week view) so text remains legible without
 * breaking mid-word.
 */
export function formatCondensedCalendarTitle(
  title: string,
  matchedSubject?: Pick<AcademicSubject, 'code' | 'name'> | null,
  colCount = 1
): string {
  const clean = title.trim();
  if (!clean || colCount < 2) return clean;

  const shortCode = matchedSubject?.code?.trim() ?? '';
  const codeIsCompact =
    shortCode.length > 0 &&
    shortCode.length <= 10 &&
    !/\s/.test(shortCode) &&
    normalizeKey(shortCode) !== 'exam';
  if (codeIsCompact && normalizeKey(shortCode) !== normalizeKey(clean)) {
    return shortCode;
  }

  let condensed = clean;
  for (const [pattern, replacement] of CONDENSED_CALENDAR_WORD_ABBRS) {
    condensed = condensed.replace(pattern, replacement);
  }
  return condensed;
}

function tokenizeForExamMatch(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 || /^[0-9]+$/.test(tok))
    .map((tok) => (tok.startsWith('math') ? 'math' : tok));
}

function scoreSubjectMatchAgainstSegment(
  segment: string,
  subject?: Pick<AcademicSubject, 'code' | 'name'> | null
): number {
  if (!subject) return 0;
  const segKey = normalizeKey(segment);
  const nameKey = normalizeKey(subject.name);
  const codeKey = normalizeKey(subject.code);
  if (!segKey) return 0;
  if (nameKey && segKey === nameKey) return 100;
  if (codeKey && segKey === codeKey) return 90;
  if (nameKey && (segKey.includes(nameKey) || nameKey.includes(segKey))) return 70;
  if (codeKey && codeKey.length >= 2 && segKey.includes(codeKey)) return 55;

  const segTokens = new Set(tokenizeForExamMatch(segment));
  const subTokens = tokenizeForExamMatch(`${subject.name} ${subject.code}`);
  let overlap = 0;
  for (const tok of subTokens) {
    if (segTokens.has(tok)) overlap += 1;
  }
  return overlap * 15;
}

/**
 * Separates compound TimeEdit / calendar exam titles of the form
 * "<Grouping/Track>, <Specific Exam>" so the specific exam is shown first
 * instead of getting cropped behind the track/grouping prefix.
 */
export function splitExamDisplayTitle(
  title: string,
  matchedSubject?: Pick<AcademicSubject, 'code' | 'name'> | null
): { primaryTitle: string; groupTitle?: string } {
  const clean = title.trim();
  if (!clean) return { primaryTitle: '' };

  const commaIdx = clean.indexOf(',');
  if (commaIdx <= 0) return { primaryTitle: clean };

  const left = clean.slice(0, commaIdx).trim();
  const right = clean.slice(commaIdx + 1).trim();
  if (left.length < 3 || right.length < 3) return { primaryTitle: clean };
  if (normalizeKey(left) === normalizeKey(right)) return { primaryTitle: clean };
  if (GENERIC_EXAM_MODIFIER_RE.test(right)) return { primaryTitle: clean };

  if (matchedSubject) {
    const leftScore = scoreSubjectMatchAgainstSegment(left, matchedSubject);
    const rightScore = scoreSubjectMatchAgainstSegment(right, matchedSubject);
    if (leftScore > rightScore) {
      return { primaryTitle: clean };
    }
  }

  return {
    primaryTitle: right,
    groupTitle: left,
  };
}

/**
 * Resolves the human-readable heading for a linked subject cluster:
 * uses an explicit non-generic `linkGroup` title when present, otherwise
 * infers the grouping title from matched exam titles, falling back to "Linked".
 */
export function resolveSubjectClusterTitle(
  cluster: SubjectLinkCluster,
  exams: ExamItem[] = []
): string {
  if (cluster.linkGroup && !isGenericLinkGroupSlug(cluster.linkGroup)) {
    return formatLinkGroupTitle(cluster.linkGroup);
  }

  if (exams.length > 0 && cluster.subjects.length > 0) {
    const clusterSubjectIds = new Set(cluster.subjects.map((s) => s.id));
    const virtualModules: AcademicModule[] = [
      {
        id: '__cluster__',
        name: '',
        targetEcs: cluster.combinedEcs,
        colorId: cluster.subjects[0].colorId || '1',
        subjects: cluster.subjects,
      },
    ];
    const groupCounts = new Map<string, { label: string; count: number }>();

    for (const exam of exams) {
      let matchedSub: AcademicSubject | null = null;
      if (exam.subjectId) {
        if (clusterSubjectIds.has(exam.subjectId)) {
          matchedSub =
            cluster.subjects.find((s) => s.id === exam.subjectId) ?? null;
        }
      } else {
        matchedSub =
          matchSubjectInModules(
            `${exam.courseCode} ${exam.courseName} ${exam.title}`,
            virtualModules
          )?.subject ?? null;
      }
      if (!matchedSub) continue;

      const { groupTitle } = splitExamDisplayTitle(exam.title, matchedSub);
      if (!groupTitle || isGenericLinkGroupSlug(groupTitle)) continue;

      const norm = normalizeKey(groupTitle);
      if (!norm) continue;
      const existing = groupCounts.get(norm);
      if (existing) {
        existing.count += 1;
      } else {
        groupCounts.set(norm, { label: groupTitle, count: 1 });
      }
    }

    let bestLabel: string | null = null;
    let bestCount = 0;
    for (const entry of groupCounts.values()) {
      if (entry.count > bestCount) {
        bestCount = entry.count;
        bestLabel = entry.label;
      }
    }
    if (bestLabel) return bestLabel;
  }

  return 'Linked';
}

function normalizeKey(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export interface AutonomousPlanResult {
  modules: AcademicModule[];
  assignments: CanvasAssignmentItem[];
  exams: ExamItem[];
}

function isModulePlaceholderSubject(
  sub: Pick<AcademicSubject, 'code' | 'name'>,
  moduleName: string
): boolean {
  const modNorm = normalizeKey(moduleName);
  const subNameNorm = normalizeKey(sub.name);
  const subCodeNorm = normalizeKey(sub.code);
  if (
    subCodeNorm === 'course' ||
    subCodeNorm === 'exam' ||
    subCodeNorm === 'general' ||
    subNameNorm === modNorm ||
    subCodeNorm === modNorm
  ) {
    return true;
  }
  const modNum = /^module\s*(\d+)/i.exec(moduleName.trim())?.[1];
  if (modNum && (subCodeNorm === `mod${modNum}` || subCodeNorm === `m${modNum}`)) {
    return true;
  }
  return false;
}

function mergeModuleSubjects(
  existing: AcademicSubject[],
  incoming: AcademicSubject[]
): AcademicSubject[] {
  const merged = [...existing];
  for (const sub of incoming) {
    const codeKey = normalizeKey(sub.code);
    const nameKey = normalizeKey(sub.name);
    const idx = merged.findIndex(
      (s) =>
        (codeKey && normalizeKey(s.code) === codeKey) ||
        (nameKey && normalizeKey(s.name) === nameKey)
    );
    if (idx >= 0) {
      merged[idx] = {
        ...merged[idx],
        ...sub,
        ecs: sub.ecs > 0 ? sub.ecs : merged[idx].ecs,
        linkGroup: sub.linkGroup ?? merged[idx].linkGroup,
      };
    } else {
      merged.push(sub);
    }
  }
  return merged;
}

const EXPLICIT_EXAM_TITLE_RE =
  /\b(midterm|final\s+exam|written\s+exam|oral\s+exam|written\s+test|interim\s+test|partial\s+test|retake|re-?take|resit|re-?sit|re-?exam|reexam|re-?test|retest|tentamen|hertentamen|herkansing(?:en)?|herexamen|hertoets|toets|exam|exams)\b/i;

const EXAM_PREP_WORK_RE =
  /\b(prep|preparation|practice|mock|study|review|worksheet|homework|workshop|q\s*&\s*a)\b/i;

const RETAKE_EXAM_RE =
  /\b(retake|re-?take|resit|re-?sit|re-?exam|reexam|re-?test|retest|re-?assessment|reassessment|second\s+chance|2nd\s+chance|second\s+opportunity|2nd\s+opportunity|2nd\s+opp\.?|second\s+sitting|2nd\s+sitting|second\s+attempt|2nd\s+attempt|makeup|make-?up|repair|herkansing(?:en)?|hertentamen|herexamen|hertoets|supplemental|supplementary)\b|\(\s*(?:r|rs|ret|res|her)\s*\)/i;

/**
 * Strips long numeric timetable/course IDs (e.g. TimeEdit's "202100240",
 * "202300041", "202000960") and leftover punctuation from event and exam titles.
 */
export function stripTimetableCourseId(title: string): string {
  if (!title) return '';
  const cleaned = title
    .replace(/\s*[([{]\s*\d{6,12}\s*[)\]}]/g, '')
    .replace(/\s*[-–—]\s*\d{6,12}\b/g, '')
    .replace(/\b\d{6,12}\b/g, ' ')
    .replace(/\s*\.\s*,/g, ',')
    .replace(/\s*\.\s*([-–—])\s*/g, ' $1 ')
    .replace(/\s*,\s*,/g, ',')
    .replace(/\s*:\s*:/g, ':')
    .replace(/\s*[-–—]\s*[-–—]\s*/g, ' - ')
    .replace(/\s+([.,:;])/g, '$1')
    .replace(/^[.,:;\-–—\s]+/, '')
    .replace(/[.,:;\-–—\s]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned || title.trim();
}

function isGenericCourseLabel(code?: string): boolean {
  const key = normalizeKey(code || '');
  return (
    !key ||
    key === 'course' ||
    key === 'exam' ||
    key === 'general' ||
    /^(mod|module)\d*$/.test(key)
  );
}

function inferSubjectStemFromExamTitle(title: string): string | null {
  const stripped = stripTimetableCourseId(title)
    .replace(
      /\b(midterm|final|written|oral|resit|retake|re-sit|re-exam|reexam|herkansing|hertentamen|tentamen|toets|makeup|make-up|repair|exam|exams|test|assessment|prep|part\s+\d+)\b/gi,
      ' '
    )
    .replace(/[.,:;\-–—|()[\]]/g, ' ')
    .replace(/\b(of|for|in|on|the)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped.length >= 3 ? stripped : null;
}

function buildCodeFromSubjectStem(stem: string): string {
  const explicit = extractCourseCodeFromText(stem);
  if (explicit) return explicit;
  const cleaned = stem.trim();
  if (cleaned.length <= 12) return cleaned.toUpperCase();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words
      .map((w) => w.slice(0, 4).toUpperCase())
      .join(' ')
      .slice(0, 12)
      .trim();
  }
  return cleaned.slice(0, 12).toUpperCase();
}

function bindExamsToModuleSubjects(
  exams: ExamItem[],
  modules: AcademicModule[]
): ExamItem[] {
  return exams.map((exam) => {
    const matched = matchSubjectInModules(
      `${exam.courseCode} ${exam.courseName} ${exam.title}`,
      modules,
      exam.subjectId
    );
    if (matched) {
      return {
        ...exam,
        subjectId: matched.subject.id,
        courseCode: isGenericCourseLabel(exam.courseCode)
          ? matched.subject.code
          : exam.courseCode,
        courseName:
          isGenericCourseLabel(exam.courseName) || exam.courseName === exam.courseCode
            ? matched.subject.name
            : exam.courseName,
      };
    }

    if (isGenericCourseLabel(exam.courseCode)) {
      const codeFromText = extractCourseCodeFromText(
        `${exam.title} ${exam.courseName}`
      );
      if (codeFromText) {
        return {
          ...exam,
          courseCode: codeFromText,
          courseName: isGenericCourseLabel(exam.courseName)
            ? codeFromText
            : exam.courseName,
        };
      }
      const stem = inferSubjectStemFromExamTitle(exam.title);
      if (stem) {
        return {
          ...exam,
          courseCode: buildCodeFromSubjectStem(stem),
          courseName: isGenericCourseLabel(exam.courseName)
            ? stem
            : exam.courseName,
        };
      }
    }

    return exam;
  });
}

function reconcilePerModuleSubjects(
  modules: AcademicModule[],
  assignments: CanvasAssignmentItem[]
): AcademicModule[] {
  const candidates: Array<{ code: string; name: string }> = [];
  const seenCandidateKeys = new Set<string>();

  const registerCandidate = (rawCode?: string, rawName?: string) => {
    const code = (rawCode || '').trim().toUpperCase();
    const name = (rawName || rawCode || '').trim();
    const codeKey = normalizeKey(code);
    const nameKey = normalizeKey(name);
    if (!codeKey || isGenericCourseLabel(code)) return;
    if (/^(mod|module)\d*$/.test(codeKey) || /^module\d*$/.test(nameKey)) return;
    const key = codeKey || nameKey;
    if (seenCandidateKeys.has(key)) return;
    seenCandidateKeys.add(key);
    candidates.push({ code: code || name.toUpperCase(), name: name || code });
  };

  // Derive module subjects strictly from assignments & module syllabus, never from standalone exams
  for (const a of assignments) {
    if (!isGenericCourseLabel(a.courseCode)) {
      registerCandidate(a.courseCode, a.courseName);
    } else if (!isGenericCourseLabel(a.courseName)) {
      registerCandidate(buildCodeFromSubjectStem(a.courseName), a.courseName);
    }
  }

  if (modules.length === 0) {
    if (candidates.length === 0) return [];
    const subjects: AcademicSubject[] = candidates.map((c, idx) => ({
      id: `sub-auto-${Date.now()}-${idx}`,
      code: c.code,
      name: c.name,
      ecs: 0,
      colorId: DEFAULT_MODULE_COLOR_CYCLE[idx % DEFAULT_MODULE_COLOR_CYCLE.length],
    }));
    return [
      {
        id: `mod-auto-${Date.now()}`,
        name: 'Module 1',
        targetEcs: 15,
        colorId: '9',
        subjects,
      },
    ];
  }

  const next = modules.map((m) => ({ ...m, subjects: [...m.subjects] }));
  const primary = next[0];

  // Drop redundant catch-all subject matching "Module 1" when real subjects exist
  const nonPlaceholder = primary.subjects.filter(
    (s) => !isModulePlaceholderSubject(s, primary.name)
  );
  if (nonPlaceholder.length > 0 || candidates.length > 0) {
    primary.subjects = nonPlaceholder;
  }

  // Ensure any subject named in pasted assignments/exams exists under the active module
  const usedColors = new Set(primary.subjects.map((s) => s.colorId));
  let addedIdx = 0;
  for (const cand of candidates) {
    const alreadyMatched = matchSubjectInModules(
      `${cand.code} ${cand.name}`,
      next
    );
    if (!alreadyMatched) {
      const nextColor =
        DEFAULT_MODULE_COLOR_CYCLE.find((c) => !usedColors.has(c)) ??
        DEFAULT_MODULE_COLOR_CYCLE[
          (primary.subjects.length + addedIdx) % DEFAULT_MODULE_COLOR_CYCLE.length
        ];
      usedColors.add(nextColor);
      primary.subjects.push({
        id: `sub-auto-${Date.now()}-${addedIdx}`,
        code: cand.code,
        name: cand.name,
        ecs: 0,
        colorId: nextColor,
      });
      addedIdx += 1;
    }
  }

  return next;
}

/**
 * Combines newly imported modules, assignments, and exams with current state.
 * Never auto-creates study/work tasks or calendar study blocks — only submission
 * due dates are plotted separately on the schedule.
 */
export function buildAutonomousPlan(params: {
  incomingModules: AcademicModule[];
  incomingAssignments: CanvasAssignmentItem[];
  incomingExams: ExamItem[];
  existingModules: AcademicModule[];
  existingAssignments: CanvasAssignmentItem[];
  existingExams: ExamItem[];
  hadCustomImport: boolean;
}): AutonomousPlanResult {

  let nextModules: AcademicModule[] = params.hadCustomImport
    ? [...params.existingModules]
    : [];

  if (params.incomingModules.length > 0) {
    if (!params.hadCustomImport || nextModules.length === 0) {
      nextModules = params.incomingModules;
    } else {
      const merged = [...nextModules];
      for (const inc of params.incomingModules) {
        const incKey = normalizeKey(inc.name);
        let idx = merged.findIndex((m) => normalizeKey(m.name) === incKey);
        if (idx < 0 && merged.length === 1 && incKey === 'module1') {
          idx = 0;
        }
        if (idx >= 0) {
          merged[idx] = {
            ...merged[idx],
            name:
              inc.name.length > merged[idx].name.length
                ? inc.name
                : merged[idx].name,
            targetEcs: inc.targetEcs || merged[idx].targetEcs,
            subjects: mergeModuleSubjects(merged[idx].subjects, inc.subjects),
          };
        } else {
          merged.push(inc);
        }
      }
      nextModules = merged;
    }
  } else if (
    !params.hadCustomImport &&
    params.incomingAssignments.length === 0 &&
    params.incomingExams.length === 0
  ) {
    nextModules = params.existingModules;
  }

  // Promote any exam accidentally classified as an assignment into the Exams section
  const effectiveAssignments: CanvasAssignmentItem[] = [];
  const effectiveExams: ExamItem[] = [...params.incomingExams];
  const seenIncomingExamKeys = new Set(
    effectiveExams.map((e) =>
      normalizeKey(`${e.courseCode}-${e.title}-${e.isRetake ? 'retake' : 'normal'}`)
    )
  );

  for (const item of params.incomingAssignments) {
    if (EXPLICIT_EXAM_TITLE_RE.test(item.title) && !EXAM_PREP_WORK_RE.test(item.title)) {
      const isRetake = RETAKE_EXAM_RE.test(item.title);
      const dedupKey = normalizeKey(
        `${item.courseCode}-${item.title}-${isRetake ? 'retake' : 'normal'}`
      );
      if (!seenIncomingExamKeys.has(dedupKey)) {
        seenIncomingExamKeys.add(dedupKey);
        effectiveExams.push({
          id: `promoted-exam-${item.id}`,
          courseCode: item.courseCode,
          courseName: item.courseName,
          title: item.title,
          dateTime: item.dueAt ?? '',
          isRetake,
          source: item.source === 'preview' ? 'preview' : 'canvas',
        });
      }
    } else {
      effectiveAssignments.push(item);
    }
  }

  nextModules = reconcilePerModuleSubjects(nextModules, effectiveAssignments);

  const assignmentPool = params.hadCustomImport
    ? [...params.existingAssignments]
    : [];
  for (const item of effectiveAssignments) {
    const matched = matchSubjectInModules(
      `${item.courseCode} ${item.courseName} ${item.title}`,
      nextModules
    );
    const enrichedItem =
      matched && isGenericCourseLabel(item.courseCode)
        ? {
            ...item,
            courseCode: matched.subject.code,
            courseName: matched.subject.name,
          }
        : item;
    const key = normalizeKey(`${enrichedItem.courseCode}-${enrichedItem.title}`);
    const existingIdx = assignmentPool.findIndex(
      (a) => normalizeKey(`${a.courseCode}-${a.title}`) === key
    );
    if (existingIdx >= 0) {
      const prev = assignmentPool[existingIdx];
      assignmentPool[existingIdx] = {
        ...enrichedItem,
        submitted: enrichedItem.submitted ?? prev.submitted,
        submittedAt: enrichedItem.submittedAt ?? prev.submittedAt,
        personalNote: enrichedItem.personalNote ?? prev.personalNote,
      };
    } else {
      assignmentPool.push(enrichedItem);
    }
  }
  const nextAssignments = sortAssignmentsByDue(
    !params.hadCustomImport
      ? assignmentPool
      : assignmentPool.length > 0 || effectiveAssignments.length > 0
      ? assignmentPool
      : params.existingAssignments
  );

  const boundIncomingExams = bindExamsToModuleSubjects(effectiveExams, nextModules);
  const examPool = params.hadCustomImport ? [...params.existingExams] : [];
  for (const exam of boundIncomingExams) {
    const key = normalizeKey(
      `${exam.courseCode}-${exam.title}-${exam.isRetake ? 'retake' : 'normal'}`
    );
    const existingIdx = examPool.findIndex(
      (e) =>
        normalizeKey(
          `${e.courseCode}-${e.title}-${e.isRetake ? 'retake' : 'normal'}`
        ) === key
    );
    if (existingIdx >= 0) {
      examPool[existingIdx] = exam;
    } else {
      examPool.push(exam);
    }
  }
  const nextExams = sortExamsByDate(
    bindExamsToModuleSubjects(
      !params.hadCustomImport
        ? examPool
        : examPool.length > 0 || effectiveExams.length > 0
        ? examPool
        : params.existingExams,
      nextModules
    )
  );

  return {
    modules: nextModules,
    assignments: nextAssignments,
    exams: nextExams,
  };
}

const PREVIEW_ACADEMIC_EVENT_IDS = new Set([
  'preview-ev-1',
  'preview-ev-2',
  'preview-ev-4',
]);

/**
 * Filters out sample academic events when resetting preview data
 * while preserving personal / daily-life calendar events.
 */
export function filterOutModuleCalendarEvents<T extends { id: string }>(
  events: T[],
  trackedAutoEventIds: ReadonlySet<string> = new Set()
): T[] {
  return events.filter(
    (ev) =>
      !trackedAutoEventIds.has(ev.id) &&
      !ev.id.startsWith('auto-ev-') &&
      !PREVIEW_ACADEMIC_EVENT_IDS.has(ev.id)
  );
}

/**
 * Completed tasks remain visible & crossed out through the end of the local day
 * they were checked off, then automatically clear/reset on the following day.
 */
export function isTaskVisibleInActiveList(
  task: Pick<TodoTaskItem, 'completed' | 'completedAt' | 'updatedAt'>,
  now: Date = new Date()
): boolean {
  if (!task.completed) return true;
  const completedKey = toLocalDateKey(task.completedAt || task.updatedAt);
  const todayKey = toLocalDateKey(now);
  return completedKey === todayKey;
}

/**
 * Keeps completed assignments visible in Upcoming for at least 24 hours
 * (or the same calendar day) before clearing them out into History.
 */
export function isAssignmentVisibleInUpcoming(
  completion: AssignmentCompletionStatus,
  now: Date = new Date()
): boolean {
  if (!completion.isCompleted) return true;
  if (!completion.completedAt) return true;
  const completedMs = new Date(completion.completedAt).getTime();
  if (Number.isNaN(completedMs)) return true;
  const ageMs = now.getTime() - completedMs;
  if (ageMs < 24 * 60 * 60 * 1000) return true;
  return toLocalDateKey(completion.completedAt) === toLocalDateKey(now);
}

/**
 * Synchronizes completed tasks into the persistent all-time History archive,
 * retaining previous days' archived items while removing items uncompleted today.
 */
export function syncCompletedTasksToHistory(
  tasks: TodoTaskItem[],
  existingHistory: TaskHistoryEntry[],
  excludedIds?: Set<string>
): TaskHistoryEntry[] {
  const byId = new Map<string, TaskHistoryEntry>();
  let changed = false;

  for (const entry of existingHistory) {
    if (excludedIds?.has(entry.id)) {
      changed = true;
      continue;
    }
    byId.set(entry.id, entry);
  }

  for (const task of tasks) {
    if (excludedIds?.has(task.id)) {
      if (byId.delete(task.id)) changed = true;
      continue;
    }
    if (task.completed) {
      const normalizedDue = task.due && task.due.trim().length > 0 ? task.due.trim() : '';
      const nextCompletedAt =
        task.completedAt || task.updatedAt || new Date().toISOString();
      const prev = byId.get(task.id);
      if (
        !prev ||
        prev.title !== task.title ||
        prev.category !== task.category ||
        prev.workType !== task.workType ||
        prev.subjectId !== task.subjectId ||
        prev.notes !== task.notes ||
        prev.due !== normalizedDue ||
        prev.completedAt !== nextCompletedAt
      ) {
        byId.set(task.id, {
          id: task.id,
          title: task.title,
          category: task.category,
          workType: task.workType,
          subjectId: task.subjectId,
          notes: task.notes,
          due: normalizedDue,
          completedAt: nextCompletedAt,
        });
        changed = true;
      }
    } else if (byId.has(task.id)) {
      byId.delete(task.id);
      changed = true;
    }
  }

  if (!changed) return existingHistory;

  return Array.from(byId.values()).sort((a, b) => {
    const tb = new Date(b.completedAt).getTime();
    const ta = new Date(a.completedAt).getTime();
    return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
  });
}

/**
 * Removes deleted task or assignment history IDs from the archived history list,
 * returning the original reference if nothing matched.
 */
export function removeTaskIdsFromHistory(
  existingHistory: TaskHistoryEntry[],
  removedIds: Iterable<string>
): TaskHistoryEntry[] {
  const removeSet = new Set(removedIds);
  if (removeSet.size === 0) return existingHistory;
  const filtered = existingHistory.filter((entry) => !removeSet.has(entry.id));
  return filtered.length === existingHistory.length ? existingHistory : filtered;
}

/**
 * Synchronizes submitted assignments into the persistent History archive
 * alongside completed tasks (removing entries when unchecked).
 */
export function syncCompletedAssignmentsToHistory(
  assignments: CanvasAssignmentItem[],
  existingHistory: TaskHistoryEntry[],
  excludedIds?: Set<string>
): TaskHistoryEntry[] {
  const byId = new Map<string, TaskHistoryEntry>();
  let changed = false;

  for (const entry of existingHistory) {
    if (excludedIds?.has(entry.id)) {
      changed = true;
      continue;
    }
    byId.set(entry.id, entry);
  }

  for (const item of assignments) {
    const histId = `assign-hist-${item.id}`;
    if (excludedIds?.has(histId)) {
      if (byId.delete(histId)) changed = true;
      continue;
    }
    if (item.submitted) {
      const nextCompletedAt = item.submittedAt || new Date().toISOString();
      const prev = byId.get(histId);
      if (
        !prev ||
        prev.title !== item.title ||
        prev.notes !== item.courseCode ||
        prev.completedAt !== nextCompletedAt
      ) {
        byId.set(histId, {
          id: histId,
          title: item.title,
          category: 'study_uni',
          workType: 'submission',
          notes: item.courseCode,
          completedAt: nextCompletedAt,
        });
        changed = true;
      }
    } else if (byId.has(histId)) {
      byId.delete(histId);
      changed = true;
    }
  }

  if (!changed) return existingHistory;

  return Array.from(byId.values()).sort((a, b) => {
    const tb = new Date(b.completedAt).getTime();
    const ta = new Date(a.completedAt).getTime();
    return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
  });
}

const NON_COURSE_CODE_PREFIXES = new Set([
  'HALL',
  'ROOM',
  'BLDG',
  'FLOOR',
  'SUITE',
  'APT',
  'BOX',
  'PAGE',
  'PART',
  'STEP',
  'WEEK',
  'TERM',
  'YEAR',
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
]);

export function extractCourseCodeFromText(text: string): string | null {
  const regex = /\b([A-Za-z]{2,5})\s*-?\s*(\d{3,4}[A-Za-z]?)\b/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const prefix = match[1].toUpperCase();
    if (!NON_COURSE_CODE_PREFIXES.has(prefix)) {
      return `${prefix} ${match[2].toUpperCase()}`;
    }
  }
  return null;
}

export type CalendarEventSymbolKind =
  | 'class'
  | 'lecture'
  | 'tutorial'
  | 'lectorial'
  | 'qa_other'
  | 'exam_review'
  | 'study'
  | 'work'
  | 'submission'
  | 'exam'
  | 'general';

export type TimetableActivityKind =
  | 'lecture'
  | 'tutorial'
  | 'lectorial'
  | 'qa_other'
  | 'exam_review'
  | 'exam'
  | 'study';

export const TIMETABLE_ACTIVITY_COLOR_ID: Record<TimetableActivityKind, string> = {
  lecture: '9',     // Steel Blue
  tutorial: '2',    // Sage Green
  lectorial: '5',   // Warm Amber
  qa_other: '7',    // Teal / Cyan
  exam_review: '3', // Muted Plum
  exam: '11',       // Crimson Red
  study: '7',       // Lighter Cyan tint
};

const TIMETABLE_CALENDAR_RE =
  /time\s*edit|\b(timetable|rooster|class\s*schedule|university\s*schedule|lectures|curriculum|canvas|blackboard|brightspace)\b/i;

const CLASS_TITLE_RE =
  /\b(lecture|lectorial|seminar|tutorial|colloquium|practicum|workshop|practical|workgroup|working\s+group|coaching|studio|briefing|kick[- ]?off|hoorcollege|werkcollege|instructie)\b/i;

const PERSONAL_WORK_TITLE_RE =
  /^(?:Work\s*[·:]|Work\s+on\s+)|\b(assignment|homework|hw|pset|problem\s+set|essay|report|deliverable|linkedin|resume|cv|portfolio|internship|job\s+app(?:lication)?)\b/i;

const EXPLICIT_SELF_STUDY_RE = /\b(self[- ]?study|zelfstudie)\b/i;

const STRUCTURED_ACTIVITY_LINE_RE =
  /(?:^|[\n,;|•])\s*[*_]{0,2}(?:activity\s*type|exam\s*type|event\s*type|session\s*type|class\s*type|type\s+of\s+activity|activity|type|soort|onderwijsvorm|occasion|sitting)(?:\s*\([^)\n]*\))?[*_]{0,2}\s*[:=]\s*[*_]{0,2}\s*([^\n;|•]+)/gi;

const EXAM_MODIFIER_TOKEN =
  '(?:chromebook|written|oral|digital|computer|online|practical|paper|resit|retake|re-?sit|re-?take|re-?exam|reexam|re-?test|repair|make-?up|second\\s+(?:chance|opportunity|sitting|attempt)|2nd\\s+(?:chance|opportunity|opp\\.?|sitting|attempt)|herkansing|hertentamen|herexamen|hertoets|review|inspection|inzage|nabespreking|prep|preparation|feedback|q\\s*&\\s*a|session)';

const ACTIVITY_TOKEN_PATTERN =
  `(?:(?:resit|retake|re-?sit|re-?take|re-?exam|reexam|repair|make-?up|second\\s+(?:chance|opportunity|sitting|attempt)|2nd\\s+(?:chance|opportunity|opp\\.?|sitting|attempt))\\s+)?(?:exam(?:\\s+${EXAM_MODIFIER_TOKEN}){0,3}(?:\\s*[-–—]\\s*${EXAM_MODIFIER_TOKEN})?(?:\\s*\\([^)]+\\))?|(?:written|oral|digital|chromebook|final|midterm)\\s+(?:exam|test)(?:\\s+${EXAM_MODIFIER_TOKEN}){0,2}(?:\\s*[-–—]\\s*${EXAM_MODIFIER_TOKEN})?(?:\\s*\\([^)]+\\))?|interim\\s+test|partial\\s+test|midterm|tentamen|hertentamen|herkansing|herexamen|hertoets|toets|resit|retake|re-?sit|re-?take|re-?exam|reexam|repair|lectorial|lecture|tutorial|practical|practicum|workshop|seminar|colloquium|project|lab|workgroup|working\\s+group|coaching|feedback|presentation|pitch|demo|studio|briefing|kick[- ]?off|self[- ]?study|zelfstudie|q\\s*&\\s*a|other\\s+non[- ]?educational|other\\s+educational|review|inspection|inzage|nabespreking|office\\s+hours?|drop[- ]?in|hoorcollege|werkcollege|instructie)`;

const KNOWN_TIMETABLE_ACTIVITY_LINE_RE = new RegExp(
  `^${ACTIVITY_TOKEN_PATTERN}(?:\\s*[,;/\\-–—]\\s*${ACTIVITY_TOKEN_PATTERN})*$`,
  'i'
);

const BOOKING_ID_LINE_RE = /^(?:id|booking\s*id|event\s*id|ref)\s*[:#]?\s*\d{4,12}$/i;

const NON_ACTIVITY_PREFIX_RE =
  /^(?:hall|room|location|note|remark|comment|teacher|staff|lecturer|course|code|group|groups|student|students|url|link|id)\s*[:#]/i;

const EXAM_REVIEW_RE =
  /\b(exam[\s,:/-]+(?:review|inspection|inzage|nabespreking|feedback|debrief|walkthrough)|review[\s,:/-]+(?:exam|test|midterm|final)|inspection|inzage|nabespreking)\b/i;

const QA_OTHER_RE =
  /\b(q\s*&\s*a|other\s+non[- ]?educational|other\s+educational|office\s+hours?|drop[- ]?in|help\s+session|clinic)\b/i;

const LECTORIAL_RE = /\blectorial\b/i;

const TUTORIAL_RE =
  /\b(tutorial|practical|practicum|workshop|workgroup|working\s+group|lab|project|coaching|werkcollege|instructie)\b/i;

const LECTURE_RE =
  /\b(lecture|lectures|seminar|colloquium|hoorcollege|briefing|kick[- ]?off|presentation|pitch|demo|studio)\b/i;

export function isTimetableCalendarEvent(
  ev: Pick<
    CalendarEventItem,
    'calendarName' | 'isReadOnlyCalendar' | 'isAllDay' | 'isReminder' | 'linkedTaskId'
  >
): boolean {
  if (ev.isAllDay || ev.isReminder || ev.linkedTaskId) return false;
  return TIMETABLE_CALENDAR_RE.test(ev.calendarName ?? '');
}

/**
 * Strips raw TimeEdit booking ID lines (e.g. "ID 372009") from event descriptions
 * strictly for cleaner display (call activity extractors on the raw description first).
 */
export function stripTimetableBookingIdLines(description?: string): string | undefined {
  if (!description) return undefined;
  const kept = description
    .replace(/\\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !BOOKING_ID_LINE_RE.test(l));
  return kept.length > 0 ? kept.join('\n') : undefined;
}

export function extractStructuredCalendarActivity(description?: string): string {
  if (!description) return '';
  const normalized = description.replace(/\\n/g, '\n');
  const plain = stripHtmlToText(normalized);
  if (!plain) return '';

  // 1. Check explicitly labeled lines (e.g. "Activity type: Exam Chromebook", "Exam type: Retake")
  const labeledValues: string[] = [];
  STRUCTURED_ACTIVITY_LINE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = STRUCTURED_ACTIVITY_LINE_RE.exec(plain)) !== null) {
    const rawVal = (match[1] ?? '').split(/,\s*[A-Za-z][A-Za-z\s()]{1,24}\s*[:=]/)[0];
    const val = rawVal.replace(/[*_]{1,2}$/, '').trim();
    if (val) labeledValues.push(val);
  }

  // 2. Check standalone TimeEdit lines (real format: "Zwaag\nExam Chromebook\nID 372009")
  const lines = plain
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const matchedLines: string[] = [];
  for (const line of lines) {
    if (BOOKING_ID_LINE_RE.test(line) || NON_ACTIVITY_PREFIX_RE.test(line)) continue;
    if (KNOWN_TIMETABLE_ACTIVITY_LINE_RE.test(line)) {
      matchedLines.push(line);
    }
  }

  if (labeledValues.length > 0 && matchedLines.length > 0) {
    const seen = new Set<string>();
    const combined: string[] = [];
    for (const part of [...matchedLines, ...labeledValues]) {
      const key = part.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(part);
      }
    }
    return combined.join(', ');
  }
  if (labeledValues.length > 0) {
    return labeledValues.join(' ');
  }
  if (matchedLines.length > 0) {
    return matchedLines.join(', ');
  }

  return '';
}

function matchTimetableActivityKind(text: string): TimetableActivityKind | null {
  if (!text) return null;
  if (EXAM_REVIEW_RE.test(text)) return 'exam_review';
  if (
    !EXAM_NON_EXAM_GUARD_RE.test(text) &&
    (EXAM_TEST_TITLE_RE.test(text) || EXPLICIT_EXAM_TITLE_RE.test(text))
  ) {
    return 'exam';
  }
  if (EXPLICIT_SELF_STUDY_RE.test(text)) return 'study';
  if (QA_OTHER_RE.test(text)) return 'qa_other';
  if (LECTORIAL_RE.test(text)) return 'lectorial';
  if (TUTORIAL_RE.test(text)) return 'tutorial';
  if (LECTURE_RE.test(text)) return 'lecture';
  return null;
}

function formatDefaultActivityLabel(kind: TimetableActivityKind): string {
  switch (kind) {
    case 'exam':
      return 'Exam';
    case 'exam_review':
      return 'Exam Review';
    case 'qa_other':
      return 'Q&A / Other';
    case 'lectorial':
      return 'Lectorial';
    case 'tutorial':
      return 'Tutorial';
    case 'lecture':
      return 'Lecture';
    case 'study':
      return 'Self-study';
  }
}

/**
 * Classifies a timetable event into its exact TimeEdit measure (Lecture, Tutorial,
 * Lectorial, Q&A / Other, Exam Review, Exam, or Self-study), prioritizing the
 * activity line in the event description over words inside the course title.
 */
export function classifyTimetableActivity(
  ev: Pick<CalendarEventItem, 'title' | 'description'>
): { kind: TimetableActivityKind | null; label: string; rawActivity: string; isRetake: boolean } {
  const rawTitle = ev.title.trim();
  const rawActivity = extractStructuredCalendarActivity(ev.description);

  if (rawActivity) {
    const fromActivity = matchTimetableActivityKind(rawActivity);
    if (fromActivity) {
      return {
        kind: fromActivity,
        label: rawActivity,
        rawActivity,
        isRetake:
          fromActivity === 'exam' &&
          (RETAKE_EXAM_RE.test(rawActivity) || RETAKE_EXAM_RE.test(rawTitle)),
      };
    }
  }

  const fromTitle = matchTimetableActivityKind(rawTitle);
  if (fromTitle) {
    return {
      kind: fromTitle,
      label: rawActivity || formatDefaultActivityLabel(fromTitle),
      rawActivity,
      isRetake: fromTitle === 'exam' && RETAKE_EXAM_RE.test(rawTitle),
    };
  }

  return {
    kind: null,
    label: rawActivity || 'Class',
    rawActivity,
    isRetake: false,
  };
}

/**
 * Single source of truth for deciding whether a calendar event is an Exam
 * (and whether it is a Retake), prioritizing TimeEdit's activity line in the
 * description so "Exam Chromebook" / "Exam Written" match while "Exam Review" does not.
 */
export function classifyCalendarEventExam(
  ev: Pick<
    CalendarEventItem,
    | 'title'
    | 'description'
    | 'calendarName'
    | 'isReadOnlyCalendar'
    | 'isAllDay'
    | 'isReminder'
    | 'linkedTaskId'
    | 'workType'
  >
): { isExam: boolean; isRetake: boolean; activityType: string } {
  const rawTitle = ev.title.trim();
  const activity = classifyTimetableActivity(ev);
  const isTimetable = isTimetableCalendarEvent(ev);

  if (activity.rawActivity) {
    if (activity.kind === 'exam') {
      return {
        isExam: true,
        isRetake: activity.isRetake,
        activityType: activity.rawActivity,
      };
    }
    if (isTimetable || activity.kind === 'exam_review') {
      return { isExam: false, isRetake: false, activityType: activity.rawActivity };
    }
  }

  if (
    EXAM_PREP_WORK_RE.test(rawTitle) ||
    /^exam\s*prep\b/i.test(rawTitle) ||
    EXAM_NON_EXAM_GUARD_RE.test(rawTitle)
  ) {
    return { isExam: false, isRetake: false, activityType: activity.rawActivity };
  }

  const isExam =
    ev.workType === 'test' ||
    EXPLICIT_EXAM_TITLE_RE.test(rawTitle) ||
    (isTimetable && EXAM_TEST_TITLE_RE.test(rawTitle));

  return {
    isExam,
    isRetake: isExam
      ? RETAKE_EXAM_RE.test(rawTitle) || RETAKE_EXAM_RE.test(activity.rawActivity)
      : false,
    activityType: activity.rawActivity,
  };
}

function extractTimetableCourseKey(title: string): string | null {
  const numericCode = /\b(\d{6,10})\b/.exec(title)?.[1];
  if (numericCode) return numericCode;
  const stem = title
    .split(/[.,:;(\-–]/)[0]
    ?.replace(/^(?:m\d+|mod(?:ule)?\s*\d+|q\d+)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (stem && stem.length >= 4) return stem;
  return null;
}

const COURSE_HASH_COLOR_CYCLE = ['9', '6', '2', '3', '5', '7', '4', '10', '1'] as const;

function hashCourseCodeColorId(courseCode: string): string {
  let hash = 0;
  for (let i = 0; i < courseCode.length; i += 1) {
    hash = (hash * 31 + courseCode.charCodeAt(i)) >>> 0;
  }
  return COURSE_HASH_COLOR_CYCLE[hash % COURSE_HASH_COLOR_CYCLE.length];
}

/**
 * Single source of truth for mapping a calendar event to its legend symbol.
 */
export function getCalendarEventSymbolKind(
  ev: CalendarEventItem
): CalendarEventSymbolKind {
  if (ev.workType === 'test') return 'exam';
  if (ev.workType === 'submission') return 'submission';

  const isLegacyWork = /^Work\s*[·:]/i.test(ev.title);
  const isLegacyStudy = /^Study\s*[·:]/i.test(ev.title);
  const activity = classifyTimetableActivity(ev);
  const isExplicitSelfStudy =
    EXPLICIT_SELF_STUDY_RE.test(ev.title) ||
    EXPLICIT_SELF_STUDY_RE.test(activity.rawActivity);

  // Scheduled university timetable events (e.g. TimeEdit) split by their exact
  // activity measure: Exam, Exam Review, Q&A/Other, Lectorial, Tutorial, Lecture, Study.
  if (isTimetableCalendarEvent(ev) && !isLegacyWork && !isLegacyStudy) {
    if (activity.kind === 'exam') return 'exam';
    if (activity.kind === 'exam_review') return 'exam_review';
    if (activity.kind === 'study' || (isExplicitSelfStudy && ev.workType === 'study')) {
      return 'study';
    }
    if (activity.kind === 'qa_other') return 'qa_other';
    if (activity.kind === 'lectorial') return 'lectorial';
    if (activity.kind === 'tutorial') return 'tutorial';
    if (activity.kind === 'lecture') return 'lecture';
    return 'class';
  }

  const isGeneralColor =
    ev.colorId === GENERAL_EVENT_COLOR_ID &&
    !ev.workType &&
    !isLegacyWork &&
    !isLegacyStudy;

  const isScheduledClass =
    !isGeneralColor &&
    ev.colorId !== GENERAL_EVENT_COLOR_ID &&
    !ev.linkedTaskId &&
    !isLegacyWork &&
    !isLegacyStudy &&
    !isExplicitSelfStudy &&
    ev.workType !== 'study' &&
    (CLASS_TITLE_RE.test(ev.title) ||
      ((Boolean(ev.recurrenceRule) || Boolean(ev.isRecurringInstance)) &&
        !PERSONAL_WORK_TITLE_RE.test(ev.title)));

  if (isScheduledClass) return 'class';
  if (ev.workType === 'assignment' || isLegacyWork) return 'work';
  if (ev.workType === 'study' || isLegacyStudy) return 'study';
  return 'general';
}

/**
 * Automatically maps imported Google Calendar classes, study sessions, exams,
 * and daily events into our consistent module/subject color coding without mutating upstream data.
 */
export function autoColorizeCalendarEvents(
  events: CalendarEventItem[],
  modules: AcademicModule[]
): CalendarEventItem[] {
  return events.map((ev) => {
    const isTimetable = isTimetableCalendarEvent(ev);
    const titleText = ev.title.trim();
    const combinedText = `${titleText} ${ev.description ?? ''}`.trim();
    const structuredActivity = extractStructuredCalendarActivity(ev.description);
    const classifyText = structuredActivity
      ? `${titleText} ${structuredActivity}`.trim()
      : titleText;

    // Prefer explicit subjectId, then title-based subject matching so cross-references in descriptions don't miscolor events.
    const matched =
      (ev.subjectId ? matchSubjectInModules(titleText, modules, ev.subjectId) : null) ??
      matchSubjectInModules(titleText, modules) ??
      matchSubjectInModules(combinedText, modules);

    const courseCode = matched
      ? null
      : extractCourseCodeFromText(titleText) ??
        (isTimetable ? extractTimetableCourseKey(titleText) : null);

    const isAcademic =
      !ev.isAllDay &&
      (Boolean(matched) ||
        Boolean(courseCode) ||
        Boolean(ev.workType) ||
        isTimetable ||
        ACADEMIC_CONTEXT_RE.test(titleText));

    if ((ev.isReminder || ev.isAllDay) && !ev.workType) {
      return {
        ...ev,
        colorId: ev.colorId || GENERAL_EVENT_COLOR_ID,
      };
    }

    if (isAcademic) {
      let workType: StudyWorkType;
      if (ev.workType) {
        workType = ev.workType;
      } else if (isTimetable) {
        const activityInfo = classifyTimetableActivity(ev);
        if (activityInfo.kind === 'exam') {
          workType = 'test';
        } else if (activityInfo.kind === 'study') {
          workType = 'study';
        } else {
          workType = 'assignment';
        }
      } else {
        workType = inferWorkTypeFromText(classifyText);
      }

      // Preserve Crimson ('11') exclusively for exams; match all classes, tutorials,
      // lectorials, reviews, and study blocks to their Subject color (or deterministic course hue).
      let colorId: string;
      if (workType === 'test') {
        colorId = '11';
      } else if (matched) {
        colorId = resolveStudyBlockColorId(workType, matched.subject, matched.module);
      } else if (courseCode) {
        const syntheticSubject: AcademicSubject = {
          id: `auto-sub-${courseCode}`,
          code: courseCode,
          name: courseCode,
          ecs: 0,
          colorId: hashCourseCodeColorId(courseCode),
        };
        colorId = resolveStudyBlockColorId(workType, syntheticSubject, null);
      } else {
        colorId = resolveStudyBlockColorId(workType, null, null);
      }

      const resolvedSubjectId = matched?.subject.id ?? ev.subjectId;
      const resolvedSubjectLabel =
        ev.subjectLabel ||
        matched?.subject.name ||
        matched?.subject.code ||
        undefined;

      if (ev.source === 'google' || !ev.colorId || !ev.workType || (resolvedSubjectId && !ev.subjectId)) {
        return {
          ...ev,
          workType,
          colorId,
          subjectId: resolvedSubjectId,
          subjectLabel: resolvedSubjectLabel,
        };
      }
      return ev;
    }

    if (ev.source === 'google' && !ev.colorId) {
      return {
        ...ev,
        colorId: GENERAL_EVENT_COLOR_ID,
      };
    }

    return ev;
  });
}

function normalizeTaskEventLinkKey(title: string): string {
  const cleaned = title
    .replace(/^(Study|Work|Submit|Submission|Assignment|Test|Exam|Daily|Exam Prep)\s*[:·-]\s*/i, '')
    .replace(/^(?:Work\s+on|Study\s+for|Prep(?:\s+for)?\s*:?)\s+/i, '')
    .replace(/^([A-Z]{2,5}\s*-?\s*\d{2,4}[A-Z]?)\s*:\s*(?:Prep|Study)\s+for\s+/i, '$1 ')
    .trim();
  return normalizeKey(cleaned);
}

export function isTaskAlreadyOnCalendar(
  task: TodoTaskItem,
  events: CalendarEventItem[]
): boolean {
  if (task.calendarEventId && events.some((ev) => ev.id === task.calendarEventId)) {
    return true;
  }
  const taskKey = normalizeTaskEventLinkKey(task.title);
  if (!taskKey) return false;
  return events.some(
    (ev) =>
      ev.linkedTaskId === task.id ||
      normalizeTaskEventLinkKey(ev.title) === taskKey
  );
}

/**
 * Prevents redundant submission chips when an assignment deadline is already shown
 * as a dedicated submission task or calendar submission event on that day.
 */
export function isAssignmentSubmissionOnCalendar(
  assignment: CanvasAssignmentItem,
  events: CalendarEventItem[],
  tasks: TodoTaskItem[]
): boolean {
  if (!assignment.dueAt) return false;
  const dueKey = toLocalDateKey(assignment.dueAt);
  const assignNorm = normalizeKey(assignment.title);
  if (!assignNorm) return false;

  const hasSubmissionEvent = events.some((ev) => {
    if (toLocalDateKey(ev.start) !== dueKey) return false;
    if (ev.workType !== 'submission') return false;
    return normalizeTaskEventLinkKey(ev.title).includes(assignNorm);
  });
  if (hasSubmissionEvent) return true;

  return tasks.some((t) => {
    if (!t.due || toLocalDateKey(t.due) !== dueKey) return false;
    if (t.workType !== 'submission') return false;
    return normalizeTaskEventLinkKey(t.title).includes(assignNorm);
  });
}

/**
 * Interprets TimeEdit / Google Calendar exam blocks (e.g. "Exam of Linear Algebra",
 * "CHEM 112 Retake", "Algorithms Tentamen") directly into ExamItem entries so exams
 * imported from calendar feeds appear in Upcoming -> Exams even when absent from Canvas.
 */
export function extractExamsFromCalendarEvents(
  events: CalendarEventItem[],
  modules: AcademicModule[]
): ExamItem[] {
  const extracted: ExamItem[] = [];

  for (const ev of events) {
    if (
      ev.id.startsWith('submission-ev-') ||
      ev.isReminder ||
      ev.isAllDay ||
      ev.linkedTaskId
    ) {
      continue;
    }
    const rawTitle = ev.title.trim();
    if (!rawTitle) continue;

    const examInfo = classifyCalendarEventExam(ev);
    if (!examInfo.isExam) continue;

    const isTimetable = isTimetableCalendarEvent(ev);
    const cleanTitle = isTimetable ? stripTimetableCourseId(rawTitle) : rawTitle;
    const combinedText = `${cleanTitle} ${ev.description ?? ''}`.trim();
    const matched =
      matchSubjectInModules(cleanTitle, modules) ??
      matchSubjectInModules(combinedText, modules);
    const codeFromTitle = extractCourseCodeFromText(cleanTitle);
    const inferredStem = inferSubjectStemFromExamTitle(cleanTitle);

    const courseCode =
      matched?.subject.code ??
      codeFromTitle ??
      (inferredStem ? buildCodeFromSubjectStem(inferredStem) : 'EXAM');
    const courseName =
      matched?.subject.name ?? inferredStem ?? codeFromTitle ?? 'Exam';

    extracted.push({
      id: `cal-exam-${ev.id}`,
      courseCode,
      courseName,
      title: cleanTitle,
      dateTime: ev.start,
      location: ev.location || undefined,
      isRetake: examInfo.isRetake,
      subjectId: matched?.subject.id,
      source: 'calendar',
    });
  }

  return extracted;
}

/**
 * Merges stored (Canvas/manual) exams with calendar-detected exam blocks (TimeEdit/Google),
 * binding subject IDs cleanly and eliminating duplicates without touching Module subjects.
 */
export function mergeCalendarAndStoredExams(
  storedExams: ExamItem[],
  events: CalendarEventItem[],
  modules: AcademicModule[],
  dismissedExamIds: ReadonlySet<string> = new Set()
): ExamItem[] {
  const boundStored = bindExamsToModuleSubjects(
    storedExams.filter((e) => !dismissedExamIds.has(e.id)),
    modules
  );
  const fromCalendar = extractExamsFromCalendarEvents(events, modules).filter(
    (e) => !dismissedExamIds.has(e.id)
  );

  const merged = [...boundStored];

  for (const calExam of fromCalendar) {
    const calDate = calExam.dateTime ? toLocalDateKey(calExam.dateTime) : '';
    const calTitleKey = normalizeKey(calExam.title);
    const calSubjectKey = normalizeKey(
      `${calExam.courseCode}-${calExam.isRetake ? 'retake' : 'normal'}`
    );

    const existingIdx = merged.findIndex((existing) => {
      const sameRetake = Boolean(existing.isRetake) === Boolean(calExam.isRetake);
      if (!sameRetake) {
        return false;
      }
      const existingDate = existing.dateTime ? toLocalDateKey(existing.dateTime) : '';
      const datesConflict = Boolean(calDate && existingDate && calDate !== existingDate);
      if (
        !datesConflict &&
        normalizeKey(`${existing.courseCode}-${existing.title}`) ===
          normalizeKey(`${calExam.courseCode}-${calExam.title}`)
      ) {
        return true;
      }
      if (!datesConflict && calTitleKey && normalizeKey(existing.title) === calTitleKey) {
        return true;
      }
      if (calDate && existingDate && existingDate === calDate) {
        if (existing.subjectId && calExam.subjectId && existing.subjectId === calExam.subjectId) {
          return true;
        }
        if (
          normalizeKey(`${existing.courseCode}-${existing.isRetake ? 'retake' : 'normal'}`) ===
          calSubjectKey
        ) {
          return true;
        }
      }
      return false;
    });

    if (existingIdx >= 0) {
      const existing = merged[existingIdx];
      merged[existingIdx] = {
        ...existing,
        location: existing.location || calExam.location,
        subjectId: existing.subjectId || calExam.subjectId,
      };
    } else {
      merged.push(calExam);
    }
  }

  return sortExamsByDate(merged);
}

/**
 * Converts Canvas assignment due dates into timed submission markers placed directly on the
 * hourly schedule grid (never in the top Daily Uni Life reminder header row).
 */
export function buildSubmissionCalendarEvents(
  assignments: CanvasAssignmentItem[],
  existingEvents: CalendarEventItem[],
  tasks: TodoTaskItem[],
  modules: AcademicModule[]
): CalendarEventItem[] {
  const result: CalendarEventItem[] = [];
  for (const assignment of assignments) {
    if (!assignment.dueAt) continue;
    if (isAssignmentSubmissionOnCalendar(assignment, existingEvents, tasks)) {
      continue;
    }

    const dueDt = new Date(assignment.dueAt);
    if (Number.isNaN(dueDt.getTime())) continue;

    const minStartDt = new Date(dueDt);
    minStartDt.setHours(6, 0, 0, 0);

    const endDt = new Date(dueDt);
    if (endDt.getHours() < 6) {
      endDt.setHours(6, 45, 0, 0);
    }

    const startDt = new Date(endDt.getTime() - 45 * 60 * 1000);
    const clampedStart = startDt.getTime() < minStartDt.getTime() ? minStartDt : startDt;

    const matched = matchSubjectInModules(
      `${assignment.courseCode} ${assignment.courseName} ${assignment.title}`,
      modules
    );
    const colorId = resolveStudyBlockColorId(
      'submission',
      matched?.subject,
      matched?.module
    );

    const subjectLabel = (
      matched?.subject?.name ||
      assignment.courseName ||
      assignment.courseCode
    ).trim();

    result.push({
      id: `submission-ev-${assignment.id}`,
      title: assignment.title.trim() || assignment.courseCode,
      subjectLabel,
      start: clampedStart.toISOString(),
      end: endDt.toISOString(),
      isAllDay: false,
      isReminder: false,
      description: assignment.hasDescription
        ? assignment.plainDescription
        : undefined,
      colorId,
      workType: 'submission',
      source: 'preview',
    });
  }
  return result;
}

export interface AssignmentCompletionStatus {
  isCompleted: boolean;
  completedAt?: string;
  statusLabel?: 'Submitted' | 'Submitted late';
}

/**
 * Matches a Canvas/Upcoming assignment against completed To-Do tasks and persistent
 * History entries so completed items move to Finished with "Submitted" or "Submitted late"
 * instead of continuing to show as overdue.
 */
export function resolveAssignmentCompletion(
  assignment: CanvasAssignmentItem,
  tasks: TodoTaskItem[],
  history: TaskHistoryEntry[]
): AssignmentCompletionStatus {
  if (assignment.submitted) {
    if (assignment.dueAt && assignment.submittedAt) {
      const dueMs = new Date(assignment.dueAt).getTime();
      const doneMs = new Date(assignment.submittedAt).getTime();
      if (!Number.isNaN(dueMs) && !Number.isNaN(doneMs) && doneMs > dueMs) {
        return {
          isCompleted: true,
          completedAt: assignment.submittedAt,
          statusLabel: 'Submitted late',
        };
      }
    }
    return {
      isCompleted: true,
      completedAt: assignment.submittedAt,
      statusLabel: 'Submitted',
    };
  }

  const titleKey = normalizeKey(assignment.title);
  const cleanTitleKey = normalizeTaskEventLinkKey(assignment.title);
  if (!titleKey && !cleanTitleKey) {
    return { isCompleted: false };
  }

  const courseKey = isGenericCourseLabel(assignment.courseCode)
    ? ''
    : normalizeKey(assignment.courseCode);

  const candidates: Array<{
    title: string;
    completedAt: string;
    workType?: StudyWorkType;
  }> = [];

  for (const t of tasks) {
    if (!t.completed) continue;
    candidates.push({
      title: t.title,
      completedAt: t.completedAt || t.updatedAt,
      workType: t.workType,
    });
  }
  for (const h of history) {
    candidates.push({
      title: h.title,
      completedAt: h.completedAt,
      workType: h.workType,
    });
  }

  const matching: Array<{
    completedAt: string;
    priority: number;
  }> = [];

  for (const cand of candidates) {
    if (cand.workType === 'test') continue;
    const candRawKey = normalizeKey(cand.title);
    const candCleanKey = normalizeTaskEventLinkKey(cand.title);
    const titleMatched =
      (titleKey.length >= 4 &&
        (candRawKey.includes(titleKey) || candCleanKey.includes(titleKey))) ||
      (cleanTitleKey.length >= 4 &&
        (candCleanKey.includes(cleanTitleKey) || candRawKey.includes(cleanTitleKey)));
    if (!titleMatched) continue;

    if (courseKey) {
      const explicitCode = extractCourseCodeFromText(cand.title);
      if (explicitCode && normalizeKey(explicitCode) !== courseKey) {
        continue;
      }
    }

    const priority =
      cand.workType === 'submission'
        ? 3
        : cand.workType === 'assignment'
        ? 2
        : 1;
    matching.push({ completedAt: cand.completedAt, priority });
  }

  if (matching.length === 0) {
    return { isCompleted: false };
  }

  matching.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime();
  });

  const bestCompletedAt = matching[0].completedAt;
  if (assignment.dueAt && bestCompletedAt) {
    const dueMs = new Date(assignment.dueAt).getTime();
    const doneMs = new Date(bestCompletedAt).getTime();
    if (!Number.isNaN(dueMs) && !Number.isNaN(doneMs) && doneMs > dueMs) {
      return {
        isCompleted: true,
        completedAt: bestCompletedAt,
        statusLabel: 'Submitted late',
      };
    }
  }

  return {
    isCompleted: true,
    completedAt: bestCompletedAt,
    statusLabel: 'Submitted',
  };
}

export interface DailyProgressPoint {
  dateKey: string;
  dayLabel: string;
  completed: number;
  remaining: number;
  total: number;
}

export interface WeeklyProgressSummary {
  days: DailyProgressPoint[];
  totalCompleted: number;
  totalItems: number;
  percentage: number;
}

/**
 * Computes Sun–Sat task and assignment completion counts from live app state.
 * Deduplicates entries across active tasks, history archive, and assignments.
 */
export function computeWeeklyProgress(
  weekDates: Date[],
  tasks: TodoTaskItem[],
  history: TaskHistoryEntry[],
  assignments: CanvasAssignmentItem[],
  now: Date = new Date(),
  resetAt?: string | null
): WeeklyProgressSummary {
  const todayKey = toLocalDateKey(now);
  const resetMs = resetAt && resetAt.trim().length > 0 ? new Date(resetAt).getTime() : NaN;
  const hasReset = !Number.isNaN(resetMs);
  const isAtOrBeforeReset = (raw?: string | null): boolean => {
    if (!hasReset || !raw) return false;
    const ms = new Date(raw).getTime();
    return !Number.isNaN(ms) && ms <= resetMs;
  };
  const buckets = new Map<string, DailyProgressPoint>();

  for (const dt of weekDates) {
    const key = toLocalDateKey(dt);
    buckets.set(key, {
      dateKey: key,
      dayLabel: HUMAN_DAYS[dt.getDay()],
      completed: 0,
      remaining: 0,
      total: 0,
    });
  }

  const increment = (dateKey: string | null, isCompleted: boolean) => {
    if (!dateKey) return;
    const bucket = buckets.get(dateKey);
    if (!bucket) return;
    if (isCompleted) {
      bucket.completed += 1;
    } else {
      bucket.remaining += 1;
    }
    bucket.total += 1;
  };

  const seenTaskIds = new Set<string>();
  const activeAssignmentIds = new Set(assignments.map((a) => a.id));

  for (const task of tasks) {
    seenTaskIds.add(task.id);
    const hasDueDate = Boolean(task.due && task.due.trim().length > 0);
    if (!hasDueDate) continue;
    if (task.completed) {
      if (isAtOrBeforeReset(task.completedAt || task.updatedAt || task.due)) continue;
      const dateSource = task.completedAt || task.due;
      const dateKey = dateSource ? toLocalDateKey(dateSource) : null;
      increment(dateKey, true);
    } else {
      const dateKey = toLocalDateKey(task.due!);
      increment(dateKey, false);
    }
  }

  for (const entry of history) {
    if (seenTaskIds.has(entry.id)) continue;
    // Skip tasks explicitly recorded as unscheduled (no date or time assigned)
    if (entry.due !== undefined && entry.due.trim().length === 0) continue;
    if (isAtOrBeforeReset(entry.completedAt)) continue;
    if (entry.id.startsWith('assign-hist-')) {
      const origId = entry.id.slice('assign-hist-'.length);
      if (activeAssignmentIds.has(origId)) continue;
    }
    if (entry.completedAt) {
      increment(toLocalDateKey(entry.completedAt), true);
    }
  }

  for (const assignment of assignments) {
    const status = resolveAssignmentCompletion(assignment, tasks, history);
    if (status.isCompleted) {
      const dateSource = status.completedAt || assignment.submittedAt || assignment.dueAt;
      if (isAtOrBeforeReset(dateSource)) continue;
      if (dateSource) {
        increment(toLocalDateKey(dateSource), true);
      }
    } else if (assignment.dueAt) {
      increment(toLocalDateKey(assignment.dueAt), false);
    }
  }

  const days = weekDates.map(
    (dt) =>
      buckets.get(toLocalDateKey(dt)) ?? {
        dateKey: toLocalDateKey(dt),
        dayLabel: HUMAN_DAYS[dt.getDay()],
        completed: 0,
        remaining: 0,
        total: 0,
      }
  );

  const totalCompleted = days.reduce((sum, d) => sum + d.completed, 0);
  const totalItems = days.reduce((sum, d) => sum + d.total, 0);
  const percentage =
    totalItems > 0 ? Math.round((totalCompleted / totalItems) * 100) : 0;

  return {
    days,
    totalCompleted,
    totalItems,
    percentage,
  };
}

export interface ProgressHistoryWeekdayStat {
  weekday: number;
  label: string;
  fullLabel: string;
  completed: number;
  missed: number;
  total: number;
  completionRate: number | null;
}

export interface ProgressHistorySummary {
  totalCompleted: number;
  totalMissed: number;
  totalEvaluated: number;
  completionRate: number | null;
  avgMissedPerDay: number | null;
  avgMissedPerWeek: number | null;
  weekdays: ProgressHistoryWeekdayStat[];
}

function getIsoWeekBucketKey(dateKey: string): string {
  const dt = parseLocalDateKey(dateKey);
  if (!dt) return dateKey;
  dt.setDate(dt.getDate() - dt.getDay());
  return toLocalDateKey(dt);
}

/**
 * Computes completion rate, missed counts, daily/weekly miss averages,
 * and Sun–Sat breakdown from scheduled tasks, history, and assignments.
 * Unscheduled tasks (no due date) and items at/before `resetAt` are excluded.
 */
export function computeProgressHistoryStats(
  tasks: TodoTaskItem[],
  history: TaskHistoryEntry[],
  assignments: CanvasAssignmentItem[],
  now: Date = new Date(),
  resetAt?: string | null
): ProgressHistorySummary {
  const todayKey = toLocalDateKey(now);
  const resetMs = resetAt && resetAt.trim().length > 0 ? new Date(resetAt).getTime() : NaN;
  const hasReset = !Number.isNaN(resetMs);
  const resetDateKey = hasReset ? toLocalDateKey(resetAt!) : null;
  const isAtOrBeforeReset = (raw?: string | null): boolean => {
    if (!hasReset || !raw) return false;
    const ms = new Date(raw).getTime();
    return !Number.isNaN(ms) && ms <= resetMs;
  };
  const isDueBeforeReset = (dateKey: string | null): boolean => {
    if (!resetDateKey || !dateKey) return false;
    return dateKey < resetDateKey;
  };

  const weekdayBuckets = Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    label: WEEKDAY_LABELS[weekday],
    fullLabel: WEEKDAY_FULL_LABELS[weekday],
    completed: 0,
    missed: 0,
  }));
  const activePastDayKeys = new Set<string>();
  const activePastWeekKeys = new Set<string>();

  let totalCompleted = 0;
  let totalMissed = 0;

  const recordItem = (dateKey: string | null, isCompleted: boolean) => {
    if (!dateKey) return;
    const dt = parseLocalDateKey(dateKey);
    if (!dt) return;
    const wd = dt.getDay();
    if (isCompleted) {
      totalCompleted += 1;
      weekdayBuckets[wd].completed += 1;
      if (dateKey <= todayKey) {
        activePastDayKeys.add(dateKey);
        activePastWeekKeys.add(getIsoWeekBucketKey(dateKey));
      }
    } else if (dateKey < todayKey && !isDueBeforeReset(dateKey)) {
      // Only count incomplete scheduled items as missed once their day has passed
      // and ignore items due before the user's last reset date.
      totalMissed += 1;
      weekdayBuckets[wd].missed += 1;
      activePastDayKeys.add(dateKey);
      activePastWeekKeys.add(getIsoWeekBucketKey(dateKey));
    }
  };

  const seenTaskIds = new Set<string>();
  const activeAssignmentIds = new Set(assignments.map((a) => a.id));

  for (const task of tasks) {
    seenTaskIds.add(task.id);
    const hasDueDate = Boolean(task.due && task.due.trim().length > 0);
    if (!hasDueDate) continue;
    if (task.completed) {
      if (isAtOrBeforeReset(task.completedAt || task.updatedAt || task.due)) continue;
      recordItem(toLocalDateKey(task.completedAt || task.due!), true);
    } else {
      recordItem(toLocalDateKey(task.due!), false);
    }
  }

  for (const entry of history) {
    if (seenTaskIds.has(entry.id)) continue;
    if (entry.due !== undefined && entry.due.trim().length === 0) continue;
    if (isAtOrBeforeReset(entry.completedAt)) continue;
    if (entry.id.startsWith('assign-hist-')) {
      const origId = entry.id.slice('assign-hist-'.length);
      if (activeAssignmentIds.has(origId)) continue;
    }
    if (entry.completedAt) {
      recordItem(toLocalDateKey(entry.completedAt), true);
    }
  }

  for (const assignment of assignments) {
    const status = resolveAssignmentCompletion(assignment, tasks, history);
    if (status.isCompleted) {
      const dateSource = status.completedAt || assignment.submittedAt || assignment.dueAt;
      if (isAtOrBeforeReset(dateSource)) continue;
      if (dateSource) {
        recordItem(toLocalDateKey(dateSource), true);
      }
    } else if (assignment.dueAt) {
      recordItem(toLocalDateKey(assignment.dueAt), false);
    }
  }

  const totalEvaluated = totalCompleted + totalMissed;
  const completionRate =
    totalEvaluated > 0 ? Math.round((totalCompleted / totalEvaluated) * 100) : null;
  const avgMissedPerDay =
    activePastDayKeys.size > 0
      ? Math.round((totalMissed / activePastDayKeys.size) * 10) / 10
      : null;
  const avgMissedPerWeek =
    activePastWeekKeys.size > 0
      ? Math.round((totalMissed / activePastWeekKeys.size) * 10) / 10
      : null;

  const weekdays = weekdayBuckets.map((b) => {
    const total = b.completed + b.missed;
    return {
      ...b,
      total,
      completionRate: total > 0 ? Math.round((b.completed / total) * 100) : null,
    };
  });

  return {
    totalCompleted,
    totalMissed,
    totalEvaluated,
    completionRate,
    avgMissedPerDay,
    avgMissedPerWeek,
    weekdays,
  };
}

export interface ChartPoint {
  x: number;
  y: number;
}

/**
 * Generates a smooth SVG path using monotone cubic Hermite interpolation
 * so curves pass through every data point without overshooting bounds.
 */
export function buildMonotoneCubicPath(points: ChartPoint[]): string {
  const n = points.length;
  if (n < 2) return '';
  if (n === 2) {
    return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)} L ${points[1].x.toFixed(2)} ${points[1].y.toFixed(2)}`;
  }

  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = [];

  for (let i = 0; i < n - 1; i += 1) {
    const deltaX = points[i + 1].x - points[i].x;
    const deltaY = points[i + 1].y - points[i].y;
    dx.push(deltaX);
    dy.push(deltaY);
    m.push(deltaX !== 0 ? deltaY / deltaX : 0);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];

  for (let i = 1; i < n - 1; i += 1) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (m[i - 1] + m[i]) / 2;
    }
  }

  for (let i = 0; i < n - 1; i += 1) {
    if (Math.abs(m[i]) < 1e-9) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m[i];
      const b = tangents[i + 1] / m[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const t = 3 / h;
        tangents[i] = t * a * m[i];
        tangents[i + 1] = t * b * m[i];
      }
    }
  }

  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const step = dx[i] / 3;
    const cp1x = points[i].x + step;
    const cp1y = points[i].y + tangents[i] * step;
    const cp2x = points[i + 1].x - step;
    const cp2y = points[i + 1].y - tangents[i + 1] * step;
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${points[i + 1].x.toFixed(2)} ${points[i + 1].y.toFixed(2)}`;
  }

  return d;
}

export interface DailyHabitStats {
  scheduled: number;
  completed: number;
  percentage: number;
  isPaused?: boolean;
}

export interface WeeklyHabitSummary {
  scheduled: number;
  completed: number;
  percentage: number;
  pausedDaysCount: number;
}

/**
 * Checks whether a local YYYY-MM-DD date key is paused either historically
 * or via an active open-ended pause window (`pausedSince`).
 */
export function isHabitDatePaused(
  dateKey: string,
  pausedDates?: Set<string> | string[],
  pausedSince?: string | null
): boolean {
  if (pausedSince && dateKey >= pausedSince) return true;
  if (!pausedDates) return false;
  return Array.isArray(pausedDates)
    ? pausedDates.includes(dateKey)
    : pausedDates.has(dateKey);
}

export type HabitScheduleOverridesMap = Record<string, boolean>;

export function getHabitScheduleOverrideKey(habitId: string, dateKey: string): string {
  return `${habitId}|${dateKey}`;
}

/**
 * Checks whether a habit is scheduled on a specific local date, preferring any
 * explicit per-date override over the habit's default repeating weekday pattern.
 */
export function isHabitScheduledOnDate(
  habit: HabitItem,
  date: Date,
  scheduleOverrides?: HabitScheduleOverridesMap
): boolean {
  const dateKey = toLocalDateKey(date);
  const override = scheduleOverrides?.[getHabitScheduleOverrideKey(habit.id, dateKey)];
  if (typeof override === 'boolean') return override;
  return habit.days.includes(date.getDay());
}

/**
 * Returns 4 consecutive Sun–Sat weeks (28 days) anchored on the week containing `anchorDate`.
 */
export function getFourWeekDates(anchorDate: Date): Date[][] {
  const start = new Date(anchorDate);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - start.getDay());

  return Array.from({ length: 4 }, (_, weekIdx) =>
    Array.from({ length: 7 }, (_, dayIdx) => {
      const dt = new Date(start);
      dt.setDate(start.getDate() + weekIdx * 7 + dayIdx);
      return dt;
    })
  );
}

/**
 * Calculates scheduled vs completed habit counts for a single local date key.
 * Paused days return zero scheduled items with `isPaused: true` so they do not count.
 */
export function computeDailyHabitProgress(
  date: Date,
  habits: HabitItem[],
  logs: HabitLogsMap,
  pausedDates?: Set<string> | string[],
  pausedSince?: string | null,
  scheduleOverrides?: HabitScheduleOverridesMap
): DailyHabitStats {
  const dateKey = toLocalDateKey(date);

  if (isHabitDatePaused(dateKey, pausedDates, pausedSince)) {
    return { scheduled: 0, completed: 0, percentage: 0, isPaused: true };
  }

  const completedSet = new Set(logs[dateKey] ?? []);

  let scheduled = 0;
  let completed = 0;

  for (const habit of habits) {
    if (!isHabitScheduledOnDate(habit, date, scheduleOverrides)) continue;
    scheduled += 1;
    if (completedSet.has(habit.id)) {
      completed += 1;
    }
  }

  const percentage = scheduled > 0 ? Math.round((completed / scheduled) * 100) : 0;
  return { scheduled, completed, percentage };
}

/**
 * Aggregates habit completion across a week while excluding paused days off.
 */
export function computeWeeklyHabitProgress(
  weekDates: Date[],
  habits: HabitItem[],
  logs: HabitLogsMap,
  pausedDates?: Set<string> | string[],
  pausedSince?: string | null,
  scheduleOverrides?: HabitScheduleOverridesMap
): WeeklyHabitSummary {
  let scheduled = 0;
  let completed = 0;
  let pausedDaysCount = 0;

  for (const dt of weekDates) {
    const stats = computeDailyHabitProgress(
      dt,
      habits,
      logs,
      pausedDates,
      pausedSince,
      scheduleOverrides
    );
    if (stats.isPaused) {
      pausedDaysCount += 1;
      continue;
    }
    scheduled += stats.scheduled;
    completed += stats.completed;
  }

  const percentage = scheduled > 0 ? Math.round((completed / scheduled) * 100) : 0;
  return { scheduled, completed, percentage, pausedDaysCount };
}

export interface MindsetWeekdayAverage {
  weekday: number; // 0 = Sun ... 6 = Sat
  label: string;
  count: number;
  energy: number | null;
  focus: number | null;
  motivation: number | null;
}

export interface MindsetWeekdayPercentage {
  weekday: number; // 0 = Sun ... 6 = Sat
  label: string;
  fullLabel: string;
  count: number;
  percentage: number | null;
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAY_FULL_LABELS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/**
 * Calculates all-time average Energy, Focus, and Motivation scores for each day
 * of the week so recurring energy/focus patterns stand out.
 */
export function computeMindsetWeekdayAverages(
  logs: Array<{ date: string; energy: number; focus: number; motivation: number }>
): MindsetWeekdayAverage[] {
  const buckets = Array.from({ length: 7 }, () => ({
    count: 0,
    energy: 0,
    focus: 0,
    motivation: 0,
  }));

  for (const entry of logs) {
    const dt = new Date(`${entry.date}T12:00:00`);
    if (Number.isNaN(dt.getTime())) continue;
    const wd = dt.getDay();
    buckets[wd].count += 1;
    buckets[wd].energy += entry.energy;
    buckets[wd].focus += entry.focus;
    buckets[wd].motivation += entry.motivation;
  }

  return buckets.map((b, weekday) => ({
    weekday,
    label: WEEKDAY_LABELS[weekday],
    count: b.count,
    energy: b.count > 0 ? Math.round((b.energy / b.count) * 10) / 10 : null,
    focus: b.count > 0 ? Math.round((b.focus / b.count) * 10) / 10 : null,
    motivation: b.count > 0 ? Math.round((b.motivation / b.count) * 10) / 10 : null,
  }));
}

/**
 * Calculates a single simple overall average percentage per weekday (Sun–Sat)
 * from all logged mindset check-ins (where 10/10 across all three = 100%).
 */
export function computeMindsetWeekdayPercentages(
  logs: Array<{ date: string; energy: number; focus: number; motivation: number }>
): MindsetWeekdayPercentage[] {
  const buckets = Array.from({ length: 7 }, () => ({
    count: 0,
    totalPct: 0,
  }));

  for (const entry of logs) {
    const dt = new Date(`${entry.date}T12:00:00`);
    if (Number.isNaN(dt.getTime())) continue;
    const wd = dt.getDay();
    const entryPct = ((entry.energy + entry.focus + entry.motivation) / 30) * 100;
    buckets[wd].count += 1;
    buckets[wd].totalPct += entryPct;
  }

  return buckets.map((b, weekday) => ({
    weekday,
    label: WEEKDAY_LABELS[weekday],
    fullLabel: WEEKDAY_FULL_LABELS[weekday],
    count: b.count,
    percentage: b.count > 0 ? Math.round(b.totalPct / b.count) : null,
  }));
}

const ACADEMIC_TYPE_PREFIX_RE =
  /^(?:Study|Work|Submit|Submission|Assignment|Exam\s+Prep|Test|Exam)\s*[·:\-–—]\s*/i;

const GENERIC_COURSE_CODE_PREFIX_RE =
  /^[A-Z]{2,6}\s*-?\s*\d{1,4}[A-Z]?\s*:\s*/;

const UPPERCASE_SUBJECT_PREFIX_RE =
  /^([A-Z][A-Z0-9&/'\s\-]{2,48}):\s+/;

const NON_SUBJECT_UPPER_PREFIXES = new Set([
  'PREP',
  'NOTE',
  'NOTES',
  'TODO',
  'TO-DO',
  'STEP',
  'PART',
  'READ',
  'WATCH',
  'REVIEW',
  'LAB',
  'HW',
  'QUIZ',
  'EXAM',
  'TEST',
  'DUE',
  'FIX',
  'DRAFT',
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Removes redundant type prefixes ("Work · ", "Study · ") and optional leading
 * subject labels ("MATHEMATICS 2: ", "CS 301: ") so the assignment or task name
 * is always the headline.
 */
export function stripAcademicTitlePrefix(
  rawTitle: string,
  subjectHint?: { code?: string; name?: string } | null,
  options?: { stripSubject?: boolean }
): string {
  const original = (rawTitle ?? '').trim();
  if (!original) return '';

  let cleaned = original.replace(ACADEMIC_TYPE_PREFIX_RE, '').trim();

  if (options?.stripSubject) {
    const candidates = [subjectHint?.code, subjectHint?.name]
      .map((s) => s?.trim())
      .filter((s): s is string => Boolean(s));

    let strippedSubject = false;
    for (const candidate of candidates) {
      const flexibleCandidate = candidate
        .split(/\s+/)
        .map(escapeRegExp)
        .join('\\s+');
      const flexRe = new RegExp(`^${flexibleCandidate}\\s*[:·\\-–—]\\s*`, 'i');
      if (flexRe.test(cleaned)) {
        cleaned = cleaned.replace(flexRe, '').trim();
        strippedSubject = true;
        break;
      }
    }

    if (!strippedSubject && GENERIC_COURSE_CODE_PREFIX_RE.test(cleaned)) {
      cleaned = cleaned.replace(GENERIC_COURSE_CODE_PREFIX_RE, '').trim();
      strippedSubject = true;
    }

    if (!strippedSubject) {
      const upperMatch = cleaned.match(UPPERCASE_SUBJECT_PREFIX_RE);
      if (upperMatch) {
        const prefix = upperMatch[1].trim();
        const firstWord = prefix.split(/\s+/)[0];
        if (
          prefix === prefix.toUpperCase() &&
          prefix.length >= 4 &&
          !NON_SUBJECT_UPPER_PREFIXES.has(firstWord)
        ) {
          cleaned = cleaned.slice(upperMatch[0].length).trim();
        }
      }
    }
  }

  return cleaned || original;
}

const AUTO_MODULE_SUMMARY_LINE_RE =
  /^\s*Module\s+[^\n]*\(\s*[\d.]+\s*EC\s*\)[^\n]*$/i;

const AUTO_SUBJECT_EC_LINE_RE =
  /^\s*[A-Za-z0-9][A-Za-z0-9&/'\s\-]{1,48}\(\s*[\d.]+\s*EC\s*\)\s*$/i;

/**
 * Strips auto-generated EC metadata lines (e.g.
 * "Module 2: Smart Environments (15 EC) · MATHEMATICS 2 (2.5 EC)")
 * while preserving genuine user notes and assignment descriptions.
 */
export function stripAutoModuleSummary(description?: string): string | undefined {
  if (!description) return undefined;
  const kept = description
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return false;
      if (AUTO_MODULE_SUMMARY_LINE_RE.test(trimmed)) return false;
      if (AUTO_SUBJECT_EC_LINE_RE.test(trimmed)) return false;
      return true;
    });
  const result = kept.join('\n').trim();
  return result || undefined;
}

export function isStudyBlockEvent(
  ev: Pick<
    CalendarEventItem,
    | 'workType'
    | 'linkedTaskId'
    | 'isReadOnlyCalendar'
    | 'calendarName'
    | 'isAllDay'
    | 'isReminder'
    | 'title'
  >
): boolean {
  if (ev.isAllDay || ev.isReminder || ev.isReadOnlyCalendar) return false;
  if (isTimetableCalendarEvent(ev)) return false;
  if (ev.workType === 'study' || ev.workType === 'assignment') return true;
  if (ev.linkedTaskId) return true;
  return /^(?:(?:Study|Work|Exam\s+Prep)\s*[·:\-–—]|Study\s+for\s+|Work\s+on\s+)/i.test(
    ev.title
  );
}

/**
 * Finds To-Do tasks paired with a Calendar event so deleting either side
 * removes both for explicitly linked items (Daily Uni Life & Study & Work)
 * and title-matched Study & Work blocks without touching timetable classes.
 */
export function findPairedTasksForCalendarEvent(
  event: CalendarEventItem,
  tasks: TodoTaskItem[]
): TodoTaskItem[] {
  if (
    event.isReadOnlyCalendar ||
    event.id.startsWith('submission-ev-') ||
    isTimetableCalendarEvent(event)
  ) {
    return [];
  }

  const directMatches = tasks.filter(
    (t) =>
      (Boolean(event.linkedTaskId) && t.id === event.linkedTaskId) ||
      t.calendarEventId === event.id
  );
  if (directMatches.length > 0) {
    return directMatches;
  }

  if (!isStudyBlockEvent(event)) return [];

  const evKey = normalizeTaskEventLinkKey(event.title);
  if (!evKey) return [];

  return tasks.filter((t) => {
    if (t.category !== 'study_uni') return false;
    const taskKey = normalizeTaskEventLinkKey(t.title);
    return taskKey.length > 0 && taskKey === evKey;
  });
}

/**
 * Finds editable Calendar events paired with a To-Do task so deleting either
 * side stays consistent for explicitly linked items (Daily Uni Life & Study & Work)
 * and title-matched Study & Work blocks without touching read-only timetable classes.
 */
export function findPairedEventsForTask(
  task: TodoTaskItem,
  events: CalendarEventItem[]
): CalendarEventItem[] {
  const directMatches = events.filter(
    (ev) =>
      !ev.isReadOnlyCalendar &&
      !ev.id.startsWith('submission-ev-') &&
      !isTimetableCalendarEvent(ev) &&
      ((Boolean(task.calendarEventId) && ev.id === task.calendarEventId) ||
        ev.linkedTaskId === task.id)
  );
  if (directMatches.length > 0) {
    return directMatches;
  }

  if (task.category !== 'study_uni') return [];

  const taskKey = normalizeTaskEventLinkKey(task.title);
  if (!taskKey) return [];

  return events.filter((ev) => {
    if (!isStudyBlockEvent(ev)) return false;
    const evKey = normalizeTaskEventLinkKey(ev.title);
    return evKey.length > 0 && evKey === taskKey;
  });
}

export function isCalendarEventCompleted(
  ev: CalendarEventItem,
  tasks: TodoTaskItem[],
  assignments: CanvasAssignmentItem[] = [],
  history: TaskHistoryEntry[] = []
): boolean {
  if (ev.id.startsWith('submission-ev-')) {
    const assignmentId = ev.id.slice('submission-ev-'.length);
    const assignment = assignments.find((a) => a.id === assignmentId);
    if (assignment) {
      return resolveAssignmentCompletion(assignment, tasks, history).isCompleted;
    }
    return Boolean(ev.completed);
  }

  if (ev.isReadOnlyCalendar || isTimetableCalendarEvent(ev)) {
    return false;
  }

  const directMatches = tasks.filter(
    (t) =>
      (Boolean(ev.linkedTaskId) && t.id === ev.linkedTaskId) ||
      t.calendarEventId === ev.id
  );
  if (directMatches.length > 0) {
    return directMatches.some((t) => t.completed);
  }

  if (ev.linkedTaskId && history.some((h) => h.id === ev.linkedTaskId)) {
    return true;
  }

  const pairedTasks = findPairedTasksForCalendarEvent(ev, tasks);
  if (pairedTasks.length > 0) {
    return pairedTasks.some((t) => t.completed);
  }

  if (!ev.linkedTaskId && !isStudyBlockEvent(ev)) {
    const evKey = normalizeTaskEventLinkKey(ev.title);
    if (evKey) {
      const evDateKey = toLocalDateKey(ev.start);
      const hasCompletedSameDayDailyTask = tasks.some(
        (t) =>
          t.category === 'daily_life' &&
          t.completed &&
          normalizeTaskEventLinkKey(t.title) === evKey &&
          (!t.due || toLocalDateKey(t.due) === evDateKey)
      );
      if (hasCompletedSameDayDailyTask) {
        return true;
      }
    }
  }

  return Boolean(ev.completed);
}

export interface UpcomingSchedulePlacementDraft {
  title: string;
  category: ChecklistCategory;
  workType?: 'study' | 'assignment';
  subjectId?: string;
  linkedTaskId?: string;
  colorId: string;
  description: string;
  notes: string;
  dueDate: string;
  location: string;
  includeTask?: boolean;
  lockedContext: 'assignment' | 'exam_prep' | 'study_task' | 'daily_task' | 'general';
  rescheduleEventId?: string;
  rescheduleTaskId?: string;
  defaultDurationMin?: number;
}

export function buildQuickBarSubjectPlacementDraft(
  text: string,
  modules: AcademicModule[],
  overrides?: {
    category?: ChecklistCategory;
    workType?: 'study' | 'assignment';
    subjectId?: string;
    linkedTaskId?: string;
    description?: string;
    notes?: string;
    dueDate?: string;
    location?: string;
    includeTask?: boolean;
    lockedContext?: 'assignment' | 'exam_prep' | 'study_task' | 'daily_task' | 'general';
  }
): UpcomingSchedulePlacementDraft {
  const cleanTitle = text.trim();
  const targetCategory: ChecklistCategory = overrides?.category ?? 'study_uni';

  if (targetCategory === 'daily_life') {
    return {
      title: cleanTitle,
      category: 'daily_life',
      workType: undefined,
      subjectId: undefined,
      linkedTaskId: overrides?.linkedTaskId,
      colorId: GENERAL_EVENT_COLOR_ID,
      description: overrides?.description ?? '',
      notes: overrides?.notes ?? '',
      dueDate: overrides?.dueDate ?? '',
      location: overrides?.location ?? '',
      includeTask: overrides?.includeTask ?? true,
      lockedContext: overrides?.lockedContext ?? 'general',
    };
  }

  const cls = resolveDraftClassification(cleanTitle, modules, {
    forcedCategory: 'study_uni',
    forcedWorkType: overrides?.workType,
    explicitSubjectId: overrides?.subjectId,
  });
  const workType: 'study' | 'assignment' =
    overrides?.workType ?? (cls.workType === 'assignment' ? 'assignment' : 'study');
  const resolvedSubjectId = overrides?.subjectId ?? cls.subjectId;
  const matched = resolvedSubjectId
    ? matchSubjectInModules(cleanTitle, modules, resolvedSubjectId)
    : null;
  const colorId = matched
    ? resolveStudyBlockColorId(workType, matched.subject, matched.module)
    : resolveStudyBlockColorId(workType, cls.matchedSubject, cls.matchedModule);

  return {
    title: cleanTitle,
    category: 'study_uni',
    workType,
    subjectId: resolvedSubjectId,
    linkedTaskId: overrides?.linkedTaskId,
    colorId,
    description: overrides?.description ?? '',
    notes: overrides?.notes ?? '',
    dueDate: overrides?.dueDate ?? '',
    location: overrides?.location ?? '',
    includeTask: overrides?.includeTask ?? true,
    lockedContext: overrides?.lockedContext ?? 'general',
  };
}

export function buildUpcomingAssignmentScheduleDraft(
  assignment: CanvasAssignmentItem,
  modules: AcademicModule[]
): UpcomingSchedulePlacementDraft {
  const matched = matchSubjectInModules(
    `${assignment.courseCode} ${assignment.courseName} ${assignment.title}`,
    modules
  );
  const workType = 'assignment' as const;
  const colorId = resolveStudyBlockColorId(
    workType,
    matched?.subject,
    matched?.module
  );
  const rawTitle = assignment.title.trim() || assignment.courseCode;
  const cleanTitle = /^work\s+on\s+/i.test(rawTitle) ? rawTitle : `Work on ${rawTitle}`;
  const shortDescription = assignment.hasDescription
    ? assignment.plainDescription.slice(0, 200)
    : '';

  return {
    title: cleanTitle,
    category: 'study_uni',
    workType,
    subjectId: matched?.subject.id,
    colorId,
    description: shortDescription,
    notes: shortDescription,
    dueDate: assignment.dueAt ? assignment.dueAt.slice(0, 10) : '',
    location: '',
    lockedContext: 'assignment',
  };
}

export function buildUpcomingExamScheduleDraft(
  exam: ExamItem,
  modules: AcademicModule[]
): UpcomingSchedulePlacementDraft {
  const matched = matchSubjectInModules(
    `${exam.courseCode} ${exam.courseName} ${exam.title}`,
    modules,
    exam.subjectId
  );
  const workType = 'study' as const;
  const colorId = resolveStudyBlockColorId(
    workType,
    matched?.subject,
    matched?.module
  );
  const splitTitle = splitExamDisplayTitle(
    exam.title,
    matched?.subject ?? null
  );
  const rawExamTitle = splitTitle.primaryTitle || exam.title.trim() || exam.courseCode;
  const studyTitle = /^study\s+for\s+/i.test(rawExamTitle)
    ? rawExamTitle
    : `Study for ${rawExamTitle}`;

  return {
    title: studyTitle,
    category: 'study_uni',
    workType,
    subjectId: matched?.subject.id,
    colorId,
    description: exam.isRetake ? 'Retake exam study session' : 'Exam study session',
    notes: '',
    dueDate: exam.dateTime ? exam.dateTime.slice(0, 10) : '',
    location: '',
    lockedContext: 'exam_prep',
  };
}

export interface CalendarBlockTextClamp {
  titleClampClass:
    | 'line-clamp-1'
    | 'line-clamp-2'
    | 'line-clamp-3'
    | 'line-clamp-4'
    | 'line-clamp-5';
  subtitleClampClass: 'truncate' | 'line-clamp-2';
}

/**
 * Computes bounded multi-line clamping for calendar blocks based on rendered vertical pixels
 * so taller blocks remain readable without truncating prematurely or looking messy.
 */
export function getCalendarBlockTextClamp(
  heightPx: number,
  options?: {
    isExpanded?: boolean;
    isDayView?: boolean;
    hasResizeHandle?: boolean;
  }
): CalendarBlockTextClamp {
  const isLargerType = Boolean(options?.isExpanded || options?.isDayView);
  const reserveBottomPx = options?.hasResizeHandle ? 10 : 0;
  const availablePx = Math.max(0, heightPx - reserveBottomPx);

  let titleClampClass: CalendarBlockTextClamp['titleClampClass'];
  if (isLargerType) {
    if (availablePx >= 120) {
      titleClampClass = 'line-clamp-5';
    } else if (availablePx >= 96) {
      titleClampClass = 'line-clamp-4';
    } else if (availablePx >= 76) {
      titleClampClass = 'line-clamp-3';
    } else if (availablePx >= 56) {
      titleClampClass = 'line-clamp-2';
    } else {
      titleClampClass = 'line-clamp-1';
    }
  } else {
    if (availablePx >= 84) {
      titleClampClass = 'line-clamp-4';
    } else if (availablePx >= 64) {
      titleClampClass = 'line-clamp-3';
    } else if (availablePx >= 46) {
      titleClampClass = 'line-clamp-2';
    } else {
      titleClampClass = 'line-clamp-1';
    }
  }

  const subtitleWrapThreshold = isLargerType ? 72 : 58;
  const subtitleClampClass =
    availablePx >= subtitleWrapThreshold ? 'line-clamp-2' : 'truncate';

  return { titleClampClass, subtitleClampClass };
}

export interface ClickedGridSlotInput {
  dateKey: string;
  todayKey: string;
  clickedMin: number;
  nowMinutes: number;
  snapIntervalMin?: number;
  gridStartMin?: number;
  gridEndMin?: number;
  defaultDurationMin?: number;
  minDurationMin?: number;
}

/**
 * Resolves the initial [startMin, endMin] when clicking a calendar grid block.
 * If the clicked block is today and contains the live "now" red bar, snaps the start
 * forward right after the red bar (nowMinutes + 1) when the grid block start already passed.
 */
export function resolveClickedGridSlotRange({
  dateKey,
  todayKey,
  clickedMin,
  nowMinutes,
  snapIntervalMin = 30,
  gridStartMin = 6 * 60,
  gridEndMin = 24 * 60,
  defaultDurationMin = 60,
  minDurationMin = 15,
}: ClickedGridSlotInput): { startMin: number; endMin: number } {
  const safeSnap = Math.max(1, snapIntervalMin);
  const rawDefaultStart = Math.floor(clickedMin / safeSnap) * safeSnap;
  const maxDefaultStart = Math.max(gridStartMin, gridEndMin - defaultDurationMin);
  let startMin = Math.max(gridStartMin, Math.min(rawDefaultStart, maxDefaultStart));

  const clickedHour = Math.floor(clickedMin / 60);
  const nowHour = Math.floor(nowMinutes / 60);
  const isNowOnGrid = nowMinutes >= gridStartMin && nowMinutes < gridEndMin;

  if (dateKey === todayKey && isNowOnGrid && clickedHour === nowHour) {
    const rightAfterNow = Math.min(nowMinutes + 1, gridEndMin - minDurationMin);
    if (rightAfterNow > startMin) {
      startMin = rightAfterNow;
    }
  }

  const endMin = Math.min(
    gridEndMin,
    Math.max(startMin + minDurationMin, startMin + defaultDurationMin)
  );
  return { startMin, endMin };
}

export interface CalendarEventScheduleUpdate {
  date: string; // YYYY-MM-DD
  startTime?: string; // HH:mm
  endTime?: string; // HH:mm
  isAllDay?: boolean;
  isReminder?: boolean;
}

/**
 * Updates a CalendarEventItem to an exact target date and optional start/end time.
 * Preserves existing duration when timed times aren't explicitly overridden.
 */
export function rescheduleCalendarEventSchedule(
  event: CalendarEventItem,
  schedule: CalendarEventScheduleUpdate
): CalendarEventItem {
  const dateKey = schedule.date.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return event;

  if (schedule.isAllDay) {
    const startKey = toLocalDateKey(event.start);
    const endKey = toLocalDateKey(event.end || event.start);
    const spanDays =
      event.isAllDay && startKey && endKey && endKey > startKey
        ? Math.max(
            1,
            Math.round(
              (parseLocalDateKey(endKey).getTime() -
                parseLocalDateKey(startKey).getTime()) /
                86_400_000
            )
          )
        : 1;
    return {
      ...event,
      isAllDay: true,
      isReminder: false,
      start: dateKey,
      end: shiftDateKey(dateKey, spanDays),
    };
  }

  if (schedule.isReminder) {
    const reminderIso = new Date(`${dateKey}T09:00:00`).toISOString();
    return {
      ...event,
      isAllDay: false,
      isReminder: true,
      start: reminderIso,
      end: reminderIso,
    };
  }

  const timePattern = /^(\d{1,2}):(\d{2})$/;
  const startMatch = schedule.startTime ? timePattern.exec(schedule.startTime.trim()) : null;
  const endMatch = schedule.endTime ? timePattern.exec(schedule.endTime.trim()) : null;

  const [y, m, d] = dateKey.split('-').map(Number);

  if (startMatch) {
    const sh = Math.max(0, Math.min(23, Number(startMatch[1])));
    const sm = Math.max(0, Math.min(59, Number(startMatch[2])));
    const nextStart = new Date(y, (m || 1) - 1, d || 1, sh, sm, 0, 0);

    let nextEnd: Date;
    if (endMatch) {
      const eh = Math.max(0, Math.min(23, Number(endMatch[1])));
      const em = Math.max(0, Math.min(59, Number(endMatch[2])));
      nextEnd = new Date(y, (m || 1) - 1, d || 1, eh, em, 0, 0);
      if (nextEnd.getTime() <= nextStart.getTime()) {
        nextEnd = new Date(nextStart.getTime() + 15 * 60 * 1000);
      }
    } else {
      const origStartMs = new Date(event.start).getTime();
      const origEndMs = new Date(event.end).getTime();
      const durationMs =
        !event.isAllDay &&
        !event.isReminder &&
        Number.isFinite(origStartMs) &&
        Number.isFinite(origEndMs) &&
        origEndMs > origStartMs
          ? origEndMs - origStartMs
          : 60 * 60 * 1000;
      nextEnd = new Date(nextStart.getTime() + durationMs);
    }

    return {
      ...event,
      isAllDay: false,
      isReminder: false,
      start: nextStart.toISOString(),
      end: nextEnd.toISOString(),
    };
  }

  return shiftCalendarEventToDate(event, dateKey);
}

/**
 * Builds a calendar placement draft to reschedule an existing To-Do task by dragging
 * or tapping on the calendar (or typing a time manually via Type time).
 */
export function buildTaskReschedulePlacementDraft(
  task: TodoTaskItem,
  events: CalendarEventItem[],
  modules: AcademicModule[]
): UpcomingSchedulePlacementDraft {
  const paired = findPairedEventsForTask(task, events);
  const primaryPaired =
    paired.find((ev) => !ev.isReadOnlyCalendar && !ev.id.startsWith('submission-ev-')) ??
    paired[0];

  let defaultDurationMin = 60;
  if (primaryPaired && !primaryPaired.isAllDay && !primaryPaired.isReminder) {
    const ms = new Date(primaryPaired.end).getTime() - new Date(primaryPaired.start).getTime();
    if (Number.isFinite(ms) && ms >= 15 * 60 * 1000 && ms <= 8 * 60 * 60 * 1000) {
      defaultDurationMin = Math.round(ms / 60000);
    }
  }

  const base = buildQuickBarSubjectPlacementDraft(task.title, modules, {
    category: task.category,
    workType:
      task.category === 'study_uni'
        ? task.workType === 'assignment'
          ? 'assignment'
          : 'study'
        : undefined,
    subjectId: task.subjectId,
    linkedTaskId: task.id,
    description: primaryPaired?.description ?? task.notes ?? '',
    notes: task.notes ?? '',
    dueDate: task.due ? toLocalDateKey(task.due) : '',
    location: primaryPaired?.location ?? '',
    includeTask: false,
    lockedContext: task.category === 'daily_life' ? 'daily_task' : 'study_task',
  });

  return {
    ...base,
    includeTask: false,
    rescheduleTaskId: task.id,
    rescheduleEventId: primaryPaired?.id,
    defaultDurationMin,
  };
}

/**
 * Builds a calendar placement draft to move an existing calendar event by dragging
 * or tapping onto another slot on the calendar.
 */
export function buildEventReschedulePlacementDraft(
  event: CalendarEventItem,
  modules: AcademicModule[],
  tasks: TodoTaskItem[] = []
): UpcomingSchedulePlacementDraft {
  const pairedTasks = findPairedTasksForCalendarEvent(event, tasks);
  const primaryTask = pairedTasks[0];
  const isStudy = Boolean(
    event.workType === 'study' ||
      event.workType === 'assignment' ||
      primaryTask?.category === 'study_uni'
  );
  const category: ChecklistCategory = isStudy ? 'study_uni' : 'daily_life';
  const workType: 'study' | 'assignment' | undefined = isStudy
    ? event.workType === 'assignment' || primaryTask?.workType === 'assignment'
      ? 'assignment'
      : 'study'
    : undefined;

  let defaultDurationMin = 60;
  if (!event.isAllDay && !event.isReminder) {
    const ms = new Date(event.end).getTime() - new Date(event.start).getTime();
    if (Number.isFinite(ms) && ms >= 15 * 60 * 1000 && ms <= 8 * 60 * 60 * 1000) {
      defaultDurationMin = Math.round(ms / 60000);
    }
  }

  const base = buildQuickBarSubjectPlacementDraft(event.title, modules, {
    category,
    workType,
    subjectId: event.subjectId ?? primaryTask?.subjectId,
    linkedTaskId: primaryTask?.id ?? event.linkedTaskId,
    description: event.description ?? '',
    notes: primaryTask?.notes ?? '',
    dueDate: toLocalDateKey(event.start),
    location: event.location ?? '',
    includeTask: false,
    lockedContext: category === 'daily_life' ? 'daily_task' : 'study_task',
  });

  return {
    ...base,
    colorId: event.colorId || base.colorId,
    includeTask: false,
    rescheduleEventId: event.id,
    rescheduleTaskId: primaryTask?.id ?? event.linkedTaskId,
    defaultDurationMin,
  };
}

export interface PersistedTaskMeta {
  subjectId?: string;
  workType?: StudyWorkType;
  calendarEventId?: string;
}

/**
 * Merges freshly fetched Google Calendar events with local metadata and in-flight
 * optimistic creations so background syncs never strip an explicitly chosen subject
 * or downgrade a subject block to a generic Study tag.
 */
export function mergeRemoteEventsWithLocalMeta(
  remoteEvents: CalendarEventItem[],
  prevEvents: CalendarEventItem[],
  pendingIds: ReadonlySet<string> = new Set(),
  deletedTempIds: ReadonlySet<string> = new Set()
): CalendarEventItem[] {
  const prevById = new Map<string, CalendarEventItem>();
  for (const ev of prevEvents) {
    prevById.set(ev.id, ev);
  }

  const enrichedRemote = remoteEvents.map((ev) => {
    const prevEv = prevById.get(ev.id);
    if (!prevEv) return ev;
    const subjectId = ev.subjectId ?? prevEv.subjectId;
    const subjectLabel = ev.subjectLabel ?? prevEv.subjectLabel;
    const workType = ev.workType ?? prevEv.workType;
    const linkedTaskId = ev.linkedTaskId ?? prevEv.linkedTaskId;
    const colorId = ev.colorId ?? prevEv.colorId;
    if (
      subjectId === ev.subjectId &&
      subjectLabel === ev.subjectLabel &&
      workType === ev.workType &&
      linkedTaskId === ev.linkedTaskId &&
      colorId === ev.colorId
    ) {
      return ev;
    }
    return {
      ...ev,
      subjectId,
      subjectLabel,
      workType,
      linkedTaskId,
      colorId,
    };
  });

  const pendingLocal = prevEvents.filter(
    (ev) => pendingIds.has(ev.id) && !deletedTempIds.has(ev.id)
  );
  if (pendingLocal.length === 0) return enrichedRemote;

  const merged = [...enrichedRemote];
  const seen = new Set(merged.map((ev) => ev.id));
  for (const localEv of pendingLocal) {
    if (!seen.has(localEv.id)) {
      merged.push(localEv);
    }
  }
  merged.sort((a, b) => a.start.localeCompare(b.start));
  return merged;
}

/**
 * Merges freshly fetched Google Tasks with local task metadata, persisted cache,
 * and paired Google Calendar event metadata (from extendedProperties.private) so
 * subjectId, workType, and calendarEventId survive background syncs, reloads,
 * and fresh mobile sessions without polluting visible Google Tasks notes.
 */
export function mergeRemoteTasksWithLocalMeta(
  remoteTasks: TodoTaskItem[],
  prevTasks: TodoTaskItem[],
  metaById: Record<string, PersistedTaskMeta> = {},
  syncedEvents: CalendarEventItem[] = [],
  pendingIds: ReadonlySet<string> = new Set(),
  deletedTempIds: ReadonlySet<string> = new Set()
): TodoTaskItem[] {
  const prevById = new Map<string, TodoTaskItem>();
  for (const t of prevTasks) {
    prevById.set(t.id, t);
  }

  const eventByLinkedTaskId = new Map<string, CalendarEventItem>();
  for (const ev of syncedEvents) {
    if (ev.linkedTaskId && !eventByLinkedTaskId.has(ev.linkedTaskId)) {
      eventByLinkedTaskId.set(ev.linkedTaskId, ev);
    }
  }

  let anyChanged = false;
  const enrichedRemote = remoteTasks.map((t) => {
    const prevTask = prevById.get(t.id);
    const savedMeta = metaById[t.id];
    const pairedEvent = eventByLinkedTaskId.get(t.id);
    const isStudy = t.category === 'study_uni';

    const pairedStudyWorkType: StudyWorkType | undefined =
      pairedEvent?.workType === 'assignment' || pairedEvent?.workType === 'study'
        ? pairedEvent.workType
        : undefined;

    const subjectId = isStudy
      ? t.subjectId ?? prevTask?.subjectId ?? savedMeta?.subjectId ?? pairedEvent?.subjectId
      : undefined;
    const workType = isStudy
      ? t.workType ?? prevTask?.workType ?? savedMeta?.workType ?? pairedStudyWorkType
      : undefined;
    const calendarEventId =
      t.calendarEventId ??
      prevTask?.calendarEventId ??
      savedMeta?.calendarEventId ??
      pairedEvent?.id;

    if (
      subjectId === t.subjectId &&
      workType === t.workType &&
      calendarEventId === t.calendarEventId
    ) {
      return t;
    }
    anyChanged = true;
    return {
      ...t,
      subjectId,
      workType,
      calendarEventId,
    };
  });

  const pendingLocal = prevTasks.filter(
    (t) => pendingIds.has(t.id) && !deletedTempIds.has(t.id)
  );
  if (pendingLocal.length === 0) return anyChanged ? enrichedRemote : remoteTasks;

  const merged = [...enrichedRemote];
  const seen = new Set(merged.map((t) => t.id));
  for (const localTask of pendingLocal) {
    if (!seen.has(localTask.id)) {
      merged.unshift(localTask);
    }
  }
  return merged;
}

/**
 * Builds a fresh calendar placement draft from a completed study/work history entry
 * so multi-day study sessions can be scheduled again without altering the completed record.
 */
export function buildHistoryReschedulePlacementDraft(
  entry: TaskHistoryEntry,
  modules: AcademicModule[]
): UpcomingSchedulePlacementDraft {
  const workType: 'study' | 'assignment' =
    entry.workType === 'assignment' ? 'assignment' : 'study';

  return buildQuickBarSubjectPlacementDraft(entry.title, modules, {
    category: 'study_uni',
    workType,
    subjectId: entry.subjectId,
    notes: entry.notes ?? '',
    description: entry.notes ?? '',
    includeTask: true,
    lockedContext: 'general',
  });
}

