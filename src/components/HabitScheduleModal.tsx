import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { HabitItem, HabitScheduleOverrides } from '../types';
import {
  getHabitMonthWeekNumber,
  getHabitMonthWeeks,
  getHabitScheduleOverrideKey,
  isHabitScheduledOnDate,
  parseLocalDateKey,
  shiftMonth,
  toLocalDateKey,
} from '../utils/schedule';

interface HabitScheduleModalProps {
  isOpen: boolean;
  habits: HabitItem[];
  scheduleOverrides: HabitScheduleOverrides;
  todayKey: string;
  onClose: () => void;
  onToggleWeekday: (
    habit: HabitItem,
    weekday: number,
    nextScheduled: boolean,
    fromYear: number,
    fromMonthIndex: number
  ) => void;
  onToggleDate: (
    habitId: string,
    dateKey: string,
    nextScheduled: boolean
  ) => void;
  onAddHabit: (name: string, days: number[]) => void;
  onDeleteHabit: (habitId: string) => void;
}

const DAY_2 = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

// Exact same calm accent bands as HabitTrackerCard across Weeks 1–5
const WEEK_THEMES = [
  {
    headerBg: 'bg-[#3F5E78] dark:bg-[#2C4458]',
    dayBg: 'bg-[#4B6C87] dark:bg-[#345067]',
    boxFill: 'bg-[#3F5E78] border-[#3F5E78] dark:bg-[#527A9B] dark:border-[#527A9B]',
    boxHover: 'hover:border-[#4B6C87]/60 dark:hover:border-[#6F93B0]/60',
    activeTab:
      'bg-[#3F5E78] text-white dark:bg-[#3F5E78] dark:text-white border-[#3F5E78]',
    inactiveTab:
      'text-[#52525B] dark:text-[#9CA3AF] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] border-transparent',
    softCell: 'border-[#E4E4E7] dark:border-[#262B38] bg-[#F8F8F7] dark:bg-[#171B24] text-[#71717A] dark:text-[#8E96AA]',
  },
  {
    headerBg: 'bg-[#2E7D5B] dark:bg-[#225C43]',
    dayBg: 'bg-[#398A67] dark:bg-[#296B4F]',
    boxFill: 'bg-[#2E7D5B] border-[#2E7D5B] dark:bg-[#3E8E6B] dark:border-[#3E8E6B]',
    boxHover: 'hover:border-[#398A67]/60 dark:hover:border-[#5EB08C]/60',
    activeTab:
      'bg-[#2E7D5B] text-white dark:bg-[#2E7D5B] dark:text-white border-[#2E7D5B]',
    inactiveTab:
      'text-[#52525B] dark:text-[#9CA3AF] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] border-transparent',
    softCell: 'border-[#E4E4E7] dark:border-[#262B38] bg-[#F8F8F7] dark:bg-[#171B24] text-[#71717A] dark:text-[#8E96AA]',
  },
  {
    headerBg: 'bg-[#9A6B2F] dark:bg-[#6E4D22]',
    dayBg: 'bg-[#A8783A] dark:bg-[#7E5929]',
    boxFill: 'bg-[#9A6B2F] border-[#9A6B2F] dark:bg-[#AC7C3E] dark:border-[#AC7C3E]',
    boxHover: 'hover:border-[#A8783A]/60 dark:hover:border-[#C79C63]/60',
    activeTab:
      'bg-[#9A6B2F] text-white dark:bg-[#8E622A] dark:text-white border-[#9A6B2F]',
    inactiveTab:
      'text-[#52525B] dark:text-[#9CA3AF] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] border-transparent',
    softCell: 'border-[#E4E4E7] dark:border-[#262B38] bg-[#F8F8F7] dark:bg-[#171B24] text-[#71717A] dark:text-[#8E96AA]',
  },
  {
    headerBg: 'bg-[#984F5B] dark:bg-[#6D3740]',
    dayBg: 'bg-[#A75C68] dark:bg-[#7D414B]',
    boxFill: 'bg-[#984F5B] border-[#984F5B] dark:bg-[#AE616E] dark:border-[#AE616E]',
    boxHover: 'hover:border-[#A75C68]/60 dark:hover:border-[#C78590]/60',
    activeTab:
      'bg-[#984F5B] text-white dark:bg-[#8C4853] dark:text-white border-[#984F5B]',
    inactiveTab:
      'text-[#52525B] dark:text-[#9CA3AF] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] border-transparent',
    softCell: 'border-[#E4E4E7] dark:border-[#262B38] bg-[#F8F8F7] dark:bg-[#171B24] text-[#71717A] dark:text-[#8E96AA]',
  },
  {
    headerBg: 'bg-[#634D84] dark:bg-[#493763]',
    dayBg: 'bg-[#715B94] dark:bg-[#564274]',
    boxFill: 'bg-[#634D84] border-[#634D84] dark:bg-[#7A639E] dark:border-[#7A639E]',
    boxHover: 'hover:border-[#715B94]/60 dark:hover:border-[#9B86BE]/60',
    activeTab:
      'bg-[#634D84] text-white dark:bg-[#5C467B] dark:text-white border-[#634D84]',
    inactiveTab:
      'text-[#52525B] dark:text-[#9CA3AF] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] border-transparent',
    softCell: 'border-[#E4E4E7] dark:border-[#262B38] bg-[#F8F8F7] dark:bg-[#171B24] text-[#71717A] dark:text-[#8E96AA]',
  },
] as const;

export function HabitScheduleModal({
  isOpen,
  habits,
  scheduleOverrides,
  todayKey,
  onClose,
  onToggleWeekday,
  onToggleDate,
  onAddHabit,
  onDeleteHabit,
}: HabitScheduleModalProps) {
  const anchor = useMemo(() => parseLocalDateKey(todayKey), [todayKey]);
  const todayWeekNum = useMemo(() => getHabitMonthWeekNumber(anchor), [anchor]);

  const [monthOffset, setMonthOffset] = useState(0);
  const [editMode, setEditMode] = useState<'repeat' | 'single'>('repeat');
  const [selectedWeekNum, setSelectedWeekNum] = useState<number>(todayWeekNum);
  const [newName, setNewName] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setMonthOffset(0);
      setEditMode('repeat');
      setSelectedWeekNum(todayWeekNum);
      setNewName('');
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, todayWeekNum, onClose]);

  const { year, monthIndex } = useMemo(
    () => shiftMonth(anchor.getFullYear(), anchor.getMonth(), monthOffset),
    [anchor, monthOffset]
  );

  const monthLabel = useMemo(() => {
    const dt = new Date(year, monthIndex, 1, 12, 0, 0);
    return dt.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }, [year, monthIndex]);

  const weekGroups = useMemo(
    () => getHabitMonthWeeks(year, monthIndex),
    [year, monthIndex]
  );

  useEffect(() => {
    if (monthOffset === 0) {
      setSelectedWeekNum(Math.min(todayWeekNum, weekGroups.length));
    } else {
      setSelectedWeekNum((cur) => Math.min(Math.max(1, cur), weekGroups.length));
    }
  }, [monthOffset, todayWeekNum, weekGroups.length]);

  const allDays = useMemo(() => {
    return weekGroups.flatMap((group) => {
      const theme = WEEK_THEMES[group.weekNumber - 1];
      return group.dates.map((date) => {
        const key = toLocalDateKey(date);
        const activeCount = habits.reduce(
          (sum, h) =>
            sum + (isHabitScheduledOnDate(h, date, scheduleOverrides) ? 1 : 0),
          0
        );
        return {
          date,
          key,
          weekday: date.getDay(),
          dowLabel: DAY_2[date.getDay()],
          dayNum: date.getDate(),
          isToday: key === todayKey,
          weekNumber: group.weekNumber,
          theme,
          activeCount,
        };
      });
    });
  }, [weekGroups, habits, scheduleOverrides, todayKey]);

  const activeMobileWeek = Math.min(
    Math.max(1, selectedWeekNum),
    weekGroups.length
  );
  const mobileWeekDays = useMemo(
    () => allDays.filter((d) => d.weekNumber === activeMobileWeek),
    [allDays, activeMobileWeek]
  );
  const mobileWeekRangeLabel = useMemo(() => {
    if (mobileWeekDays.length === 0) return '';
    const first = mobileWeekDays[0].date;
    const last = mobileWeekDays[mobileWeekDays.length - 1].date;
    const fmt = (d: Date) =>
      d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return mobileWeekDays.length === 1
      ? fmt(first)
      : `${fmt(first)} – ${fmt(last)}`;
  }, [mobileWeekDays]);

  if (!isOpen) return null;

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onAddHabit(trimmed, [0, 1, 2, 3, 4, 5, 6]);
    setNewName('');
  };

  const handleCellClick = (
    habit: HabitItem,
    day: (typeof allDays)[number],
    scheduled: boolean,
    shiftKey: boolean
  ) => {
    if (editMode === 'single' || shiftKey) {
      onToggleDate(habit.id, day.key, !scheduled);
      return;
    }
    onToggleWeekday(habit, day.weekday, !scheduled, year, monthIndex);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit habit schedule"
      data-testid="habit-schedule-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="cadence-backdrop-in fixed inset-0 z-50 bg-[#18181B]/40 dark:bg-black/70 backdrop-blur-[1.5px] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="cadence-sheet-in sm:cadence-modal-in w-full sm:max-w-[1100px] bg-white dark:bg-[#13161E] border-t sm:border border-[#E5E5E3] dark:border-[#232734] rounded-t-2xl sm:rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[88dvh] sm:max-h-[86vh]">
        <div
          aria-hidden="true"
          className="w-9 h-1 rounded-full bg-[#D4D4D8] dark:bg-[#2F3545] mx-auto mt-2 shrink-0 sm:hidden"
        />

        {/* Header: Month Navigation | Every week / This day | Close */}
        <div className="px-3.5 sm:px-4 py-2.5 border-b border-[#EAEAE8] dark:border-[#232734] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 shrink-0">
          <div className="flex items-center justify-between sm:justify-start gap-1.5 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setMonthOffset((m) => m - 1)}
                  aria-label="Previous month"
                  data-testid="habit-modal-prev-month"
                  className="h-8 w-8 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setMonthOffset((m) => m + 1)}
                  aria-label="Next month"
                  data-testid="habit-modal-next-month"
                  className="h-8 w-8 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <h2
                data-testid="habit-modal-month-label"
                className="text-sm font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] whitespace-nowrap truncate"
              >
                {monthLabel}
              </h2>
              {monthOffset !== 0 && (
                <button
                  type="button"
                  onClick={() => setMonthOffset(0)}
                  className="h-7 px-2 text-xs font-medium rounded-md border border-[#E4E4E7] dark:border-[#2A2F3D] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F5] dark:hover:bg-[#1E222D] transition-colors cursor-pointer shrink-0"
                >
                  Today
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close habit schedule"
              className="sm:hidden h-8 w-8 inline-flex items-center justify-center rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F5] dark:hover:bg-[#1E222D] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto sm:ml-auto">
            <div
              role="tablist"
              aria-label="Edit mode"
              className="grid grid-cols-2 gap-0.5 p-0.5 rounded-lg bg-[#EFEFED] dark:bg-[#0E1117] w-full sm:w-auto sm:inline-grid"
            >
              {(
                [
                  { id: 'repeat', label: 'Every week' },
                  { id: 'single', label: 'This day' },
                ] as const
              ).map((tab) => {
                const selected = editMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    data-testid={`habit-modal-mode-${tab.id}`}
                    onClick={() => setEditMode(tab.id)}
                    className={`h-8 sm:h-7 px-2.5 text-[11.5px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      selected
                        ? 'bg-white dark:bg-[#232836] text-[#18181B] dark:text-[#F4F4F5] shadow-2xs'
                        : 'text-[#52525B] dark:text-[#9CA3AF] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close habit schedule"
              data-testid="habit-modal-close"
              className="hidden sm:inline-flex h-7 w-7 items-center justify-center rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F5] dark:hover:bg-[#1E222D] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* MOBILE: Zero-horizontal-scroll week-by-week editor */}
        <div
          data-testid="habit-modal-mobile-editor"
          className="sm:hidden flex flex-col flex-1 min-h-0"
        >
          <div className="px-3.5 py-2 border-b border-[#EAEAE8] dark:border-[#232734] bg-[#FAFAFA] dark:bg-[#161922] shrink-0">
            <div
              role="tablist"
              aria-label="Select week"
              style={{
                gridTemplateColumns: `repeat(${weekGroups.length}, minmax(0, 1fr))`,
              }}
              className="grid gap-1"
            >
              {weekGroups.map((group) => {
                const theme = WEEK_THEMES[group.weekNumber - 1];
                const isSelected = activeMobileWeek === group.weekNumber;
                return (
                  <button
                    key={group.weekNumber}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    data-testid={`habit-mobile-week-${group.weekNumber}`}
                    onClick={() => setSelectedWeekNum(group.weekNumber)}
                    className={`h-8 rounded-md border text-[11.5px] font-semibold transition-colors cursor-pointer tabular-nums ${
                      isSelected ? theme.activeTab : theme.inactiveTab
                    }`}
                  >
                    W{group.weekNumber}
                  </button>
                );
              })}
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
              <span className="font-mono tabular-nums">
                {mobileWeekRangeLabel}
              </span>
              <span className="tabular-nums">
                {habits.length} {habits.length === 1 ? 'habit' : 'habits'}
              </span>
            </div>
          </div>

          <div className="overflow-y-auto overflow-x-hidden flex-1 divide-y divide-[#F0F0EE] dark:divide-[#1D212D]">
            {habits.length === 0 ? (
              <p className="px-4 py-10 text-center text-xs text-[#71717A] dark:text-[#9CA3AF]">
                No habits yet. Add one below.
              </p>
            ) : (
              habits.map((habit) => (
                <div key={habit.id} className="px-3.5 py-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span className="text-[13px] font-medium text-[#18181B] dark:text-[#F4F4F5] truncate">
                      {habit.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteHabit(habit.id)}
                      aria-label={`Delete habit ${habit.name}`}
                      className="h-7 w-7 inline-flex items-center justify-center rounded-md text-[#8A8A93] dark:text-[#7C859B] hover:text-[#B91C1C] dark:hover:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#7F1D1D]/30 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div
                    style={{
                      gridTemplateColumns:
                        mobileWeekDays.length >= 7
                          ? 'repeat(7, minmax(0, 1fr))'
                          : `repeat(${mobileWeekDays.length}, minmax(0, 56px))`,
                    }}
                    className="grid gap-1.5"
                  >
                    {mobileWeekDays.map((day) => {
                      const scheduled = isHabitScheduledOnDate(
                        habit,
                        day.date,
                        scheduleOverrides
                      );
                      const hasExplicitOverride =
                        typeof scheduleOverrides[
                          getHabitScheduleOverrideKey(habit.id, day.key)
                        ] === 'boolean';
                      const isCustomCell =
                        hasExplicitOverride &&
                        scheduled !== habit.days.includes(day.weekday);

                      return (
                        <button
                          key={day.key}
                          type="button"
                          onClick={(e) =>
                            handleCellClick(habit, day, scheduled, e.shiftKey)
                          }
                          aria-label={`${habit.name} on ${day.key}${
                            scheduled ? ' (scheduled)' : ' (off)'
                          }`}
                          aria-pressed={scheduled}
                          data-testid={`habit-mobile-edit-${habit.id}-${day.key}`}
                          className={`h-11 rounded-md border flex flex-col items-center justify-center leading-tight transition-all active:scale-95 cursor-pointer ${
                            scheduled
                              ? `${day.theme.boxFill} text-white ${
                                  isCustomCell
                                    ? 'ring-1 ring-offset-1 ring-offset-white dark:ring-offset-[#13161E] ring-[#18181B]/40 dark:ring-white/45'
                                    : ''
                                }`
                              : `${day.theme.softCell}`
                          } ${day.isToday && !scheduled ? 'border-[#18181B]/35 dark:border-white/35' : ''}`}
                        >
                          <span className="text-[9.5px] font-medium opacity-90">
                            {day.dowLabel}
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-[10.5px] font-mono font-semibold tabular-nums">
                            {scheduled ? (
                              <Check className="w-3 h-3" strokeWidth={2.75} />
                            ) : (
                              day.dayNum
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* DESKTOP: Full-Month Overview Matrix (Weeks 1–4 + unequal Week 5) */}
        <div className="hidden sm:block overflow-auto flex-1">
          <table className="w-full border-collapse min-w-[860px]">
            <thead className="sticky top-0 z-20">
              <tr>
                <th
                  rowSpan={2}
                  className="sticky left-0 z-30 w-[190px] min-w-[160px] bg-[#FAFAFA] dark:bg-[#161922] border-b border-r border-[#EAEAE8] dark:border-[#232734] px-3 text-left text-xs font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] align-middle"
                >
                  My Habits
                </th>
                {weekGroups.map((group, idx) => {
                  const theme = WEEK_THEMES[group.weekNumber - 1];
                  return (
                    <th
                      key={group.weekNumber}
                      colSpan={group.dates.length}
                      data-testid={`habit-modal-week-${group.weekNumber}`}
                      className={`${theme.headerBg} text-white text-[11px] font-semibold py-1 text-center tracking-tight whitespace-nowrap ${
                        idx > 0 ? 'border-l border-white/15' : ''
                      }`}
                    >
                      {group.dates.length === 1
                        ? `W${group.weekNumber}`
                        : group.dates.length === 2
                        ? `Wk ${group.weekNumber}`
                        : `Week ${group.weekNumber}`}
                    </th>
                  );
                })}
              </tr>
              <tr>
                {allDays.map((day, idx) => {
                  const isWeekStart =
                    idx > 0 && allDays[idx - 1].weekNumber !== day.weekNumber;
                  return (
                    <th
                      key={day.key}
                      className={`${day.theme.dayBg} border-b border-[#EAEAE8]/20 py-1 px-0 text-center font-normal leading-[1.1] text-white ${
                        isWeekStart ? 'border-l border-white/15' : ''
                      }`}
                    >
                      <div
                        className={`mx-auto w-[24px] rounded py-0.5 flex flex-col items-center ${
                          day.isToday ? 'bg-white/25 font-semibold' : ''
                        }`}
                      >
                        <span className="text-[9px] opacity-90">{day.dowLabel}</span>
                        <span className="text-[10px] font-mono tabular-nums">
                          {day.dayNum}
                        </span>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody>
              {habits.length === 0 ? (
                <tr>
                  <td
                    colSpan={allDays.length + 1}
                    className="px-4 py-10 text-center text-xs text-[#71717A] dark:text-[#9CA3AF]"
                  >
                    No habits yet. Add one below.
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
                      className="sticky left-0 z-10 bg-white dark:bg-[#13161E] group-hover:bg-[#FAFAFA] dark:group-hover:bg-[#171B25] border-r border-[#EAEAE8] dark:border-[#232734] pl-3 pr-1.5 h-[29px] text-left font-normal"
                    >
                      <div className="flex items-center justify-between gap-1 min-w-0">
                        <span
                          title={habit.name}
                          className="text-[12px] text-[#18181B] dark:text-[#E4E4E7] truncate"
                        >
                          {habit.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteHabit(habit.id)}
                          aria-label={`Delete habit ${habit.name}`}
                          title={`Delete ${habit.name}`}
                          className="h-6 w-6 inline-flex items-center justify-center rounded text-[#A1A1AA] hover:text-[#B91C1C] dark:hover:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#7F1D1D]/30 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </th>

                    {allDays.map((day, idx) => {
                      const isWeekStart =
                        idx > 0 && allDays[idx - 1].weekNumber !== day.weekNumber;
                      const scheduled = isHabitScheduledOnDate(
                        habit,
                        day.date,
                        scheduleOverrides
                      );
                      const hasExplicitOverride =
                        typeof scheduleOverrides[
                          getHabitScheduleOverrideKey(habit.id, day.key)
                        ] === 'boolean';
                      const isCustomCell =
                        hasExplicitOverride &&
                        scheduled !== habit.days.includes(day.weekday);

                      return (
                        <td
                          key={day.key}
                          className={`p-0 text-center align-middle h-[29px] ${
                            day.isToday
                              ? 'bg-[#F1F5F8]/70 dark:bg-[#1A212C]/55'
                              : ''
                          } ${
                            isWeekStart
                              ? 'border-l border-[#EAEAE8] dark:border-[#232734]'
                              : ''
                          }`}
                        >
                          <button
                            type="button"
                            onClick={(e) =>
                              handleCellClick(habit, day, scheduled, e.shiftKey)
                            }
                            aria-label={`${habit.name} on ${day.key}${
                              scheduled ? ' (scheduled)' : ' (off)'
                            }`}
                            aria-pressed={scheduled}
                            data-testid={`habit-edit-${habit.id}-${day.key}`}
                            className="w-full h-full inline-flex items-center justify-center cursor-pointer hover:bg-[#F4F4F3]/75 dark:hover:bg-[#1E222D]/70"
                          >
                            <span
                              className={`relative w-[13.5px] h-[13.5px] rounded-[3px] border-[1.5px] transition-all duration-100 ${
                                scheduled
                                  ? `${day.theme.boxFill} ${
                                      isCustomCell
                                        ? 'ring-1 ring-offset-1 ring-offset-white dark:ring-offset-[#13161E] ring-[#18181B]/35 dark:ring-white/40'
                                        : ''
                                    }`
                                  : `border-transparent ${day.theme.boxHover}`
                              }`}
                            />
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>

            <tfoot>
              <tr className="border-t border-[#EAEAE8] dark:border-[#232734] bg-[#FAFAFA] dark:bg-[#161922]">
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-[#FAFAFA] dark:bg-[#161922] border-r border-[#EAEAE8] dark:border-[#232734] px-3 py-1.5 text-left text-[10.5px] font-medium text-[#52525B] dark:text-[#A1A1AA]"
                >
                  Active
                </th>
                {allDays.map((day, idx) => {
                  const isWeekStart =
                    idx > 0 && allDays[idx - 1].weekNumber !== day.weekNumber;
                  return (
                    <td
                      key={day.key}
                      className={`py-1.5 text-center font-mono text-[10px] tabular-nums ${
                        day.isToday
                          ? 'text-[#18181B] dark:text-[#F4F4F5] font-semibold'
                          : 'text-[#71717A] dark:text-[#9CA3AF]'
                      } ${
                        isWeekStart
                          ? 'border-l border-[#EAEAE8] dark:border-[#232734]'
                          : ''
                      }`}
                    >
                      {day.activeCount}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Clean single-row footer: Add habit (syncs automatically across months) */}
        <div className="px-3.5 sm:px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-2.5 border-t border-[#EAEAE8] dark:border-[#232734] bg-[#FAFAFA] dark:bg-[#161922] shrink-0">
          <form
            onSubmit={handleCreate}
            className="flex items-center gap-2 w-full sm:max-w-sm"
          >
            <input
              type="text"
              placeholder="Add habit..."
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              data-testid="habit-new-name-input"
              className="flex-1 min-w-0 h-9 sm:h-8 rounded-md border border-[#E4E4E7] dark:border-[#2A2F3D] bg-white dark:bg-[#0E1117] px-2.5 text-[16px] sm:text-xs text-[#18181B] dark:text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#3F5E78]"
            />
            <button
              type="submit"
              disabled={!newName.trim()}
              data-testid="habit-add-submit"
              className="h-9 sm:h-8 px-3 rounded-md bg-[#18181B] dark:bg-[#3F5E78] text-white text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed shrink-0"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.2} />
              <span>Add</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
