import { useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Plus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type {
  HabitItem,
  HabitLogsMap,
  HabitScheduleOverrides,
} from '../types';
import {
  computeDailyHabitProgress,
  getHabitMonthWeekWindow,
  getHabitScheduleOverrideKey,
  isHabitDatePaused,
  isHabitScheduledOnDate,
  toLocalDateKey,
} from '../utils/schedule';

interface HabitTrackerCardProps {
  habits: HabitItem[];
  habitLogs: HabitLogsMap;
  scheduleOverrides: HabitScheduleOverrides;
  todayKey: string;
  pausedSince: string | null;
  pausedDates: string[];
  onToggleEnabled: () => void;
  onToggleHabit: (habitId: string, dateKey: string) => void;
  onToggleScheduleDate: (
    habitId: string,
    dateKey: string,
    nextScheduled: boolean
  ) => void;
  onAddHabit: (name: string, days: number[]) => void;
  onUpdateHabitDays: (habitId: string, days: number[]) => void;
  onDeleteHabit: (habitId: string) => void;
}

const DAY_2 = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
const DAY_MINI = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

// Calm Google Calendar–harmonized accent bands across month Weeks 1–4 + Week 5 (days 29–31)
const WEEK_THEMES = [
  {
    headerBg: 'bg-[#3F5E78] dark:bg-[#2C4458]',
    dayBg: 'bg-[#4B6C87] dark:bg-[#345067]',
    boxBorder: 'border-[#4B6C87] dark:border-[#6F93B0]',
    boxFill: 'bg-[#3F5E78] border-[#3F5E78] dark:bg-[#527A9B] dark:border-[#527A9B]',
  },
  {
    headerBg: 'bg-[#2E7D5B] dark:bg-[#225C43]',
    dayBg: 'bg-[#398A67] dark:bg-[#296B4F]',
    boxBorder: 'border-[#398A67] dark:border-[#5EB08C]',
    boxFill: 'bg-[#2E7D5B] border-[#2E7D5B] dark:bg-[#3E8E6B] dark:border-[#3E8E6B]',
  },
  {
    headerBg: 'bg-[#9A6B2F] dark:bg-[#6E4D22]',
    dayBg: 'bg-[#A8783A] dark:bg-[#7E5929]',
    boxBorder: 'border-[#A8783A] dark:border-[#C79C63]',
    boxFill: 'bg-[#9A6B2F] border-[#9A6B2F] dark:bg-[#AC7C3E] dark:border-[#AC7C3E]',
  },
  {
    headerBg: 'bg-[#984F5B] dark:bg-[#6D3740]',
    dayBg: 'bg-[#A75C68] dark:bg-[#7D414B]',
    boxBorder: 'border-[#A75C68] dark:border-[#C78590]',
    boxFill: 'bg-[#984F5B] border-[#984F5B] dark:bg-[#AE616E] dark:border-[#AE616E]',
  },
  {
    headerBg: 'bg-[#634D84] dark:bg-[#493763]',
    dayBg: 'bg-[#715B94] dark:bg-[#564274]',
    boxBorder: 'border-[#715B94] dark:border-[#9B86BE]',
    boxFill: 'bg-[#634D84] border-[#634D84] dark:bg-[#7A639E] dark:border-[#7A639E]',
  },
] as const;

function formatCompactSpan(first: Date, last: Date): string {
  const fmt = (d: Date) =>
    d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (toLocalDateKey(first) === toLocalDateKey(last)) {
    return fmt(first);
  }
  return `${fmt(first)} – ${fmt(last)}`;
}

export function HabitTrackerCard({
  habits,
  habitLogs,
  scheduleOverrides,
  todayKey,
  pausedSince,
  pausedDates,
  onToggleEnabled,
  onToggleHabit,
  onToggleScheduleDate,
  onAddHabit,
  onUpdateHabitDays,
  onDeleteHabit,
}: HabitTrackerCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [weekShift, setWeekShift] = useState(0);
  const [newName, setNewName] = useState('');
  const [newDays, setNewDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [recentlyChecked, setRecentlyChecked] = useState<string | null>(null);

  const isEnabled = pausedSince === null;
  const pausedSet = useMemo(() => new Set(pausedDates), [pausedDates]);

  const weekWindow = useMemo(
    () => getHabitMonthWeekWindow(todayKey, weekShift),
    [todayKey, weekShift]
  );

  const weekNumber = weekWindow.weekNumber;
  const theme = WEEK_THEMES[weekNumber - 1];
  const isCompactWeek = weekWindow.dates.length < 7;

  const days = useMemo(() => {
    return weekWindow.dates.map((date) => {
      const key = toLocalDateKey(date);
      const isPaused = isHabitDatePaused(key, pausedSet, pausedSince);
      const stats = computeDailyHabitProgress(
        date,
        habits,
        habitLogs,
        pausedSet,
        pausedSince,
        scheduleOverrides
      );
      return {
        date,
        key,
        dowLabel: DAY_2[date.getDay()],
        dayNum: date.getDate(),
        isToday: key === todayKey,
        isPaused,
        weekNumber,
        theme,
        stats,
      };
    });
  }, [weekWindow.dates, weekNumber, theme, habits, habitLogs, pausedSet, pausedSince, scheduleOverrides, todayKey]);

  const logSetsByDate = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const day of days) {
      map.set(day.key, new Set(habitLogs[day.key] ?? []));
    }
    return map;
  }, [days, habitLogs]);

  const spanLabel = useMemo(() => {
    if (days.length === 0) return '';
    return formatCompactSpan(days[0].date, days[days.length - 1].date);
  }, [days]);

  const handleCellClick = (
    habit: HabitItem,
    day: (typeof days)[number],
    scheduled: boolean,
    checked: boolean,
    shiftKey: boolean
  ) => {
    if (isEditing || shiftKey) {
      onToggleScheduleDate(habit.id, day.key, !scheduled);
      return;
    }
    if (!isEnabled || day.isPaused || !scheduled) return;
    if (!checked) {
      const popKey = getHabitScheduleOverrideKey(habit.id, day.key);
      setRecentlyChecked(popKey);
      window.setTimeout(() => {
        setRecentlyChecked((prev) => (prev === popKey ? null : prev));
      }, 220);
    }
    onToggleHabit(habit.id, day.key);
  };

  const toggleNewDay = (dayIdx: number) => {
    setNewDays((prev) =>
      prev.includes(dayIdx)
        ? prev.filter((d) => d !== dayIdx)
        : [...prev, dayIdx].sort((a, b) => a - b)
    );
  };

  const handleToggleDefaultDay = (habit: HabitItem, dayIdx: number) => {
    const exists = habit.days.includes(dayIdx);
    const next = exists
      ? habit.days.filter((d) => d !== dayIdx)
      : [...habit.days, dayIdx].sort((a, b) => a - b);
    if (next.length === 0) return;
    onUpdateHabitDays(habit.id, next);
  };

  const handleCreateHabit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || newDays.length === 0) return;
    onAddHabit(trimmed, newDays);
    setNewName('');
    setNewDays([0, 1, 2, 3, 4, 5, 6]);
  };

  return (
    <section
      aria-label="Habit Tracker"
      data-testid="habit-tracker-card"
      data-expanded={isEnabled ? 'true' : 'false'}
      className="w-full flex flex-col bg-white dark:bg-[#13161E] border border-[#E5E5E3] dark:border-[#232734] rounded-xl overflow-hidden"
    >
      {/* Compact Header: Title + Week Switcher | Edit + iPhone On/Off Toggle */}
      <div
        className={`px-3 h-11 border-b flex items-center justify-between gap-2 shrink-0 transition-colors duration-300 ${
          isEnabled
            ? 'border-[#EAEAE8] dark:border-[#232734]'
            : 'border-transparent'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <h2 className="text-[14px] font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] whitespace-nowrap">
            Habits
          </h2>
          {isEnabled ? (
            <>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setWeekShift((prev) => prev - 1)}
                  aria-label="Previous week"
                  data-testid="habits-prev-week"
                  className="h-7 w-7 sm:h-5 sm:w-5 inline-flex items-center justify-center rounded text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setWeekShift((prev) => prev + 1)}
                  aria-label="Next week"
                  data-testid="habits-next-week"
                  className="h-7 w-7 sm:h-5 sm:w-5 inline-flex items-center justify-center rounded text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <span
                data-testid="habits-date-range"
                className="text-[10.5px] font-mono tabular-nums truncate whitespace-nowrap text-[#71717A] dark:text-[#9CA3AF]"
              >
                {spanLabel}
              </span>
              <div
                aria-hidden={weekShift === 0}
                className={`inline-grid overflow-hidden transition-[grid-template-columns,opacity,transform,margin] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                  weekShift === 0
                    ? 'grid-cols-[0fr] opacity-0 -translate-x-1 scale-95 mr-0 pointer-events-none'
                    : 'grid-cols-[1fr] opacity-100 translate-x-0 scale-100 mr-1.5'
                }`}
              >
                <div className="min-w-0 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setWeekShift(0)}
                    tabIndex={weekShift === 0 ? -1 : 0}
                    disabled={weekShift === 0}
                    aria-label="Today"
                    title="Today"
                    data-testid="habits-today-btn"
                    className="h-8 sm:h-7 px-2.5 text-xs font-medium rounded-md border border-[#E4E4E7] dark:border-[#2A2F3D] bg-transparent text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F5] dark:hover:bg-[#1E222D] active:scale-[0.96] transition-[background-color,color,transform] duration-150 whitespace-nowrap cursor-pointer"
                  >
                    Today
                  </button>
                </div>
              </div>
            </>
          ) : (
            <span
              data-testid="habits-paused-status"
              className="text-[10.5px] text-[#71717A] dark:text-[#8B93A7] whitespace-nowrap"
            >
              · Off
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isEnabled && (
            <button
              type="button"
              data-testid="habits-manage-toggle"
              onClick={() => setIsEditing((prev) => !prev)}
              className={`h-8 sm:h-6 px-2.5 sm:px-2 rounded text-[11px] font-medium border inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isEditing
                  ? 'bg-[#18181B] dark:bg-[#3F5E78] border-[#18181B] dark:border-[#3F5E78] text-white'
                  : 'border-[#E4E4E7] dark:border-[#2A2F3D] bg-white dark:bg-[#13161E] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D]'
              }`}
            >
              {isEditing ? (
                <span>Done</span>
              ) : (
                <>
                  <SlidersHorizontal className="w-2.5 h-2.5" strokeWidth={2} />
                  <span>Edit</span>
                </>
              )}
            </button>
          )}

          {/* Single iPhone-style On/Off Toggle Switch */}
          <button
            type="button"
            role="switch"
            aria-checked={isEnabled}
            aria-label={isEnabled ? 'Turn habit tracker off' : 'Turn habit tracker on'}
            title={
              isEnabled
                ? 'Switch off to fold away and pause tracking'
                : 'Switch on to open and resume tracking from today'
            }
            data-testid="habits-pause-toggle"
            onClick={() => {
              if (isEnabled) {
                if (isEditing) setIsEditing(false);
                setWeekShift(0);
              }
              onToggleEnabled();
            }}
            className={`relative inline-flex h-[20px] w-[36px] shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3F5E78] ${
              isEnabled
                ? 'bg-[#2E7D5B] dark:bg-[#4B9A77]'
                : 'bg-[#D4D4D8] dark:bg-[#32394A]'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-[16px] w-[16px] rounded-full bg-white shadow-xs transition-transform duration-250 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                isEnabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Smoothly folding/unfolding matrix body */}
      <div
        data-testid="habits-fold-body"
        aria-hidden={!isEnabled}
        className={`grid cadence-fold ${
          isEnabled
            ? 'grid-rows-[1fr] opacity-100'
            : 'grid-rows-[0fr] opacity-0 pointer-events-none'
        }`}
      >
        <div
          className={`min-h-0 overflow-hidden origin-top transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isEnabled ? 'scale-y-100 translate-y-0' : 'scale-y-95 -translate-y-1.5'
          }`}
        >
      {/* Add-Habit Bar shown cleanly in Edit Mode */}
      {isEditing && (
        <form
          onSubmit={handleCreateHabit}
          className="cadence-panel-in px-4 py-2 border-b border-[#EAEAE8] dark:border-[#232734] bg-[#FAFAFA] dark:bg-[#161922] flex flex-wrap items-center gap-2"
        >
          <input
            type="text"
            placeholder="Add a new habit..."
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            data-testid="habit-new-name-input"
            className="flex-1 min-w-[160px] h-10 sm:h-7 rounded-md border border-[#E4E4E7] dark:border-[#2A2F3D] bg-white dark:bg-[#0E1117] px-2.5 text-[16px] sm:text-xs text-[#18181B] dark:text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#3F5E78]"
          />
          <div className="flex items-center gap-1" aria-label="Default repeating days">
            {DAY_MINI.map((lbl, idx) => {
              const active = newDays.includes(idx);
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => toggleNewDay(idx)}
                  aria-label={`Default ${DAY_SHORT[idx]}`}
                  className={`w-7 h-7 sm:w-6 sm:h-6 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#2E7D5B] dark:bg-[#4B9A77] text-white'
                      : 'bg-white dark:bg-[#1E222D] border border-[#E4E4E7] dark:border-[#2A2F3D] text-[#71717A] dark:text-[#9CA3AF]'
                  }`}
                >
                  {lbl}
                </button>
              );
            })}
          </div>
          <button
            type="submit"
            disabled={!newName.trim() || newDays.length === 0}
            data-testid="habit-add-submit"
            className="h-9 sm:h-7 px-3 sm:px-2.5 rounded-md bg-[#18181B] dark:bg-[#3F5E78] text-white text-xs sm:text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed shrink-0"
          >
            <Plus className="w-3 h-3" strokeWidth={2.2} />
            Add
          </button>
        </form>
      )}

      {/* Condensed Month-Week Matrix: Full 7-day Weeks 1–4 & smaller 1–3 day Week 5 */}
      <div className="overflow-x-auto flex-1">
        <table className="w-full h-full border-collapse table-fixed">
          <colgroup>
            <col className={isCompactWeek ? 'w-auto' : 'w-[128px] sm:w-[152px]'} />
            {days.map((day) => (
              <col
                key={day.key}
                className={
                  isCompactWeek
                    ? days.length === 1
                      ? 'w-[42px]'
                      : 'w-[36px] sm:w-[38px]'
                    : undefined
                }
              />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th
                rowSpan={2}
                className="sticky left-0 z-10 bg-[#FAFAFA] dark:bg-[#161922] border-b border-r border-[#EAEAE8] dark:border-[#232734] px-3 text-left text-[11.5px] font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] align-middle"
              >
                My Habits
              </th>
              <th
                colSpan={days.length}
                data-testid="habits-week-label"
                title={`Week ${weekNumber}`}
                className={`${theme.headerBg} text-white text-[10.5px] font-semibold py-0.5 text-center tracking-tight whitespace-nowrap`}
              >
                {days.length === 1 ? `W${weekNumber}` : `Week ${weekNumber}`}
              </th>
            </tr>

            <tr>
              {days.map((day) => (
                <th
                  key={day.key}
                  className={`${theme.dayBg} border-b border-[#EAEAE8]/20 py-0.5 px-0 text-center font-normal leading-[1.1] text-white ${
                    day.isPaused ? 'opacity-45 line-through' : ''
                  }`}
                >
                  <div
                    className={`mx-auto w-[28px] rounded py-0.5 flex flex-col items-center ${
                      day.isToday && !day.isPaused
                        ? 'bg-white/22 font-semibold'
                        : ''
                    }`}
                  >
                    <span className="text-[9.5px] opacity-90">{day.dowLabel}</span>
                    <span className="text-[10px] font-mono tabular-nums">
                      {day.dayNum}
                    </span>
                  </div>
                </th>
              ))}
            </tr>
          </thead>

          <tbody key={`week-body-${weekShift}`} className="cadence-fade-in">
            {habits.length === 0 ? (
              <tr>
                <td
                  colSpan={days.length + 1}
                  className="px-4 py-6 text-center text-xs text-[#71717A] dark:text-[#9CA3AF]"
                >
                  No habits yet. Click Edit to add one.
                </td>
              </tr>
            ) : (
              habits.map((habit) => (
                <tr
                  key={habit.id}
                  className="group border-b border-[#F2F2EF] dark:border-[#1B1F2A] hover:bg-[#FAFAFA]/80 dark:hover:bg-[#171B25]/70"
                >
                  <th
                    scope="row"
                    className="sticky left-0 z-10 bg-white dark:bg-[#13161E] group-hover:bg-[#FAFAFA] dark:group-hover:bg-[#171B25] border-r border-[#EAEAE8] dark:border-[#232734] pl-3 pr-2 py-0 text-left font-normal h-[30px] sm:h-[21px]"
                  >
                    <div className="flex items-center justify-between gap-1 min-w-0">
                      <span
                        title={habit.name}
                        className="text-[11.5px] leading-none text-[#18181B] dark:text-[#E4E4E7] truncate"
                      >
                        {habit.name}
                      </span>
                      {isEditing && (
                        <button
                          type="button"
                          onClick={() => onDeleteHabit(habit.id)}
                          aria-label={`Delete habit ${habit.name}`}
                          className="p-0.5 rounded text-[#A1A1AA] hover:text-[#B91C1C] dark:hover:text-[#F87171] transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  </th>

                  {days.map((day) => {
                    const scheduled = isHabitScheduledOnDate(
                      habit,
                      day.date,
                      scheduleOverrides
                    );
                    const checked =
                      scheduled &&
                      !day.isPaused &&
                      (logSetsByDate.get(day.key)?.has(habit.id) ?? false);
                    const popKey = getHabitScheduleOverrideKey(habit.id, day.key);
                    const isPop = recentlyChecked === popKey;
                    const todayBg =
                      day.isToday && !day.isPaused
                        ? 'bg-[#F1F5F8]/70 dark:bg-[#1A212C]/60'
                        : '';

                    return (
                      <td
                        key={day.key}
                        className={`p-0 h-[30px] sm:h-[21px] text-center align-middle ${todayBg}`}
                      >
                        {isEditing ? (
                          <button
                            type="button"
                            onClick={() =>
                              handleCellClick(habit, day, scheduled, checked, true)
                            }
                            aria-label={
                              scheduled
                                ? `Remove ${habit.name} on ${day.key}`
                                : `Schedule ${habit.name} on ${day.key}`
                            }
                            data-testid={`habit-edit-${habit.id}-${day.key}`}
                            className="w-full h-full inline-flex items-center justify-center cursor-pointer hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D]"
                          >
                            <span
                              className={`w-[12.5px] h-[12.5px] rounded-[2.5px] border transition-colors ${
                                scheduled
                                  ? `${day.theme.boxBorder} border-[1.5px] bg-transparent`
                                  : 'border-dashed border-[#D4D4D8] dark:border-[#2F3647]'
                              }`}
                            />
                          </button>
                        ) : scheduled ? (
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={checked}
                            disabled={!isEnabled || day.isPaused}
                            data-testid={`habit-check-${habit.id}-${day.key}`}
                            title={
                              day.isPaused
                                ? `${habit.name} · ${day.key} (off)`
                                : `${habit.name} · ${day.key} (Shift+click to remove from this day)`
                            }
                            onClick={(e) =>
                              handleCellClick(
                                habit,
                                day,
                                scheduled,
                                checked,
                                e.shiftKey
                              )
                            }
                            className={`w-full h-full inline-flex items-center justify-center ${
                              day.isPaused || !isEnabled
                                ? 'opacity-25 cursor-not-allowed'
                                : 'cursor-pointer hover:bg-[#F4F4F3]/70 dark:hover:bg-[#1E222D]/60'
                            }`}
                          >
                            <span
                              className={`relative w-[12.5px] h-[12.5px] rounded-[2.5px] border-[1.5px] inline-flex items-center justify-center transition-all duration-150 ${
                                checked
                                  ? `${day.theme.boxFill} text-white`
                                  : day.isPaused
                                  ? 'border-[#C4C4CC] dark:border-[#3A4154]'
                                  : `${day.theme.boxBorder} bg-transparent group-hover:scale-105`
                              } ${isPop ? 'cadence-check-pop' : ''}`}
                            >
                              {isPop && (
                                <span
                                  aria-hidden="true"
                                  className={`cadence-check-ring pointer-events-none absolute -inset-[1px] rounded-[3px] border ${day.theme.boxBorder}`}
                                />
                              )}
                              {checked && (
                                <Check className="w-[8.5px] h-[8.5px]" strokeWidth={3.2} />
                              )}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            tabIndex={-1}
                            aria-label={`${habit.name} not scheduled on ${day.key}`}
                            onClick={(e) => {
                              if (e.shiftKey) {
                                handleCellClick(habit, day, false, false, true);
                              }
                            }}
                            className="w-full h-full cursor-default"
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>

          {/* Percentage-Only Summary Row */}
          <tfoot>
            <tr className="border-t border-[#EAEAE8] dark:border-[#232734] bg-[#FAFAFA] dark:bg-[#161922]">
              <th
                scope="row"
                className="sticky left-0 z-10 bg-[#FAFAFA] dark:bg-[#161922] border-r border-[#EAEAE8] dark:border-[#232734] px-3 py-1 text-left text-[10.5px] font-medium text-[#52525B] dark:text-[#A1A1AA]"
              >
                Progress
              </th>
              {days.map((day) => (
                <td
                  key={day.key}
                  data-testid={`habit-progress-${day.key}`}
                  className={`py-1 text-center font-mono text-[10px] tabular-nums ${
                    day.isPaused
                      ? 'line-through text-[#A1A1AA] dark:text-[#525A70]'
                      : day.stats.scheduled > 0 && day.stats.percentage === 100
                      ? 'text-[#2E7D5B] dark:text-[#6BC49C] font-semibold'
                      : day.isToday
                      ? 'text-[#18181B] dark:text-[#F4F4F5] font-semibold'
                      : 'text-[#52525B] dark:text-[#A1A1AA]'
                  }`}
                >
                  {day.isPaused ? 'Off' : `${day.stats.percentage}%`}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Default repeating-days editor tucked neatly inside Edit Mode */}
      {isEditing && habits.length > 0 && (
        <div className="cadence-panel-in px-4 py-2.5 border-t border-[#EAEAE8] dark:border-[#232734] bg-[#FAFAFA] dark:bg-[#161922]">
          <p className="text-[11px] text-[#71717A] dark:text-[#9CA3AF] mb-2">
            Default repeating days (per-day overrides in the grid above take priority)
          </p>
          <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-1.5">
            {habits.map((habit) => (
              <li
                key={habit.id}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <span className="text-[#3F3F46] dark:text-[#D4D4D8] truncate min-w-0">
                  {habit.name}
                </span>
                <div className="flex items-center gap-0.5 shrink-0">
                  {DAY_MINI.map((lbl, idx) => {
                    const active = habit.days.includes(idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleToggleDefaultDay(habit, idx)}
                        aria-label={`${habit.name} default on ${DAY_SHORT[idx]}`}
                        className={`w-5 h-5 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#EAF3EE] text-[#18402C] border border-[#A7D0BA] dark:bg-[#172B22] dark:text-[#CBE8D8] dark:border-[#2B5340]'
                            : 'bg-white dark:bg-[#1B1F2A] text-[#A1A1AA] dark:text-[#6B7280] border border-[#E4E4E7] dark:border-[#2A2F3D]'
                        }`}
                      >
                        {lbl}
                      </button>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
        </div>
      </div>
    </section>
  );
}
