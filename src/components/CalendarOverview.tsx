import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  GraduationCap,
  HelpCircle,
  MapPin,
  Maximize2,
  Minimize2,
  PenLine,
  RefreshCw,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { FinishFlagIcon, WorkTypeIcon } from './WorkTypeIcon';
import type {
  AcademicModule,
  AcademicSubject,
  CalendarEventItem,
  CanvasAssignmentItem,
  ChecklistCategory,
  StudyWorkType,
  TaskHistoryEntry,
  TodoTaskItem,
} from '../types';
import {
  buildEventReschedulePlacementDraft,
  buildSubmissionCalendarEvents,
  classifyTimetableActivity,
  computeDayEventLayout,
  formatCondensedCalendarTitle,
  formatEventTimeRange,
  formatSubjectDisplayLabel,
  getCalendarBlockTextClamp,
  getCalendarEventSymbolKind,
  getRangeForCalendarView,
  getSubjectWorkHex,
  getWeekDates,
  isCalendarEventCompleted,
  isTaskAlreadyOnCalendar,
  isTaskVisibleInActiveList,
  isTimetableCalendarEvent,
  isTodayInCalendarView,
  matchSubjectInModules,
  parseLocalDateKey,
  resolveClickedGridSlotRange,
  resolveDraftClassification,
  splitExamDisplayTitle,
  stripAcademicTitlePrefix,
  stripAutoModuleSummary,
  stripTimetableBookingIdLines,
  stripTimetableCourseId,
  toLocalDateKey,
  type CalendarEventScheduleUpdate,
  type CalendarEventSymbolKind,
  type UpcomingSchedulePlacementDraft,
} from '../utils/schedule';

export type CalendarViewMode = 'week' | 'day';

export interface CalendarNewEventPrefill {
  title?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  category?: ChecklistCategory;
  workType?: 'study' | 'assignment';
  workTypeLocked?: boolean;
  includeCalendar?: boolean;
  includeTask?: boolean;
  description?: string;
  notes?: string;
  dueDate?: string;
  subjectId?: string;
  linkedTaskId?: string;
  location?: string;
  lockedContext?: 'assignment' | 'exam_prep' | 'study_task' | 'daily_task' | 'general';
  isMoreOptions?: boolean;
  hideDragOption?: boolean;
  rescheduleEventId?: string;
  rescheduleTaskId?: string;
}

export interface QuickCalendarBlockDraft {
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  category: ChecklistCategory;
  workType?: 'study' | 'assignment';
  includeCalendar?: boolean;
  includeTask: boolean;
  description?: string;
  notes?: string;
  dueDate?: string;
  subjectId?: string;
  linkedTaskId?: string;
  location?: string;
  lockedContext?: 'assignment' | 'exam_prep' | 'study_task' | 'daily_task' | 'general';
  rescheduleEventId?: string;
  rescheduleTaskId?: string;
}

export interface ExternalDraftPreview {
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  colorId?: string;
  workType?: StudyWorkType;
}

interface CalendarOverviewProps {
  events: CalendarEventItem[];
  calendarTasks?: TodoTaskItem[];
  taskHistory?: TaskHistoryEntry[];
  submissionAssignments?: CanvasAssignmentItem[];
  modules?: AcademicModule[];
  todayKey?: string;
  isLoading: boolean;
  isConnected: boolean;
  externalDraftPreview?: ExternalDraftPreview | null;
  placementDraft?: UpcomingSchedulePlacementDraft | null;
  onCancelPlacement?: () => void;
  onStartPlacement?: (draft: UpcomingSchedulePlacementDraft) => void;
  onRefresh: (range?: { timeMin: string; timeMax: string }) => void;
  onRangeChange: (range: { timeMin: string; timeMax: string }) => void;
  onOpenNewEvent: (prefill?: CalendarNewEventPrefill) => void;
  onQuickSaveEvent?: (draft: QuickCalendarBlockDraft) => Promise<void> | void;
  onRescheduleEvent?: (
    event: CalendarEventItem,
    schedule: CalendarEventScheduleUpdate
  ) => void;
  onRequestDeleteEvent: (event: CalendarEventItem) => void;
}

const START_HOUR = 6;
const END_HOUR = 24;
const GRID_START_MIN = START_HOUR * 60;
const GRID_END_MIN = END_HOUR * 60;
const SNAP_MINUTES = 15;
const COMPACT_HOUR_HEIGHT_PX = 40;
const DAY_COMPACT_HOUR_HEIGHT_PX = 54;
const EXPANDED_HOUR_HEIGHT_PX = 58;
const DAY_EXPANDED_HOUR_HEIGHT_PX = 66;
const HOURS = Array.from({ length: END_HOUR - START_HOUR }, (_, i) => START_HOUR + i);

interface DragSelectionState {
  dateKey: string;
  anchorMin: number;
  currentMin: number;
  moved: boolean;
}

function clampGridMinutes(min: number): number {
  return Math.max(GRID_START_MIN, Math.min(GRID_END_MIN, min));
}

function minutesFromClientY(
  clientY: number,
  rect: DOMRect,
  mode: 'floor' | 'round'
): number {
  const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(rect.height, 1)));
  const raw = GRID_START_MIN + ratio * (GRID_END_MIN - GRID_START_MIN);
  const snapped =
    mode === 'floor'
      ? Math.floor(raw / SNAP_MINUTES) * SNAP_MINUTES
      : Math.round(raw / SNAP_MINUTES) * SNAP_MINUTES;
  if (mode === 'floor') {
    return Math.max(GRID_START_MIN, Math.min(GRID_END_MIN - SNAP_MINUTES, snapped));
  }
  return clampGridMinutes(snapped);
}

function getNormalizedDragRange(sel: DragSelectionState): {
  startMin: number;
  endMin: number;
} {
  if (sel.currentMin >= sel.anchorMin) {
    const startMin = Math.min(sel.anchorMin, GRID_END_MIN - SNAP_MINUTES);
    const endMin = clampGridMinutes(Math.max(startMin + SNAP_MINUTES, sel.currentMin));
    return { startMin, endMin };
  }
  const startMin = clampGridMinutes(sel.currentMin);
  const endMin = clampGridMinutes(Math.max(startMin + SNAP_MINUTES, sel.anchorMin));
  return { startMin, endMin };
}

function minutesToHHMM(totalMin: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.round(totalMin)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatMinutes12h(totalMin: number): string {
  const normalized = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const m = normalized % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

function formatDragRangeLabel(startMin: number, endMin: number): string {
  const startH24 = Math.floor((startMin % 1440) / 60);
  const endH24 = Math.floor((endMin % 1440) / 60);
  const samePeriod = startH24 >= 12 === (endH24 >= 12) && endMin < 1440;
  const startStr = formatMinutes12h(startMin);
  const endStr = endMin >= 1440 ? '12 AM' : formatMinutes12h(endMin);
  return samePeriod
    ? `${startStr.replace(/\s?(AM|PM)$/, '')} – ${endStr}`
    : `${startStr} – ${endStr}`;
}

function formatDragDuration(durationMin: number): string {
  const hrs = Math.floor(durationMin / 60);
  const mins = durationMin % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins}m`;
}

function hhmmToMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

interface PinnedDraftState {
  dateKey: string;
  startMin: number;
  endMin: number;
  title: string;
  category: ChecklistCategory;
  workType?: 'study' | 'assignment';
  workTypeLocked: boolean;
  includeTask: boolean;
  description?: string;
  notes?: string;
  dueDate?: string;
  subjectId?: string;
  linkedTaskId?: string;
  location?: string;
  lockedContext?: 'assignment' | 'exam_prep' | 'study_task' | 'daily_task' | 'general';
  rescheduleEventId?: string;
  rescheduleTaskId?: string;
}

function isExistingTaskLockedContext(
  ctx?: 'assignment' | 'exam_prep' | 'study_task' | 'daily_task' | 'general'
): boolean {
  return ctx === 'study_task' || ctx === 'daily_task';
}

function createPinnedDraftFromSlot(
  dateKey: string,
  startMin: number,
  endMin: number,
  placement?: UpcomingSchedulePlacementDraft | null
): PinnedDraftState {
  if (placement) {
    return {
      dateKey,
      startMin,
      endMin,
      title: placement.title,
      category: placement.category,
      workType: placement.workType,
      workTypeLocked: Boolean(placement.workType),
      includeTask: isExistingTaskLockedContext(placement.lockedContext)
        ? false
        : placement.includeTask !== false,
      description: placement.description,
      notes: placement.notes,
      dueDate: placement.dueDate,
      subjectId: placement.subjectId,
      linkedTaskId: placement.linkedTaskId,
      location: placement.location,
      lockedContext: placement.lockedContext,
      rescheduleEventId: placement.rescheduleEventId,
      rescheduleTaskId: placement.rescheduleTaskId,
    };
  }
  return {
    dateKey,
    startMin,
    endMin,
    title: '',
    category: 'study_uni',
    workType: 'study',
    workTypeLocked: false,
    includeTask: true,
  };
}

function isEditableCalendarEvent(ev: CalendarEventItem): boolean {
  return !ev.id.startsWith('submission-ev-') && !ev.isReadOnlyCalendar;
}

type DragInteractionMode =
  | 'create'
  | 'move'
  | 'resize-top'
  | 'resize-bottom'
  | 'event-move'
  | 'event-resize-bottom';

const CALM_EVENT_PALETTE: Record<
  string,
  { bg: string; border: string; text: string; swatch: string }
> = {
  '1': {
    bg: 'bg-[#EEF0FD] dark:bg-[#1E1F38]',
    border: 'border-[#C1C5F8] dark:border-[#3A3D72]',
    text: 'text-[#2D2682] dark:text-[#D9DCFC]',
    swatch: '#4F46E5',
  },
  '2': {
    bg: 'bg-[#EAF7EF] dark:bg-[#152B1D]',
    border: 'border-[#A3DFB8] dark:border-[#275A39]',
    text: 'text-[#14532D] dark:text-[#C5EED3]',
    swatch: '#16A34A',
  },
  '3': {
    bg: 'bg-[#F4EEFE] dark:bg-[#261B3A]',
    border: 'border-[#CFB9FC] dark:border-[#4B3278]',
    text: 'text-[#4C1D95] dark:text-[#E5D7FE]',
    swatch: '#7C3AED',
  },
  '4': {
    bg: 'bg-[#FDF0F6] dark:bg-[#331826]',
    border: 'border-[#F4BDD7] dark:border-[#682A4A]',
    text: 'text-[#831843] dark:text-[#FAD1E5]',
    swatch: '#DB2777',
  },
  '5': {
    bg: 'bg-[#FEF8E7] dark:bg-[#2D2513]',
    border: 'border-[#EDD385] dark:border-[#5C4B1F]',
    text: 'text-[#713F12] dark:text-[#F6E4AE]',
    swatch: '#CA8A04',
  },
  '6': {
    bg: 'bg-[#FFF2EA] dark:bg-[#331E14]',
    border: 'border-[#F6C2A0] dark:border-[#693921]',
    text: 'text-[#7C2D12] dark:text-[#FAD8C3]',
    swatch: '#EA580C',
  },
  '7': {
    bg: 'bg-[#E9F7FA] dark:bg-[#152B33]',
    border: 'border-[#9EDCEB] dark:border-[#265463]',
    text: 'text-[#155E75] dark:text-[#C3ECF5]',
    swatch: '#0891B2',
  },
  '8': {
    bg: 'bg-[#F1F2F4] dark:bg-[#20232A]',
    border: 'border-[#D4D6DC] dark:border-[#363B46]',
    text: 'text-[#2D3038] dark:text-[#E2E5EC]',
    swatch: '#64748B',
  },
  '9': {
    bg: 'bg-[#EEF4FF] dark:bg-[#18243C]',
    border: 'border-[#B1CBFB] dark:border-[#2D4778]',
    text: 'text-[#1E3A8A] dark:text-[#CFE0FC]',
    swatch: '#2563EB',
  },
  '10': {
    bg: 'bg-[#F2FAE8] dark:bg-[#1E2B14]',
    border: 'border-[#C2E38C] dark:border-[#3D5722]',
    text: 'text-[#365314] dark:text-[#D5EEAF]',
    swatch: '#65A30D',
  },
  '11': {
    bg: 'bg-[#FCEEEE] dark:bg-[#341C1E]',
    border: 'border-[#E7B5B5] dark:border-[#683034]',
    text: 'text-[#771E1E] dark:text-[#F8CCCC]',
    swatch: '#B42323',
  },
  default: {
    bg: 'bg-[#EEF4FF] dark:bg-[#18243C]',
    border: 'border-[#B1CBFB] dark:border-[#2D4778]',
    text: 'text-[#1E3A8A] dark:text-[#CFE0FC]',
    swatch: '#2563EB',
  },
};

/**
 * Lighter shade of the exact same subject hue used for both Study and Work
 * sessions so they visually separate from scheduled Classes while matching
 * each other (their icon differentiates Study vs Work).
 */
const STUDY_WORK_LIGHT_PALETTE: Record<
  string,
  { bg: string; border: string; text: string; swatch: string }
> = {
  '1': {
    bg: 'bg-[#F7F8FE] dark:bg-[#2F315A]',
    border: 'border-[#D9DCFC] dark:border-[#686CB8]',
    text: 'text-[#3B3496] dark:text-[#ECEEFE]',
    swatch: '#818CF8',
  },
  '2': {
    bg: 'bg-[#F5FBF7] dark:bg-[#224730]',
    border: 'border-[#C7EBD4] dark:border-[#498C62]',
    text: 'text-[#1B6638] dark:text-[#E1F7E8]',
    swatch: '#4ADE80',
  },
  '3': {
    bg: 'bg-[#FAF7FF] dark:bg-[#3E2C5E]',
    border: 'border-[#E3D5FE] dark:border-[#805EC0]',
    text: 'text-[#5B28AB] dark:text-[#F2EBFF]',
    swatch: '#A78BFA',
  },
  '4': {
    bg: 'bg-[#FEF7FA] dark:bg-[#4F263C]',
    border: 'border-[#F9D7E7] dark:border-[#A44D7B]',
    text: 'text-[#9D2456] dark:text-[#FDE8F2]',
    swatch: '#F472B6',
  },
  '5': {
    bg: 'bg-[#FFFCF3] dark:bg-[#493C1E]',
    border: 'border-[#F5E4AE] dark:border-[#9B7F36]',
    text: 'text-[#854D0E] dark:text-[#FBF2D4]',
    swatch: '#EAB308',
  },
  '6': {
    bg: 'bg-[#FFF8F4] dark:bg-[#523020]',
    border: 'border-[#FADBC7] dark:border-[#A75F3B]',
    text: 'text-[#9A3412] dark:text-[#FDEBE0]',
    swatch: '#FB923C',
  },
  '7': {
    bg: 'bg-[#F4FCFD] dark:bg-[#224754]',
    border: 'border-[#C5EAF3] dark:border-[#458B9F]',
    text: 'text-[#16708B] dark:text-[#E0F6FA]',
    swatch: '#22D3EE',
  },
  '8': {
    bg: 'bg-[#F8F9FA] dark:bg-[#323742]',
    border: 'border-[#E3E5EA] dark:border-[#60687B]',
    text: 'text-[#3F4450] dark:text-[#F0F2F5]',
    swatch: '#94A3B8',
  },
  '9': {
    bg: 'bg-[#F6F9FF] dark:bg-[#273B61]',
    border: 'border-[#D1E1FD] dark:border-[#527AC4]',
    text: 'text-[#2549A8] dark:text-[#E7F0FE]',
    swatch: '#60A5FA',
  },
  '10': {
    bg: 'bg-[#F9FDF4] dark:bg-[#314720]',
    border: 'border-[#D9EEB6] dark:border-[#69913F]',
    text: 'text-[#43651B] dark:text-[#EAF7D6]',
    swatch: '#84CC16',
  },
  '11': {
    bg: 'bg-[#FEF6F6] dark:bg-[#4F2B2E]',
    border: 'border-[#F2D3D3] dark:border-[#9E4F55]',
    text: 'text-[#8F2828] dark:text-[#FCE3E3]',
    swatch: '#E05252',
  },
  default: {
    bg: 'bg-[#F6F9FF] dark:bg-[#273B61]',
    border: 'border-[#D1E1FD] dark:border-[#527AC4]',
    text: 'text-[#2549A8] dark:text-[#E7F0FE]',
    swatch: '#60A5FA',
  },
};

function isStudyOrWorkSymbol(kind: EventSymbolKind): boolean {
  return kind === 'study' || kind === 'work';
}

function getEventPalette(
  colorId: string | undefined,
  useLightShade: boolean
): { bg: string; border: string; text: string; swatch: string } {
  const map = useLightShade ? STUDY_WORK_LIGHT_PALETTE : CALM_EVENT_PALETTE;
  const key = colorId ?? 'default';
  return map[key] ?? map.default;
}

function formatHourLabel(hour24: number): string {
  if (hour24 === 24) return '11:59 PM';
  if (hour24 === 0) return '12 AM';
  if (hour24 < 12) return `${hour24} AM`;
  if (hour24 === 12) return '12 PM';
  return `${hour24 - 12} PM`;
}

function formatDateRangeTitle(
  anchorDate: Date,
  mode: CalendarViewMode,
  compact = false
): string {
  if (mode === 'day') {
    return anchorDate.toLocaleDateString([], {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      ...(compact ? {} : { year: 'numeric' }),
    });
  }
  const week = getWeekDates(anchorDate);
  const first = week[0];
  const last = week[6];
  const sameMonth = first.getMonth() === last.getMonth();
  if (sameMonth) {
    return `${first.toLocaleDateString([], { month: 'short' })} ${first.getDate()} – ${last.getDate()}${compact ? '' : `, ${last.getFullYear()}`}`;
  }
  return `${first.toLocaleDateString([], { month: 'short', day: 'numeric' })} – ${last.toLocaleDateString([], { month: 'short', day: 'numeric', ...(compact ? {} : { year: 'numeric' }) })}`;
}

function formatCompactEventTime(ev: CalendarEventItem, ultraCompact = false): string {
  if (ev.isReminder) return 'Day reminder';
  if (ev.isAllDay) return 'All day';
  const startDt = new Date(ev.start);
  const endDt = new Date(ev.end);
  const shortTime = (d: Date, includePeriod: boolean) => {
    const h24 = d.getHours();
    const m = d.getMinutes();
    const period = ultraCompact
      ? h24 >= 12
        ? 'p'
        : 'a'
      : h24 >= 12
      ? ' PM'
      : ' AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    const minStr = m === 0 ? '' : `:${String(m).padStart(2, '0')}`;
    return includePeriod ? `${h12}${minStr}${period}` : `${h12}${minStr}`;
  };

  if (ev.workType === 'submission' && !Number.isNaN(endDt.getTime())) {
    return `Due ${shortTime(endDt, true)}`;
  }
  if (Number.isNaN(startDt.getTime())) return ev.start;
  if (Number.isNaN(endDt.getTime())) return shortTime(startDt, true);

  const samePeriod = (startDt.getHours() >= 12) === (endDt.getHours() >= 12);
  return `${shortTime(startDt, !samePeriod)}–${shortTime(endDt, true)}`;
}

function getHoverCardStyle(rect: DOMRect): {
  top?: string;
  bottom?: string;
  left: string;
} {
  const cardW = 296;
  const margin = 14;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;

  let left = rect.right + 10;
  if (left + cardW > vw - margin) {
    left = rect.left - cardW - 10;
  }
  left = Math.max(margin, Math.min(vw - cardW - margin, left));

  if (rect.top > vh * 0.55) {
    const bottom = Math.max(margin, vh - rect.bottom);
    return { bottom: `${bottom}px`, left: `${left}px` };
  }
  const top = Math.max(margin, rect.top);
  return { top: `${top}px`, left: `${left}px` };
}

type EventSymbolKind = CalendarEventSymbolKind;

function renderEventSymbol(
  kind: EventSymbolKind,
  swatchColor: string,
  size: 'sm' | 'md'
) {
  if (kind === 'study') {
    return (
      <WorkTypeIcon
        workType="study"
        color={swatchColor}
        className={`shrink-0 ${size === 'md' ? 'w-3.5 h-3.5 mt-[2px]' : 'w-2.5 h-2.5 mt-[2px]'}`}
      />
    );
  }
  if (kind === 'work') {
    return (
      <WorkTypeIcon
        workType="assignment"
        color={swatchColor}
        className={`shrink-0 ${size === 'md' ? 'w-3.5 h-3.5 mt-[2px]' : 'w-2.5 h-2.5 mt-[2px]'}`}
      />
    );
  }
  if (kind === 'submission') {
    return (
      <WorkTypeIcon
        workType="submission"
        color={swatchColor}
        className={`shrink-0 ${size === 'md' ? 'w-3.5 h-3.5 mt-[2px]' : 'w-2.5 h-2.5 mt-[2px]'}`}
      />
    );
  }
  if (kind === 'exam') {
    return (
      <WorkTypeIcon
        workType="test"
        color={swatchColor}
        className={`shrink-0 ${size === 'md' ? 'w-3.5 h-3.5 mt-[2px]' : 'w-3 h-3 mt-[1.5px]'}`}
      />
    );
  }
  if (kind === 'exam_review') {
    return (
      <Eye
        style={{ color: swatchColor }}
        strokeWidth={2.2}
        aria-hidden="true"
        className={`shrink-0 ${size === 'md' ? 'w-3.5 h-3.5 mt-[2px]' : 'w-2.5 h-2.5 mt-[2px]'}`}
      />
    );
  }
  if (kind === 'qa_other') {
    return (
      <HelpCircle
        style={{ color: swatchColor }}
        strokeWidth={2.2}
        aria-hidden="true"
        className={`shrink-0 ${size === 'md' ? 'w-3.5 h-3.5 mt-[2px]' : 'w-2.5 h-2.5 mt-[2px]'}`}
      />
    );
  }
  if (kind === 'lectorial') {
    return (
      <span
        aria-hidden="true"
        style={{ backgroundColor: swatchColor }}
        className={`rotate-45 rounded-[1px] shrink-0 ${
          size === 'md' ? 'w-2 h-2 mt-[5px]' : 'w-1.5 h-1.5 mt-[4.5px]'
        }`}
      />
    );
  }
  if (kind === 'tutorial') {
    return (
      <svg
        viewBox="0 0 12 12"
        aria-hidden="true"
        style={{ color: swatchColor }}
        className={`shrink-0 ${
          size === 'md' ? 'w-3 h-3 mt-[3px]' : 'w-2.5 h-2.5 mt-[2.5px]'
        }`}
      >
        <path
          d="M6 1.75L10.75 10H1.25L6 1.75Z"
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === 'class' || kind === 'lecture') {
    return (
      <span
        aria-hidden="true"
        style={{ backgroundColor: swatchColor }}
        className={`rounded-[2px] shrink-0 ${
          size === 'md' ? 'w-2.5 h-2.5 mt-[4px]' : 'w-1.5 h-1.5 mt-[4px]'
        }`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`rounded-full border-[1.5px] border-[#64748B] dark:border-[#94A3B8] shrink-0 ${
        size === 'md' ? 'w-2.5 h-2.5 mt-[4px]' : 'w-1.5 h-1.5 mt-[4px]'
      }`}
    />
  );
}

function resolveEventDisplay(
  ev: CalendarEventItem,
  modules: AcademicModule[],
  calendarTasks: TodoTaskItem[] = []
): {
  symbolKind: EventSymbolKind;
  displayTitle: string;
  metaLabel: string | null;
  cleanDescription?: string;
  matchedSubject?: AcademicSubject | null;
} {
  const isTimetable = isTimetableCalendarEvent(ev);
  const rawCleanDescription = stripAutoModuleSummary(ev.description);
  const cleanDescription = isTimetable
    ? stripTimetableBookingIdLines(rawCleanDescription)
    : rawCleanDescription;
  const symbolKind = getCalendarEventSymbolKind(ev);
  const timetableActivity = isTimetable ? classifyTimetableActivity(ev) : null;
  const baseTitle = isTimetable ? stripTimetableCourseId(ev.title) : ev.title;

  if (
    symbolKind === 'class' ||
    symbolKind === 'lecture' ||
    symbolKind === 'tutorial' ||
    symbolKind === 'lectorial' ||
    symbolKind === 'qa_other' ||
    symbolKind === 'exam_review'
  ) {
    const matched = matchSubjectInModules(`${ev.title} ${ev.description ?? ''}`, modules);
    const titleSplit = splitExamDisplayTitle(baseTitle, matched?.subject ?? null);
    const displayTitle = titleSplit.primaryTitle;
    const subjectLabel = (
      ev.subjectLabel ||
      matched?.subject.name ||
      matched?.subject.code ||
      ''
    ).trim();
    const activityLabel = timetableActivity?.label || 'Class';
    const dedupedSubjectLabel =
      subjectLabel && subjectLabel.toLowerCase() === displayTitle.toLowerCase()
        ? ''
        : subjectLabel;
    const groupPart =
      titleSplit.groupTitle &&
      titleSplit.groupTitle.toLowerCase() !== dedupedSubjectLabel.toLowerCase() &&
      titleSplit.groupTitle.toLowerCase() !== displayTitle.toLowerCase()
        ? titleSplit.groupTitle
        : '';
    return {
      symbolKind,
      displayTitle,
      metaLabel:
        [dedupedSubjectLabel, groupPart, activityLabel].filter(Boolean).join(' · ') ||
        activityLabel,
      cleanDescription,
      matchedSubject: matched?.subject ?? null,
    };
  }

  if (symbolKind === 'general') {
    return {
      symbolKind,
      displayTitle: baseTitle,
      metaLabel: 'General',
      cleanDescription,
      matchedSubject: null,
    };
  }

  const linkedTask = calendarTasks.find(
    (t) => t.id === ev.linkedTaskId || t.calendarEventId === ev.id
  );
  const matched = matchSubjectInModules(
    `${ev.title} ${ev.description ?? ''} ${linkedTask?.title ?? ''}`,
    modules,
    ev.subjectId ?? linkedTask?.subjectId
  );
  const subjectLabel = (
    ev.subjectLabel ||
    matched?.subject.name ||
    matched?.subject.code ||
    ''
  ).trim();

  const examSplit =
    symbolKind === 'exam'
      ? splitExamDisplayTitle(baseTitle, matched?.subject ?? null)
      : null;

  const displayTitle = examSplit
    ? examSplit.primaryTitle
    : stripAcademicTitlePrefix(
        baseTitle,
        matched?.subject ??
          (subjectLabel ? { name: subjectLabel, code: subjectLabel } : null),
        { stripSubject: true }
      );

  const kindLabel =
    symbolKind === 'submission'
      ? 'Assignment due'
      : symbolKind === 'work'
      ? 'Work session'
      : symbolKind === 'exam'
      ? timetableActivity?.rawActivity || 'Exam'
      : timetableActivity?.rawActivity || 'Study session';

  const dedupedSubjectLabel =
    subjectLabel && subjectLabel.toLowerCase() === displayTitle.toLowerCase()
      ? ''
      : subjectLabel;
  const groupPart =
    examSplit?.groupTitle &&
    examSplit.groupTitle.toLowerCase() !== dedupedSubjectLabel.toLowerCase() &&
    examSplit.groupTitle.toLowerCase() !== displayTitle.toLowerCase()
      ? examSplit.groupTitle
      : '';
  const metaLabel =
    [dedupedSubjectLabel, groupPart, kindLabel].filter(Boolean).join(' · ') ||
    kindLabel;

  return {
    symbolKind,
    displayTitle,
    metaLabel,
    cleanDescription,
    matchedSubject: matched?.subject ?? null,
  };
}

export function CalendarOverview({
  events,
  calendarTasks = [],
  taskHistory = [],
  submissionAssignments = [],
  modules = [],
  todayKey: todayKeyProp,
  isLoading,
  isConnected,
  externalDraftPreview = null,
  placementDraft = null,
  onCancelPlacement,
  onStartPlacement,
  onRefresh,
  onRangeChange,
  onOpenNewEvent,
  onQuickSaveEvent,
  onRescheduleEvent,
  onRequestDeleteEvent,
}: CalendarOverviewProps) {
  const [viewMode, setViewMode] = useState<CalendarViewMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? 'day' : 'week'
  );
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [selectedEvent, setSelectedEvent] = useState<CalendarEventItem | null>(null);
  const [eventRescheduleDraft, setEventRescheduleDraft] = useState<{
    date: string;
    startTime: string;
    endTime: string;
    isReminder: boolean;
    error: string | null;
  } | null>(null);
  const [eventDragPreview, setEventDragPreview] = useState<{
    event: CalendarEventItem;
    dateKey: string;
    startMin: number;
    endMin: number;
  } | null>(null);
  const [hoveredPreview, setHoveredPreview] = useState<{
    event: CalendarEventItem;
    rect: DOMRect;
  } | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [dragSelection, setDragSelection] = useState<DragSelectionState | null>(null);
  const [activeInteraction, setActiveInteraction] = useState<DragInteractionMode | null>(null);
  const [pinnedDraft, setPinnedDraft] = useState<PinnedDraftState | null>(null);
  const [popoverRect, setPopoverRect] = useState<DOMRect | null>(null);
  const pinnedBlockRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const saveButtonRef = useRef<HTMLButtonElement | null>(null);
  const dayColRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const dragContextRef = useRef<{
    mode: DragInteractionMode;
    dateKey: string;
    anchorMin: number;
    currentMin: number;
    origStartMin: number;
    origEndMin: number;
    grabOffsetMin: number;
    startClientX: number;
    startClientY: number;
    moved: boolean;
    colEl: HTMLElement;
    placement: UpcomingSchedulePlacementDraft | null;
    targetEvent?: CalendarEventItem | null;
  } | null>(null);
  const suppressSlotClickRef = useRef(false);
  const suppressEventClickRef = useRef(false);

  // Reset inline reschedule form whenever the selected event changes or closes
  useEffect(() => {
    setEventRescheduleDraft(null);
  }, [selectedEvent?.id]);

  const clearHoverPreview = useCallback(() => {
    setHoveredPreview(null);
  }, []);

  const cancelDragSelection = useCallback(() => {
    dragContextRef.current = null;
    setDragSelection(null);
    setEventDragPreview(null);
    setActiveInteraction(null);
  }, []);

  const updatePopoverPosition = useCallback(() => {
    if (pinnedBlockRef.current) {
      setPopoverRect(pinnedBlockRef.current.getBoundingClientRect());
    }
  }, []);

  // Keep popover anchored to the pinned block while scrolling, resizing, or editing time
  useEffect(() => {
    if (!pinnedDraft) {
      setPopoverRect(null);
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      updatePopoverPosition();
    });
    const onScrollOrResize = () => updatePopoverPosition();
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [pinnedDraft?.dateKey, pinnedDraft?.startMin, pinnedDraft?.endMin, pinnedDraft?.category, viewMode, isExpanded, updatePopoverPosition]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-focus Save button when pre-filled from Upcoming, or title input when blank
  useEffect(() => {
    if (!pinnedDraft || activeInteraction) return;
    const id = window.setTimeout(() => {
      if (pinnedDraft.title.trim()) {
        saveButtonRef.current?.focus({ preventScroll: true });
      } else {
        titleInputRef.current?.focus({ preventScroll: true });
      }
    }, 30);
    return () => window.clearTimeout(id);
  }, [Boolean(pinnedDraft), Boolean(activeInteraction)]); // eslint-disable-line react-hooks/exhaustive-deps

  // Clear pinned draft if external More options modal or placement mode opens
  useEffect(() => {
    if (externalDraftPreview || placementDraft) {
      setPinnedDraft(null);
      setSelectedEvent(null);
    }
  }, [Boolean(externalDraftPreview), Boolean(placementDraft)]); // eslint-disable-line react-hooks/exhaustive-deps

  // Escape closes popover or cancels active Upcoming placement mode
  useEffect(() => {
    if (!pinnedDraft && !placementDraft) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !activeInteraction) {
        e.stopPropagation();
        if (pinnedDraft) {
          setPinnedDraft(null);
        } else if (placementDraft) {
          onCancelPlacement?.();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [Boolean(pinnedDraft), Boolean(placementDraft), activeInteraction, onCancelPlacement]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!activeInteraction) return;

    const handlePointerMove = (e: PointerEvent) => {
      const ctx = dragContextRef.current;
      if (!ctx) return;
      const moved =
        ctx.moved ||
        Math.abs(e.clientY - ctx.startClientY) >= 4 ||
        Math.abs(e.clientX - ctx.startClientX) >= 6;
      const rect = ctx.colEl.getBoundingClientRect();

      if (ctx.mode === 'create') {
        const nextMin = minutesFromClientY(e.clientY, rect, 'round');
        if (moved === ctx.moved && nextMin === ctx.currentMin) return;
        ctx.moved = moved;
        ctx.currentMin = nextMin;
        setDragSelection({
          dateKey: ctx.dateKey,
          anchorMin: ctx.anchorMin,
          currentMin: nextMin,
          moved,
        });
        return;
      }

      if (!moved) return;
      ctx.moved = true;
      const pointerMin = minutesFromClientY(e.clientY, rect, 'round');

      if (ctx.mode === 'resize-bottom') {
        const nextEnd = clampGridMinutes(Math.max(ctx.origStartMin + SNAP_MINUTES, pointerMin));
        setPinnedDraft((prev) =>
          prev ? { ...prev, endMin: nextEnd } : prev
        );
      } else if (ctx.mode === 'resize-top') {
        const nextStart = clampGridMinutes(Math.min(ctx.origEndMin - SNAP_MINUTES, pointerMin));
        setPinnedDraft((prev) =>
          prev ? { ...prev, startMin: nextStart } : prev
        );
      } else if (ctx.mode === 'move') {
        let activeDateKey = ctx.dateKey;
        let activeRect = rect;
        for (const [colKey, colEl] of dayColRefs.current.entries()) {
          const r = colEl.getBoundingClientRect();
          if (e.clientX >= r.left && e.clientX <= r.right) {
            activeDateKey = colKey;
            activeRect = r;
            ctx.dateKey = colKey;
            ctx.colEl = colEl;
            break;
          }
        }
        const movePointerMin = minutesFromClientY(e.clientY, activeRect, 'round');
        const duration = ctx.origEndMin - ctx.origStartMin;
        const desiredStart =
          Math.round((movePointerMin - ctx.grabOffsetMin) / SNAP_MINUTES) * SNAP_MINUTES;
        const nextStart = Math.max(
          GRID_START_MIN,
          Math.min(GRID_END_MIN - duration, desiredStart)
        );
        setPinnedDraft((prev) =>
          prev
            ? {
                ...prev,
                dateKey: activeDateKey,
                startMin: nextStart,
                endMin: nextStart + duration,
              }
            : prev
        );
      } else if (ctx.mode === 'event-resize-bottom' && ctx.targetEvent) {
        const nextEnd = clampGridMinutes(Math.max(ctx.origStartMin + SNAP_MINUTES, pointerMin));
        ctx.currentMin = nextEnd;
        setEventDragPreview({
          event: ctx.targetEvent,
          dateKey: ctx.dateKey,
          startMin: ctx.origStartMin,
          endMin: nextEnd,
        });
      } else if (ctx.mode === 'event-move' && ctx.targetEvent) {
        let activeDateKey = ctx.dateKey;
        let activeRect = rect;
        for (const [colKey, colEl] of dayColRefs.current.entries()) {
          const r = colEl.getBoundingClientRect();
          if (e.clientX >= r.left && e.clientX <= r.right) {
            activeDateKey = colKey;
            activeRect = r;
            ctx.dateKey = colKey;
            ctx.colEl = colEl;
            break;
          }
        }
        const movePointerMin = minutesFromClientY(e.clientY, activeRect, 'round');
        const duration = Math.max(SNAP_MINUTES, ctx.origEndMin - ctx.origStartMin);
        const desiredStart =
          Math.round((movePointerMin - ctx.grabOffsetMin) / SNAP_MINUTES) * SNAP_MINUTES;
        const nextStart = Math.max(
          GRID_START_MIN,
          Math.min(GRID_END_MIN - duration, desiredStart)
        );
        ctx.anchorMin = nextStart;
        ctx.currentMin = nextStart + duration;
        setEventDragPreview({
          event: ctx.targetEvent,
          dateKey: activeDateKey,
          startMin: nextStart,
          endMin: nextStart + duration,
        });
      }
    };

    const handlePointerUp = () => {
      const ctx = dragContextRef.current;
      dragContextRef.current = null;
      setDragSelection(null);
      setEventDragPreview(null);
      setActiveInteraction(null);
      if (!ctx) return;

      suppressSlotClickRef.current = true;
      window.setTimeout(() => {
        suppressSlotClickRef.current = false;
      }, 250);

      if (ctx.mode === 'create') {
        const placementDuration =
          ctx.placement?.defaultDurationMin && ctx.placement.defaultDurationMin >= SNAP_MINUTES
            ? ctx.placement.defaultDurationMin
            : 60;
        if (ctx.moved) {
          const { startMin, endMin } = getNormalizedDragRange({
            dateKey: ctx.dateKey,
            anchorMin: ctx.anchorMin,
            currentMin: ctx.currentMin,
            moved: true,
          });
          setPinnedDraft(
            createPinnedDraftFromSlot(ctx.dateKey, startMin, endMin, ctx.placement)
          );
        } else {
          const liveNow = new Date();
          const liveTodayKey = todayKeyProp ?? toLocalDateKey(liveNow);
          const liveNowMin = liveNow.getHours() * 60 + liveNow.getMinutes();
          const { startMin, endMin } = resolveClickedGridSlotRange({
            dateKey: ctx.dateKey,
            todayKey: liveTodayKey,
            clickedMin: ctx.anchorMin,
            nowMinutes: liveNowMin,
            snapIntervalMin: 30,
            gridStartMin: GRID_START_MIN,
            gridEndMin: GRID_END_MIN,
            defaultDurationMin: placementDuration,
            minDurationMin: SNAP_MINUTES,
          });
          setPinnedDraft(
            createPinnedDraftFromSlot(ctx.dateKey, startMin, endMin, ctx.placement)
          );
        }
        if (ctx.placement) {
          onCancelPlacement?.();
        }
      } else if (
        (ctx.mode === 'event-move' || ctx.mode === 'event-resize-bottom') &&
        ctx.targetEvent &&
        ctx.moved
      ) {
        suppressEventClickRef.current = true;
        window.setTimeout(() => {
          suppressEventClickRef.current = false;
        }, 250);
        const origDateKey = toLocalDateKey(ctx.targetEvent.start);
        const finalStartMin =
          ctx.mode === 'event-move' ? ctx.anchorMin : ctx.origStartMin;
        const finalEndMin = ctx.currentMin;
        const changed =
          ctx.dateKey !== origDateKey ||
          finalStartMin !== ctx.origStartMin ||
          finalEndMin !== ctx.origEndMin;
        if (changed && onRescheduleEvent) {
          onRescheduleEvent(ctx.targetEvent, {
            date: ctx.dateKey,
            startTime: minutesToHHMM(finalStartMin),
            endTime: minutesToHHMM(Math.min(GRID_END_MIN - 1, finalEndMin)),
            isAllDay: false,
            isReminder: false,
          });
        }
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        cancelDragSelection();
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', cancelDragSelection);
    window.addEventListener('blur', cancelDragSelection);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', cancelDragSelection);
      window.removeEventListener('blur', cancelDragSelection);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [activeInteraction, cancelDragSelection, onCancelPlacement, onRescheduleEvent, todayKeyProp]);

  const showHoverPreview = (
    event: CalendarEventItem,
    el: HTMLElement | null
  ) => {
    if (!el || selectedEvent?.id === event.id || activeInteraction) return;
    if (
      typeof window !== 'undefined' &&
      !window.matchMedia('(hover: hover)').matches
    ) {
      return;
    }
    const rect = el.getBoundingClientRect();
    setHoveredPreview({ event, rect });
  };

  useEffect(() => {
    const clear = () => clearHoverPreview();
    window.addEventListener('resize', clear);
    window.addEventListener('blur', clear);
    window.addEventListener('scroll', clear, true);
    return () => {
      window.removeEventListener('resize', clear);
      window.removeEventListener('blur', clear);
      window.removeEventListener('scroll', clear, true);
    };
  }, [clearHoverPreview]);

  useEffect(() => {
    if (!isExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pinnedDraft) {
          setPinnedDraft(null);
        } else if (selectedEvent) {
          setSelectedEvent(null);
        } else {
          setIsExpanded(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isExpanded, selectedEvent, pinnedDraft]);

  const isDayView = viewMode === 'day';
  const hourHeightPx = isExpanded
    ? isDayView
      ? DAY_EXPANDED_HOUR_HEIGHT_PX
      : EXPANDED_HOUR_HEIGHT_PX
    : isDayView
    ? DAY_COMPACT_HOUR_HEIGHT_PX
    : COMPACT_HOUR_HEIGHT_PX;
  const timeGutterWidthPx = isDayView ? 64 : 56;
  const todayKey = todayKeyProp ?? toLocalDateKey(new Date());
  const weekDates = useMemo(() => getWeekDates(anchorDate), [anchorDate]);
  const visibleDays = useMemo(
    () => (viewMode === 'day' ? [anchorDate] : weekDates),
    [anchorDate, viewMode, weekDates]
  );

  const visibleEvents = events;

  const submissionScheduleEvents = useMemo(
    () =>
      buildSubmissionCalendarEvents(
        submissionAssignments,
        visibleEvents,
        calendarTasks,
        modules
      ),
    [submissionAssignments, visibleEvents, calendarTasks, modules]
  );

  const eventsByDateKey = useMemo(() => {
    const map = new Map<string, CalendarEventItem[]>();
    const addToKey = (dateKey: string, ev: CalendarEventItem) => {
      const list = map.get(dateKey) ?? [];
      list.push(ev);
      map.set(dateKey, list);
    };
    for (const ev of [...visibleEvents, ...submissionScheduleEvents]) {
      const startKey = toLocalDateKey(ev.start);
      if (
        ev.isAllDay &&
        /^\d{4}-\d{2}-\d{2}$/.test(ev.start) &&
        /^\d{4}-\d{2}-\d{2}$/.test(ev.end) &&
        ev.end > ev.start
      ) {
        const [sy, sm, sd] = ev.start.split('-').map(Number);
        const [ey, em, ed] = ev.end.split('-').map(Number);
        const cursor = new Date(sy, sm - 1, sd, 12, 0, 0);
        const endDate = new Date(ey, em - 1, ed, 12, 0, 0);
        let guard = 0;
        while (cursor < endDate && guard < 60) {
          addToKey(toLocalDateKey(cursor), ev);
          cursor.setDate(cursor.getDate() + 1);
          guard += 1;
        }
      } else {
        addToKey(startKey, ev);
      }
    }
    return map;
  }, [visibleEvents, submissionScheduleEvents]);

  const { hasTimetableEvents, visibleSymbolKinds } = useMemo(() => {
    const hasTimetable = visibleEvents.some((ev) => isTimetableCalendarEvent(ev));
    const kinds = new Set<EventSymbolKind>();
    for (const day of visibleDays) {
      const dayList = eventsByDateKey.get(toLocalDateKey(day)) ?? [];
      for (const ev of dayList) {
        kinds.add(getCalendarEventSymbolKind(ev));
      }
    }
    return { hasTimetableEvents: hasTimetable, visibleSymbolKinds: kinds };
  }, [visibleEvents, visibleDays, eventsByDateKey]);

  const positionedByDateKey = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeDayEventLayout>>();
    for (const day of visibleDays) {
      const key = toLocalDateKey(day);
      map.set(
        key,
        computeDayEventLayout(eventsByDateKey.get(key) ?? [], START_HOUR, END_HOUR)
      );
    }
    return map;
  }, [visibleDays, eventsByDateKey]);

  const [reminderNowMs, setReminderNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const tick = () => setReminderNowMs(Date.now());
    const timer = window.setInterval(tick, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', tick);
    };
  }, []);

  // Top header day row is strictly for Daily Uni Life reminders (never Studying & Uni or Canvas deadlines)
  const dailyTaskRemindersByDateKey = useMemo(() => {
    const now = new Date(reminderNowMs);
    const map = new Map<string, TodoTaskItem[]>();
    for (const task of calendarTasks) {
      if (task.category !== 'daily_life') continue;
      if (!task.due || !isTaskVisibleInActiveList(task, now)) continue;
      if (isTaskAlreadyOnCalendar(task, visibleEvents)) continue;
      const dateKey = toLocalDateKey(task.due);
      const list = map.get(dateKey) ?? [];
      list.push(task);
      map.set(dateKey, list);
    }
    return map;
  }, [calendarTasks, visibleEvents, reminderNowMs]);

  const currentRange = useMemo(
    () => getRangeForCalendarView(anchorDate, viewMode),
    [anchorDate, viewMode]
  );

  const isViewingToday = useMemo(
    () => isTodayInCalendarView(anchorDate, viewMode, todayKey),
    [anchorDate, viewMode, todayKey]
  );

  const shiftAnchor = (direction: -1 | 1) => {
    const next = new Date(anchorDate);
    const deltaDays = viewMode === 'day' ? direction : direction * 7;
    next.setDate(next.getDate() + deltaDays);
    setAnchorDate(next);
    if (isConnected) {
      onRangeChange(getRangeForCalendarView(next, viewMode));
    }
  };

  const goToToday = () => {
    const nextToday = parseLocalDateKey(todayKey);
    clearHoverPreview();
    setSelectedEvent(null);
    setAnchorDate(nextToday);
    if (isConnected) {
      onRangeChange(getRangeForCalendarView(nextToday, viewMode));
    }
  };

  const handleChangeView = (nextMode: CalendarViewMode) => {
    setViewMode(nextMode);
    if (isConnected) {
      onRangeChange(getRangeForCalendarView(anchorDate, nextMode));
    }
  };

  const handleSlotClick = (dateKey: string, hour24: number) => {
    if (suppressSlotClickRef.current) return;
    const liveNow = new Date();
    const liveTodayKey = todayKeyProp ?? toLocalDateKey(liveNow);
    const liveNowMin = liveNow.getHours() * 60 + liveNow.getMinutes();
    const placementDuration =
      placementDraft?.defaultDurationMin && placementDraft.defaultDurationMin >= SNAP_MINUTES
        ? placementDraft.defaultDurationMin
        : 60;
    const { startMin, endMin } = resolveClickedGridSlotRange({
      dateKey,
      todayKey: liveTodayKey,
      clickedMin: hour24 * 60,
      nowMinutes: liveNowMin,
      snapIntervalMin: 60,
      gridStartMin: GRID_START_MIN,
      gridEndMin: GRID_END_MIN,
      defaultDurationMin: placementDuration,
      minDurationMin: SNAP_MINUTES,
    });
    setPinnedDraft(
      createPinnedDraftFromSlot(dateKey, startMin, endMin, placementDraft)
    );
    if (placementDraft) {
      onCancelPlacement?.();
    }
  };

  const handleColumnPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    dateKey: string
  ) => {
    if (e.button !== 0) return;
    // Let touch scrolling work naturally on phones; mouse/pen drag immediately
    if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    e.preventDefault();
    clearHoverPreview();
    setSelectedEvent(null);
    const anchorMin = minutesFromClientY(
      e.clientY,
      e.currentTarget.getBoundingClientRect(),
      'floor'
    );
    dragContextRef.current = {
      mode: 'create',
      dateKey,
      anchorMin,
      currentMin: anchorMin + SNAP_MINUTES,
      origStartMin: anchorMin,
      origEndMin: anchorMin + SNAP_MINUTES,
      grabOffsetMin: 0,
      startClientX: e.clientX,
      startClientY: e.clientY,
      moved: false,
      colEl: e.currentTarget,
      placement: placementDraft ?? null,
    };
    setActiveInteraction('create');
    setDragSelection({
      dateKey,
      anchorMin,
      currentMin: anchorMin + SNAP_MINUTES,
      moved: false,
    });
  };

  const startPinnedAdjust = (
    e: React.PointerEvent<HTMLElement>,
    mode: 'move' | 'resize-top' | 'resize-bottom'
  ) => {
    if (!pinnedDraft || e.button !== 0) return;
    if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    e.stopPropagation();
    e.preventDefault();
    const colEl = dayColRefs.current.get(pinnedDraft.dateKey);
    if (!colEl) return;
    const pointerMin = minutesFromClientY(
      e.clientY,
      colEl.getBoundingClientRect(),
      'round'
    );
    dragContextRef.current = {
      mode,
      dateKey: pinnedDraft.dateKey,
      anchorMin: pinnedDraft.startMin,
      currentMin: pinnedDraft.endMin,
      origStartMin: pinnedDraft.startMin,
      origEndMin: pinnedDraft.endMin,
      grabOffsetMin: pointerMin - pinnedDraft.startMin,
      startClientX: e.clientX,
      startClientY: e.clientY,
      moved: false,
      colEl,
      placement: null,
    };
    setActiveInteraction(mode);
  };

  const startExistingEventDrag = (
    e: React.PointerEvent<HTMLElement>,
    ev: CalendarEventItem,
    dateKey: string,
    mode: 'event-move' | 'event-resize-bottom'
  ) => {
    if (placementDraft || !onRescheduleEvent || !isEditableCalendarEvent(ev)) return;
    if (ev.isAllDay || ev.isReminder) return;
    if (e.button !== 0) return;
    if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    const s = new Date(ev.start);
    const endDt = new Date(ev.end);
    if (Number.isNaN(s.getTime()) || Number.isNaN(endDt.getTime())) return;
    const colEl = dayColRefs.current.get(dateKey);
    if (!colEl) return;
    e.stopPropagation();
    e.preventDefault();
    clearHoverPreview();
    const origStartMin = Math.max(
      GRID_START_MIN,
      Math.min(GRID_END_MIN - SNAP_MINUTES, s.getHours() * 60 + s.getMinutes())
    );
    const origEndMin = Math.max(
      origStartMin + SNAP_MINUTES,
      Math.min(GRID_END_MIN, endDt.getHours() * 60 + endDt.getMinutes())
    );
    const pointerMin = minutesFromClientY(
      e.clientY,
      colEl.getBoundingClientRect(),
      'round'
    );
    dragContextRef.current = {
      mode,
      dateKey,
      anchorMin: origStartMin,
      currentMin: origEndMin,
      origStartMin,
      origEndMin,
      grabOffsetMin: pointerMin - origStartMin,
      startClientX: e.clientX,
      startClientY: e.clientY,
      moved: false,
      colEl,
      placement: null,
      targetEvent: ev,
    };
    setActiveInteraction(mode);
  };

  const pinnedDraftClass = useMemo(() => {
    if (!pinnedDraft) return null;
    return resolveDraftClassification(pinnedDraft.title, modules, {
      forcedCategory: pinnedDraft.category,
      forcedWorkType: pinnedDraft.workTypeLocked ? pinnedDraft.workType : undefined,
      explicitSubjectId: pinnedDraft.subjectId,
    });
  }, [
    pinnedDraft?.title, // eslint-disable-line react-hooks/exhaustive-deps
    pinnedDraft?.category, // eslint-disable-line react-hooks/exhaustive-deps
    pinnedDraft?.workType, // eslint-disable-line react-hooks/exhaustive-deps
    pinnedDraft?.workTypeLocked, // eslint-disable-line react-hooks/exhaustive-deps
    pinnedDraft?.subjectId, // eslint-disable-line react-hooks/exhaustive-deps
    modules,
  ]);

  const moduleSubjects = useMemo(
    () => modules.flatMap((mod) => mod.subjects),
    [modules]
  );

  const handleSaveQuickDraft = () => {
    if (!pinnedDraft || !pinnedDraftClass) return;
    const cleanTitle = pinnedDraft.title.trim();
    const startTime = minutesToHHMM(pinnedDraft.startMin);
    const endTime = minutesToHHMM(pinnedDraft.endMin);
    if (!cleanTitle) {
      titleInputRef.current?.focus();
      return;
    }
    const finalIncludeTask = isExistingTaskLockedContext(pinnedDraft.lockedContext)
      ? false
      : true;
    const snapshot = pinnedDraft;
    const cls = pinnedDraftClass;
    // Instant optimistic close — background sync runs inside App handler
    setPinnedDraft(null);
    if (!onQuickSaveEvent) {
      onOpenNewEvent({
        title: cleanTitle,
        date: snapshot.dateKey,
        startTime,
        endTime,
        category: cls.category,
        workType: cls.workType,
        workTypeLocked: snapshot.workTypeLocked,
        includeCalendar: true,
        includeTask: finalIncludeTask,
        description: snapshot.description,
        notes: snapshot.notes,
        dueDate: snapshot.dateKey || snapshot.dueDate,
        subjectId: snapshot.subjectId ?? cls.subjectId,
        linkedTaskId: snapshot.linkedTaskId,
        location: snapshot.location,
        lockedContext: snapshot.lockedContext,
        rescheduleEventId: snapshot.rescheduleEventId,
        rescheduleTaskId: snapshot.rescheduleTaskId,
      });
      return;
    }
    void onQuickSaveEvent({
      title: cleanTitle,
      date: snapshot.dateKey,
      startTime,
      endTime,
      category: cls.category,
      workType: cls.workType,
      includeCalendar: true,
      includeTask: finalIncludeTask,
      description: snapshot.description,
      notes: snapshot.notes,
      dueDate: snapshot.dateKey || snapshot.dueDate,
      subjectId: snapshot.subjectId ?? cls.subjectId,
      linkedTaskId: snapshot.linkedTaskId,
      location: snapshot.location,
      lockedContext: snapshot.lockedContext,
      rescheduleEventId: snapshot.rescheduleEventId,
      rescheduleTaskId: snapshot.rescheduleTaskId,
    });
  };

  const handleExpandToMoreOptions = () => {
    if (!pinnedDraft || !pinnedDraftClass) return;
    const snapshot = pinnedDraft;
    const cls = pinnedDraftClass;
    setPinnedDraft(null);
    onOpenNewEvent({
      title: snapshot.title.trim(),
      date: snapshot.dateKey,
      startTime: minutesToHHMM(snapshot.startMin),
      endTime: minutesToHHMM(snapshot.endMin),
      category: cls.category,
      workType: cls.workType,
      workTypeLocked: snapshot.workTypeLocked,
      includeCalendar: true,
      includeTask: isExistingTaskLockedContext(snapshot.lockedContext) ? false : true,
      description: snapshot.description,
      notes: snapshot.notes,
      dueDate: snapshot.dateKey || snapshot.dueDate,
      subjectId: snapshot.subjectId ?? cls.subjectId,
      linkedTaskId: snapshot.linkedTaskId,
      location: snapshot.location,
      lockedContext: snapshot.lockedContext,
      rescheduleEventId: snapshot.rescheduleEventId,
      rescheduleTaskId: snapshot.rescheduleTaskId,
      isMoreOptions: true,
      hideDragOption: false,
    });
  };

  const [nowMinutes, setNowMinutes] = useState<number>(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  useEffect(() => {
    const syncNow = () => {
      const d = new Date();
      const mins = d.getHours() * 60 + d.getMinutes();
      setNowMinutes((prev) => (prev === mins ? prev : mins));
    };
    const timer = window.setInterval(syncNow, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const showNowLine =
    nowMinutes >= START_HOUR * 60 && nowMinutes <= END_HOUR * 60;
  const nowTopPct =
    ((nowMinutes - START_HOUR * 60) / ((END_HOUR - START_HOUR) * 60)) * 100;

  const calendarCard = (
    <section
      aria-label="Google Calendar Window"
      data-testid="calendar-window"
      className={
        isExpanded
          ? 'cadence-modal-in relative bg-white dark:bg-[#13161E] border-0 sm:border border-[#E5E5E3] dark:border-[#232734] rounded-none sm:rounded-xl p-4 sm:p-5 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col gap-3 w-full h-dvh sm:h-full max-w-[1440px] sm:max-h-[calc(100vh-2rem)] shadow-2xl'
          : 'relative bg-white dark:bg-[#13161E] border border-[#E5E5E3] dark:border-[#232734] rounded-xl p-3.5 sm:p-4 flex flex-col gap-3 sm:gap-3.5'
      }
    >
      {/* Unified Calendar Toolbar: balanced 2-row on iPhone, single-row on desktop */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 sm:gap-2.5 shrink-0">
        <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="text-[15px] font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] whitespace-nowrap mr-0.5 sm:mr-1">
              Google Calendar
            </h2>

            <div className="flex items-center shrink-0">
              <button
                type="button"
                onClick={() => shiftAnchor(-1)}
                aria-label="Previous period"
                className="h-9 w-9 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:bg-[#F4F4F5] dark:hover:bg-[#1E222D] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => shiftAnchor(1)}
                aria-label="Next period"
                className="h-9 w-9 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:bg-[#F4F4F5] dark:hover:bg-[#1E222D] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <span className="sm:hidden text-[12.5px] font-medium text-[#18181B] dark:text-[#F4F4F5] truncate tabular-nums">
            {formatDateRangeTitle(anchorDate, viewMode, true)}
          </span>
          <span className="hidden sm:inline text-[13px] font-medium text-[#18181B] dark:text-[#F4F4F5] truncate tabular-nums">
            {formatDateRangeTitle(anchorDate, viewMode, false)}
          </span>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-1.5 shrink-0">
          <div className="flex items-center shrink-0">
            <div
              aria-hidden={isViewingToday}
              className={`inline-grid overflow-hidden transition-[grid-template-columns,opacity,transform,margin] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                isViewingToday
                  ? 'grid-cols-[0fr] opacity-0 -translate-x-1 scale-95 mr-0 pointer-events-none'
                  : 'grid-cols-[1fr] opacity-100 translate-x-0 scale-100 mr-1.5'
              }`}
            >
              <div className="min-w-0 overflow-hidden">
                <button
                  type="button"
                  onClick={goToToday}
                  tabIndex={isViewingToday ? -1 : 0}
                  disabled={isViewingToday}
                  aria-label="Back to today"
                  title="Back to today"
                  data-testid="calendar-today-btn"
                  className="h-8 sm:h-7 px-2.5 text-xs font-medium rounded-md border border-[#E4E4E7] dark:border-[#2A2F3D] bg-transparent text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F5] dark:hover:bg-[#1E222D] active:scale-[0.96] transition-[background-color,color,transform] duration-150 whitespace-nowrap cursor-pointer"
                >
                  Today
                </button>
              </div>
            </div>

            <div
              role="tablist"
              aria-label="Calendar view mode"
              className="inline-flex items-center gap-0.5 p-0.5 bg-[#F4F4F3] dark:bg-[#1B1F2A] rounded-lg shrink-0"
            >
              {(
                [
                  { id: 'week', label: 'Week' },
                  { id: 'day', label: 'Day' },
                ] as const
              ).map((tab) => {
                const active = viewMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleChangeView(tab.id)}
                    className={`px-3 py-1.5 sm:px-2.5 sm:py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-[#252A37] text-[#18181B] dark:text-[#F4F4F5] shadow-2xs'
                        : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isConnected && (
              <button
                type="button"
                onClick={() => onRefresh(currentRange)}
                disabled={isLoading}
                aria-label="Refresh Google Calendar events"
                className="h-8 w-8 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md border border-[#E4E4E7] dark:border-[#2A2F3D] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F5] dark:hover:bg-[#1E222D] transition-colors cursor-pointer shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
            )}

            <a
              href="https://calendar.google.com"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open Google Calendar in new tab"
              title="Open Google Calendar"
              className="h-8 w-8 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F5] dark:hover:bg-[#1E222D] transition-colors shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>

            <button
              type="button"
              onClick={() => {
                clearHoverPreview();
                setIsExpanded((v) => !v);
              }}
              aria-label={isExpanded ? 'Exit larger calendar view' : 'Expand calendar view'}
              aria-expanded={isExpanded}
              title={isExpanded ? 'Collapse view' : 'Expand view'}
              data-testid="calendar-expand-btn"
              className="h-8 w-8 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F5] dark:hover:bg-[#1E222D] transition-colors cursor-pointer shrink-0"
            >
              {isExpanded ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {placementDraft && (() => {
        const placementIsStudyOrWork =
          placementDraft.workType === 'study' || placementDraft.workType === 'assignment';
        const placementPalette = getEventPalette(
          placementDraft.colorId,
          placementIsStudyOrWork
        );
        const placementSymbolKind: EventSymbolKind =
          placementDraft.workType === 'assignment'
            ? 'work'
            : placementDraft.workType === 'study'
            ? 'study'
            : 'general';
        const placementNoun =
          placementDraft.workType === 'assignment'
            ? 'work session'
            : placementDraft.workType === 'study'
            ? 'study session'
            : 'event';
        return (
          <div
            data-testid="calendar-placement-banner"
            className="cadence-panel-in flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#D4DCE4] dark:border-[#2E3A4C] bg-[#F6F8FA] dark:bg-[#171C26] text-xs shrink-0"
          >
            <div className="flex items-center gap-2 min-w-0">
              {renderEventSymbol(placementSymbolKind, placementPalette.swatch, 'md')}
              <span className="font-medium text-[#18181B] dark:text-[#F4F4F5] truncate">
                {placementDraft.title || 'New task'}
              </span>
              <span className="text-[#52525B] dark:text-[#A1A1AA] hidden sm:inline">
                {placementDraft.rescheduleEventId || placementDraft.rescheduleTaskId
                  ? '· Drag on calendar to reschedule'
                  : `· Drag on calendar to place ${placementNoun}`}
              </span>
              <span className="text-[#52525B] dark:text-[#A1A1AA] sm:hidden">
                {placementDraft.rescheduleEventId || placementDraft.rescheduleTaskId
                  ? '· Tap slot to reschedule'
                  : '· Tap slot to place'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="placement-type-time-btn"
                onClick={() => {
                  const snapshot = placementDraft;
                  onCancelPlacement?.();
                  onOpenNewEvent({
                    title: snapshot.title,
                    date: snapshot.dueDate && snapshot.dueDate >= todayKey ? snapshot.dueDate : todayKey,
                    startTime: '',
                    endTime: '',
                    category: snapshot.category,
                    workType: snapshot.workType,
                    workTypeLocked: Boolean(snapshot.workType),
                    includeTask: isExistingTaskLockedContext(snapshot.lockedContext)
                      ? false
                      : snapshot.includeTask !== false,
                    description: snapshot.description,
                    notes: snapshot.notes,
                    dueDate: snapshot.dueDate,
                    subjectId: snapshot.subjectId,
                    linkedTaskId: snapshot.linkedTaskId,
                    location: snapshot.location,
                    lockedContext: snapshot.lockedContext,
                    rescheduleEventId: snapshot.rescheduleEventId,
                    rescheduleTaskId: snapshot.rescheduleTaskId,
                    hideDragOption: false,
                  });
                }}
                className="h-6 px-2 text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] rounded hover:bg-[#EAECEE] dark:hover:bg-[#232938] transition-colors cursor-pointer"
              >
                Type time
              </button>
              <button
                type="button"
                data-testid="cancel-placement-btn"
                onClick={() => onCancelPlacement?.()}
                className="h-6 px-2 text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] rounded hover:bg-[#EAECEE] dark:hover:bg-[#232938] transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        );
      })()}

      {/* Week or Day Time-Grid (6:00 AM to 12:00 AM Midnight) */}
      {isLoading && events.length === 0 ? (
        <div className="space-y-2 py-3 flex-1" aria-busy="true">
          <div className="h-8 bg-[#F4F4F3] dark:bg-[#1B1F2A] rounded animate-pulse" />
          <div className="h-64 bg-[#F4F4F3] dark:bg-[#1B1F2A] rounded animate-pulse" />
        </div>
      ) : (
        <div
          className={`isolate flex-1 min-h-0 flex flex-col border border-[#E6E6E4] dark:border-[#232734] rounded-lg overflow-hidden bg-white dark:bg-[#0E1117] ${
            isExpanded
              ? ''
              : isDayView
              ? 'max-h-[520px] sm:max-h-[660px]'
              : 'max-h-[460px] sm:max-h-none'
          }`}
          data-testid="calendar-time-grid"
        >
          <div
            className="overflow-y-auto overflow-x-auto flex-1 min-h-0"
            onScroll={clearHoverPreview}
          >
            <div className={viewMode === 'week' ? 'min-w-[660px] lg:min-w-0' : 'w-full'}>
            {/* Sticky Day Header */}
            <div
              data-testid="calendar-sticky-header"
              className="sticky top-0 z-30 grid border-b border-[#E6E6E4] dark:border-[#232734] bg-[#FAFAFA] dark:bg-[#13161E]"
              style={{
                gridTemplateColumns: `${timeGutterWidthPx}px repeat(${visibleDays.length}, minmax(0, 1fr))`,
              }}
            >
              <div className="border-r border-[#EAEAE8] dark:border-[#232734]" />
              {visibleDays.map((day) => {
                const key = toLocalDateKey(day);
                const isToday = key === todayKey;
                const dayEvents = eventsByDateKey.get(key) ?? [];
                const allDayEvents = dayEvents.filter((e) => e.isAllDay && !e.workType);
                const reminderEvents = dayEvents.filter(
                  (e) => !e.isAllDay && e.isReminder && !e.workType
                );
                const dailyTasks = dailyTaskRemindersByDateKey.get(key) ?? [];

                return (
                  <div
                    key={key}
                    className="py-2 px-1 text-center border-r last:border-r-0 border-[#EAEAE8] dark:border-[#232734] min-w-0 transition-colors"
                  >
                    <div
                      className={`font-medium text-[#52525B] dark:text-[#A1A1AA] ${
                        isDayView ? 'text-xs' : 'text-[11px]'
                      }`}
                    >
                      {day.toLocaleDateString([], { weekday: isDayView ? 'long' : 'short' })}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAnchorDate(day);
                        if (viewMode === 'week') setViewMode('day');
                      }}
                      className={`mt-0.5 inline-flex items-center justify-center font-semibold rounded-full tabular-nums cursor-pointer transition-all ${
                        isDayView ? 'w-7 h-7 text-[13px]' : 'w-6 h-6 text-xs'
                      } ${
                        isToday
                          ? 'bg-[#3F5E78] text-white dark:bg-[#6B8EAE] dark:text-[#0C0E13]'
                          : 'text-[#18181B] dark:text-[#F4F4F5] hover:bg-[#EEEEEC] dark:hover:bg-[#1E222D]'
                      }`}
                    >
                      {day.getDate()}
                    </button>

                    {(allDayEvents.length > 0 ||
                      reminderEvents.length > 0 ||
                      dailyTasks.length > 0) && (
                      <div className="mt-1.5 space-y-1" data-testid={`day-reminders-${key}`}>
                        {allDayEvents.slice(0, 3).map((ev) => {
                          const isCompleted = isCalendarEventCompleted(
                            ev,
                            calendarTasks,
                            submissionAssignments,
                            taskHistory
                          );
                          return (
                            <button
                              key={ev.id}
                              type="button"
                              data-completed={isCompleted ? 'true' : undefined}
                              onClick={() => {
                                clearHoverPreview();
                                setSelectedEvent(ev);
                              }}
                              onMouseEnter={(e) => showHoverPreview(ev, e.currentTarget)}
                              onMouseLeave={clearHoverPreview}
                              onFocus={(e) => showHoverPreview(ev, e.currentTarget)}
                              onBlur={clearHoverPreview}
                              className={`w-full text-left leading-[1.25] font-medium rounded bg-[#F2F3F5] dark:bg-[#1C202B] text-[#3F3F46] dark:text-[#D4D4D8] hover:bg-[#E7E8EC] dark:hover:bg-[#242937] transition-all duration-150 active:scale-[0.98] cursor-pointer ${
                                isDayView ? 'px-2.5 py-1 text-xs' : 'px-1.5 py-0.5 text-[11px]'
                              } ${isCompleted ? 'opacity-60' : ''}`}
                            >
                              <span
                                className={`${isExpanded ? 'line-clamp-3' : 'line-clamp-2'} ${
                                  isCompleted ? 'line-through decoration-[1.5px]' : ''
                                }`}
                              >
                                {ev.title}
                              </span>
                            </button>
                          );
                        })}
                        {reminderEvents.slice(0, 3).map((ev) => {
                          const isCompleted = isCalendarEventCompleted(
                            ev,
                            calendarTasks,
                            submissionAssignments,
                            taskHistory
                          );
                          return (
                            <button
                              key={ev.id}
                              type="button"
                              data-testid={`calendar-chip-${ev.id}`}
                              data-completed={isCompleted ? 'true' : undefined}
                              onClick={() => {
                                clearHoverPreview();
                                setSelectedEvent(ev);
                              }}
                              onMouseEnter={(e) => showHoverPreview(ev, e.currentTarget)}
                              onMouseLeave={clearHoverPreview}
                              onFocus={(e) => showHoverPreview(ev, e.currentTarget)}
                              onBlur={clearHoverPreview}
                              className={`w-full flex items-start text-left leading-[1.25] rounded bg-[#F2F3F5] dark:bg-[#1C202B] text-[#3F3F46] dark:text-[#D4D4D8] hover:bg-[#E7E8EC] dark:hover:bg-[#242937] transition-all duration-150 active:scale-[0.98] cursor-pointer ${
                                isDayView ? 'px-2.5 py-1 text-xs' : 'px-1.5 py-0.5 text-[11px]'
                              } ${isCompleted ? 'opacity-60' : ''}`}
                            >
                              <span
                                className={`${isExpanded ? 'line-clamp-3' : 'line-clamp-2'} ${
                                  isCompleted ? 'line-through decoration-[1.5px]' : ''
                                }`}
                              >
                                {ev.title}
                              </span>
                            </button>
                          );
                        })}
                        {dailyTasks.slice(0, 3).map((task) => (
                          <div
                            key={`vtask-${task.id}`}
                            data-testid={`calendar-vtask-${task.id}`}
                            data-completed={task.completed ? 'true' : undefined}
                            title={task.title}
                            className={`w-full flex items-start text-left leading-[1.25] rounded bg-[#F2F3F5] dark:bg-[#1C202B] text-[#3F3F46] dark:text-[#D4D4D8] ${
                              isDayView ? 'px-2.5 py-1 text-xs' : 'px-1.5 py-0.5 text-[11px]'
                            } ${task.completed ? 'opacity-60' : ''}`}
                          >
                            <span
                              className={`${isExpanded ? 'line-clamp-3' : 'line-clamp-2'} ${
                                task.completed ? 'line-through decoration-[1.5px]' : ''
                              }`}
                            >
                              {task.title}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Hourly Grid (6 AM – 11:59 PM) */}
            <div
              className={`isolate z-0 grid relative ${activeInteraction ? 'select-none cursor-ns-resize' : ''}`}
              style={{
                gridTemplateColumns: `${timeGutterWidthPx}px repeat(${visibleDays.length}, minmax(0, 1fr))`,
                height: `${HOURS.length * hourHeightPx}px`,
              }}
            >
              {/* Left Time Gutter — centered directly on each hour gridline */}
              <div className="relative border-r border-[#EAEAE8] dark:border-[#232734] select-none bg-white dark:bg-[#0E1117]">
                {HOURS.map((hour, idx) => (
                  <span
                    key={hour}
                    data-testid={`calendar-hour-label-${hour}`}
                    style={{
                      top: hour === START_HOUR ? '4px' : `${idx * hourHeightPx}px`,
                    }}
                    className={`absolute right-2 leading-none text-right font-mono text-[#52525B] dark:text-[#A1A1AA] tabular-nums ${
                      isDayView ? 'text-[11.5px]' : 'text-[11px]'
                    } ${
                      hour === START_HOUR ? '' : '-translate-y-1/2'
                    }`}
                  >
                    {formatHourLabel(hour)}
                  </span>
                ))}
                {isExpanded && (
                  <span
                    style={{ bottom: '2px' }}
                    className={`absolute right-2 font-mono text-[#52525B] dark:text-[#A1A1AA] tabular-nums leading-none whitespace-nowrap ${
                      isDayView ? 'text-[11px]' : 'text-[10px]'
                    }`}
                  >
                    {formatHourLabel(END_HOUR)}
                  </span>
                )}
              </div>

              {/* Day Columns */}
              {visibleDays.map((day) => {
                const key = toLocalDateKey(day);
                const isToday = key === todayKey;
                const positioned = positionedByDateKey.get(key) ?? [];

                    return (
                  <div
                    key={key}
                    ref={(el) => {
                      if (el) {
                        dayColRefs.current.set(key, el);
                      } else {
                        dayColRefs.current.delete(key);
                      }
                    }}
                    data-testid={`calendar-day-col-${key}`}
                    onPointerDown={(e) => handleColumnPointerDown(e, key)}
                    className={`relative min-w-0 border-r last:border-r-0 border-[#EAEAE8] dark:border-[#232734] transition-colors ${
                      isToday
                        ? 'bg-[#3F5E78]/[0.025] dark:bg-[#6B8EAE]/[0.04]'
                        : ''
                    }`}
                  >
                    {HOURS.map((hour) => (
                      <button
                        key={hour}
                        type="button"
                        data-testid={`calendar-slot-${key}-${hour}`}
                        onClick={() => handleSlotClick(key, hour)}
                        aria-label={`Add event on ${key} at ${formatHourLabel(hour)}`}
                        style={{ height: `${hourHeightPx}px` }}
                        className={`block w-full border-t first:border-t-0 border-[#F2F2EF] dark:border-[#1B1F2A] transition-colors ${
                          placementDraft
                            ? 'hover:bg-[#3F5E78]/10 dark:hover:bg-[#6B8EAE]/15 cursor-crosshair'
                            : 'hover:bg-[#F4F4F3]/70 dark:hover:bg-[#1B1F2A]/50 cursor-pointer'
                        }`}
                      />
                    ))}

                    {dragSelection?.dateKey === key &&
                      dragSelection.moved &&
                      (() => {
                        const { startMin, endMin } = getNormalizedDragRange(dragSelection);
                        const totalMin = GRID_END_MIN - GRID_START_MIN;
                        const topPct = ((startMin - GRID_START_MIN) / totalMin) * 100;
                        const heightPct = ((endMin - startMin) / totalMin) * 100;
                        const durationMin = endMin - startMin;
                        const approxHeight =
                          (heightPct / 100) * (HOURS.length * hourHeightPx);
                        const showSubtitle = approxHeight >= 34;
                        const { titleClampClass, subtitleClampClass } =
                          getCalendarBlockTextClamp(approxHeight, {
                            isExpanded,
                            isDayView,
                          });
                        const activePlacement = dragContextRef.current?.placement ?? placementDraft;
                        const dragPalette = activePlacement
                          ? getEventPalette(
                              activePlacement.colorId,
                              activePlacement.workType === 'study' ||
                                activePlacement.workType === 'assignment'
                            )
                          : null;
                        return (
                          <div
                            data-testid="calendar-drag-preview"
                            aria-hidden="true"
                            style={{
                              top: `${topPct}%`,
                              height: `calc(${heightPct}% - 1px)`,
                              minHeight: '16px',
                              left: '2px',
                              right: '2px',
                              ...(dragPalette ? { borderLeftColor: dragPalette.swatch } : {}),
                            }}
                            className={`absolute z-30 pointer-events-none border border-l-[3px] shadow-md overflow-hidden flex flex-col justify-start gap-0.5 ${
                              isDayView
                                ? 'px-2.5 py-1 rounded-[6px]'
                                : 'px-1.5 py-0.5 rounded-[5px]'
                            } ${
                              dragPalette
                                ? `${dragPalette.bg} ${dragPalette.border} ${dragPalette.text}`
                                : 'border-[#3F5E78] dark:border-[#8FB4D4] bg-[#3F5E78]/20 dark:bg-[#6B8EAE]/28 text-[#1E3A52] dark:text-[#E6F0F8]'
                            }`}
                          >
                            <div className="flex items-start gap-1.5 min-w-0">
                              {activePlacement && dragPalette && renderEventSymbol(
                                activePlacement.workType === 'assignment'
                                  ? 'work'
                                  : activePlacement.workType === 'study'
                                  ? 'study'
                                  : 'general',
                                dragPalette.swatch,
                                isDayView ? 'md' : 'sm'
                              )}
                              <span
                                className={`font-semibold leading-[1.2] min-w-0 ${titleClampClass} ${
                                  isDayView ? 'text-[13px]' : 'text-[11.5px]'
                                }`}
                              >
                                {activePlacement
                                  ? activePlacement.title || '(No title)'
                                  : showSubtitle
                                  ? '(No title)'
                                  : formatDragRangeLabel(startMin, endMin)}
                              </span>
                            </div>
                            {showSubtitle && (
                              <span
                                className={`font-mono tabular-nums opacity-90 leading-tight ${subtitleClampClass} ${
                                  isDayView ? 'text-[11.5px]' : 'text-[10.5px]'
                                }`}
                              >
                                {formatDragRangeLabel(startMin, endMin)} ·{' '}
                                {formatDragDuration(durationMin)}
                              </span>
                            )}
                          </div>
                        );
                      })()}

                    {eventDragPreview?.dateKey === key &&
                      (() => {
                        const { event: dragEv, startMin, endMin } = eventDragPreview;
                        const evDisplay = resolveEventDisplay(dragEv, modules, calendarTasks);
                        const dragPalette = getEventPalette(
                          dragEv.colorId,
                          isStudyOrWorkSymbol(evDisplay.symbolKind)
                        );
                        const totalMin = GRID_END_MIN - GRID_START_MIN;
                        const topPct = ((startMin - GRID_START_MIN) / totalMin) * 100;
                        const heightPct = ((endMin - startMin) / totalMin) * 100;
                        const durationMin = Math.max(SNAP_MINUTES, endMin - startMin);
                        const approxHeight =
                          (heightPct / 100) * (HOURS.length * hourHeightPx);
                        const showSubtitle = approxHeight >= 34;
                        const { titleClampClass, subtitleClampClass } =
                          getCalendarBlockTextClamp(approxHeight, {
                            isExpanded,
                            isDayView,
                          });
                        return (
                          <div
                            data-testid="calendar-event-drag-preview"
                            aria-hidden="true"
                            style={{
                              top: `${topPct}%`,
                              height: `calc(${heightPct}% - 1px)`,
                              minHeight: isDayView ? '24px' : '18px',
                              left: '2px',
                              right: '2px',
                              borderLeftColor: dragPalette.swatch,
                            }}
                            className={`absolute z-30 pointer-events-none border border-l-[3px] shadow-lg ring-2 ring-[#3F5E78]/35 dark:ring-[#8FB4D4]/40 overflow-hidden flex flex-col justify-start gap-0.5 ${
                              isDayView
                                ? 'px-2.5 py-1 rounded-[6px]'
                                : 'px-1.5 py-0.5 rounded-[5px]'
                            } ${dragPalette.bg} ${dragPalette.border} ${dragPalette.text}`}
                          >
                            <div className="flex items-start gap-1.5 min-w-0">
                              {renderEventSymbol(
                                evDisplay.symbolKind,
                                dragPalette.swatch,
                                isDayView ? 'md' : 'sm'
                              )}
                              <span
                                className={`font-semibold leading-[1.2] min-w-0 ${titleClampClass} ${
                                  isDayView ? 'text-[13px]' : 'text-[11.5px]'
                                }`}
                              >
                                {evDisplay.displayTitle}
                              </span>
                            </div>
                            {showSubtitle && (
                              <span
                                className={`font-mono tabular-nums opacity-90 leading-tight ${subtitleClampClass} ${
                                  isDayView ? 'text-[11.5px]' : 'text-[10.5px]'
                                }`}
                              >
                                {formatDragRangeLabel(startMin, endMin)} ·{' '}
                                {formatDragDuration(durationMin)}
                              </span>
                            )}
                          </div>
                        );
                      })()}

                    {pinnedDraft?.dateKey === key &&
                      (() => {
                        const { startMin, endMin } = pinnedDraft;
                        const totalMin = GRID_END_MIN - GRID_START_MIN;
                        const topPct = ((startMin - GRID_START_MIN) / totalMin) * 100;
                        const heightPct = ((endMin - startMin) / totalMin) * 100;
                        const durationMin = endMin - startMin;
                        const approxHeight =
                          (heightPct / 100) * (HOURS.length * hourHeightPx);
                        const showSubtitle = approxHeight >= 34;
                        const { titleClampClass, subtitleClampClass } =
                          getCalendarBlockTextClamp(approxHeight, {
                            isExpanded,
                            isDayView,
                            hasResizeHandle: true,
                          });
                        const colorId = pinnedDraftClass?.colorId ?? '8';
                        const activeWorkType = pinnedDraftClass?.workType;
                        const palette = getEventPalette(
                          colorId,
                          activeWorkType === 'study' || activeWorkType === 'assignment'
                        );
                        const draftSymbolKind: EventSymbolKind =
                          activeWorkType === 'assignment'
                            ? 'work'
                            : activeWorkType === 'study'
                            ? 'study'
                            : 'general';
                        return (
                          <div
                            ref={pinnedBlockRef}
                            data-testid="calendar-pinned-draft"
                            onPointerDown={(e) => startPinnedAdjust(e, 'move')}
                            style={{
                              top: `${topPct}%`,
                              height: `calc(${heightPct}% - 1px)`,
                              minHeight: isDayView ? '24px' : '18px',
                              left: '2px',
                              right: '2px',
                              borderLeftColor: palette.swatch,
                            }}
                            className={`absolute z-30 border border-l-[3px] shadow-lg ring-2 ring-[#3F5E78]/35 dark:ring-[#8FB4D4]/40 overflow-hidden flex flex-col justify-start gap-0.5 cursor-grab active:cursor-grabbing select-none ${
                              isDayView
                                ? approxHeight >= 52
                                  ? 'px-2.5 pt-1.5 pb-3 rounded-[6px]'
                                  : 'px-2.5 py-1 rounded-[6px]'
                                : approxHeight >= 46
                                ? 'px-1.5 pt-1 pb-3 rounded-[5px]'
                                : 'px-1.5 py-0.5 rounded-[5px]'
                            } ${palette.bg} ${palette.border} ${palette.text}`}
                          >
                            {/* Top resize handle */}
                            <div
                              onPointerDown={(e) => startPinnedAdjust(e, 'resize-top')}
                              aria-hidden="true"
                              className="absolute inset-x-0 top-0 h-2 cursor-ns-resize"
                            />
                            <div className="flex items-start gap-1.5 min-w-0">
                              {renderEventSymbol(
                                draftSymbolKind,
                                palette.swatch,
                                isDayView ? 'md' : 'sm'
                              )}
                              <span
                                className={`leading-[1.2] min-w-0 ${titleClampClass} ${
                                  isDayView ? 'text-[13px]' : 'text-[11.5px]'
                                } ${
                                  pinnedDraft.title.trim()
                                    ? 'font-semibold'
                                    : 'font-medium opacity-70 italic'
                                }`}
                              >
                                {pinnedDraft.title.trim() ||
                                  (showSubtitle
                                    ? '(No title)'
                                    : formatDragRangeLabel(startMin, endMin))}
                              </span>
                            </div>
                            {showSubtitle && (
                              <span
                                className={`font-mono tabular-nums opacity-85 leading-tight ${subtitleClampClass} ${
                                  isDayView ? 'text-[11.5px]' : 'text-[10.5px]'
                                }`}
                              >
                                {formatDragRangeLabel(startMin, endMin)} ·{' '}
                                {formatDragDuration(durationMin)}
                              </span>
                            )}
                            {/* Bottom resize handle */}
                            <div
                              onPointerDown={(e) => startPinnedAdjust(e, 'resize-bottom')}
                              aria-hidden="true"
                              className="absolute inset-x-0 bottom-0 h-2.5 cursor-ns-resize flex items-end justify-center pb-0.5"
                            >
                              <span className="w-6 h-[2px] rounded-full bg-current opacity-35" />
                            </div>
                          </div>
                        );
                      })()}

                    {!pinnedDraft &&
                      externalDraftPreview?.date === key &&
                      (() => {
                        const startMin = hhmmToMinutes(externalDraftPreview.startTime);
                        const endMin = hhmmToMinutes(externalDraftPreview.endTime);
                        if (startMin === null || endMin === null || endMin <= startMin) {
                          return null;
                        }
                        const clampedStart = clampGridMinutes(startMin);
                        const clampedEnd = clampGridMinutes(endMin);
                        if (clampedEnd <= clampedStart) return null;
                        const totalMin = GRID_END_MIN - GRID_START_MIN;
                        const topPct = ((clampedStart - GRID_START_MIN) / totalMin) * 100;
                        const heightPct = ((clampedEnd - clampedStart) / totalMin) * 100;
                        const approxHeight =
                          (heightPct / 100) * (HOURS.length * hourHeightPx);
                        const showSubtitle = approxHeight >= 34;
                        const { titleClampClass, subtitleClampClass } =
                          getCalendarBlockTextClamp(approxHeight, {
                            isExpanded,
                            isDayView,
                          });
                        const colorId = externalDraftPreview.colorId ?? '8';
                        const palette = getEventPalette(
                          colorId,
                          externalDraftPreview.workType === 'study' ||
                            externalDraftPreview.workType === 'assignment'
                        );
                        return (
                          <div
                            data-testid="calendar-external-draft"
                            aria-hidden="true"
                            style={{
                              top: `${topPct}%`,
                              height: `calc(${heightPct}% - 1px)`,
                              minHeight: isDayView ? '24px' : '18px',
                              left: '2px',
                              right: '2px',
                              borderLeftColor: palette.swatch,
                            }}
                            className={`absolute z-20 pointer-events-none border border-dashed border-l-[3px] shadow-sm opacity-90 overflow-hidden flex flex-col justify-start gap-0.5 ${
                              isDayView
                                ? 'px-2.5 py-1 rounded-[6px]'
                                : 'px-1.5 py-0.5 rounded-[5px]'
                            } ${palette.bg} ${palette.border} ${palette.text}`}
                          >
                            <span
                              className={`font-semibold leading-[1.2] min-w-0 ${titleClampClass} ${
                                isDayView ? 'text-[13px]' : 'text-[11.5px]'
                              }`}
                            >
                              {externalDraftPreview.title.trim() || '(No title)'}
                            </span>
                            {showSubtitle && (
                              <span
                                className={`font-mono tabular-nums opacity-85 leading-tight ${subtitleClampClass} ${
                                  isDayView ? 'text-[11.5px]' : 'text-[10.5px]'
                                }`}
                              >
                                {formatDragRangeLabel(clampedStart, clampedEnd)}
                              </span>
                            )}
                          </div>
                        );
                      })()}

                    {isToday && showNowLine && (
                      <div
                        aria-hidden="true"
                        style={{ top: `${nowTopPct}%` }}
                        className="absolute left-0 right-0 z-20 pointer-events-none flex items-center"
                      >
                        <span className="w-2 h-2 -ml-1 rounded-full bg-[#B42323]" />
                        <div className="flex-1 h-[1.5px] bg-[#B42323]" />
                      </div>
                    )}

                    {positioned.map((pos) => {
                      const ev = pos.event;
                      const evDisplay = resolveEventDisplay(ev, modules, calendarTasks);
                      const isCompleted = isCalendarEventCompleted(
                        ev,
                        calendarTasks,
                        submissionAssignments,
                        taskHistory
                      );
                      const palette = getEventPalette(
                        ev.colorId,
                        isStudyOrWorkSymbol(evDisplay.symbolKind)
                      );
                      const widthPct = 100 / pos.colCount;
                      const leftPct = pos.colIndex * widthPct;
                      const isSplitCol = !isDayView && pos.colCount >= 2;
                      const timeLabel = formatCompactEventTime(ev, isSplitCol);
                      const fullTimeLabel = formatEventTimeRange(ev);
                      const approxHeightPx =
                        (pos.heightPct / 100) * (HOURS.length * hourHeightPx) - 1;
                      const effectiveHeightPx = Math.max(
                        approxHeightPx,
                        isExpanded || isDayView ? 24 : 18
                      );
                      const showSecondLine =
                        isExpanded || isDayView
                          ? effectiveHeightPx >= 38
                          : effectiveHeightPx >= 34;
                      const showInlineTimeInDay =
                        isDayView && !showSecondLine && Boolean(timeLabel);
                      const { titleClampClass, subtitleClampClass } =
                        getCalendarBlockTextClamp(effectiveHeightPx, {
                          isExpanded,
                          isDayView,
                        });
                      const alignTop = effectiveHeightPx >= 46;
                      const dayMetaText =
                        isDayView && ev.location
                          ? `${timeLabel} · ${ev.location}`
                          : timeLabel;
                      const renderedTitle = formatCondensedCalendarTitle(
                        evDisplay.displayTitle,
                        evDisplay.matchedSubject,
                        isSplitCol ? pos.colCount : 1
                      );

                      const isEditableEv = isEditableCalendarEvent(ev) && Boolean(onRescheduleEvent);
                      const isDraggingThisEv = eventDragPreview?.event.id === ev.id;

                      return (
                        <div
                          key={ev.id}
                          role="button"
                          tabIndex={placementDraft ? -1 : 0}
                          data-testid={`calendar-event-${ev.id}`}
                          data-completed={isCompleted ? 'true' : undefined}
                          aria-label={`${evDisplay.displayTitle}, ${fullTimeLabel}${
                            isCompleted ? ' (completed)' : ''
                          }`}
                          onPointerDown={(e) => {
                            if (placementDraft) return;
                            if (isEditableEv) {
                              startExistingEventDrag(e, ev, key, 'event-move');
                            } else {
                              e.stopPropagation();
                            }
                          }}
                          onClick={() => {
                            if (placementDraft || suppressEventClickRef.current) return;
                            clearHoverPreview();
                            setSelectedEvent(ev);
                          }}
                          onMouseEnter={(e) => {
                            if (placementDraft) return;
                            showHoverPreview(ev, e.currentTarget);
                          }}
                          onMouseLeave={clearHoverPreview}
                          onFocus={(e) => {
                            if (placementDraft) return;
                            showHoverPreview(ev, e.currentTarget);
                          }}
                          onBlur={clearHoverPreview}
                          onKeyDown={(e) => {
                            if (placementDraft) return;
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              clearHoverPreview();
                              setSelectedEvent(ev);
                            }
                          }}
                          style={{
                            top: `${pos.topPct}%`,
                            height: `calc(${pos.heightPct}% - 1px)`,
                            minHeight: isExpanded || isDayView ? '24px' : '18px',
                            left: `calc(${leftPct}% + 2px)`,
                            width: `calc(${widthPct}% - 4px)`,
                            borderLeftColor: palette.swatch,
                          }}
                          className={`group/ev absolute z-10 text-left border border-l-[3px] overflow-hidden flex flex-col transition-[transform,box-shadow,filter,opacity] duration-150 ease-out ${
                            isDayView
                              ? 'px-2.5 rounded-[6px]'
                              : isSplitCol
                              ? 'px-1 rounded-[5px]'
                              : 'px-1.5 rounded-[5px]'
                          } ${
                            placementDraft
                              ? isCompleted
                                ? 'pointer-events-none opacity-55'
                                : 'pointer-events-none opacity-80'
                              : isDraggingThisEv
                              ? 'opacity-30 pointer-events-none'
                              : isCompleted
                              ? `opacity-60 ${isEditableEv ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'} hover:z-20 hover:shadow-sm hover:brightness-[0.98] dark:hover:brightness-110 active:scale-[0.985]`
                              : `${isEditableEv ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'} hover:z-20 hover:shadow-sm hover:brightness-[0.98] dark:hover:brightness-110 active:scale-[0.985]`
                          } ${
                            alignTop
                              ? isDayView
                                ? 'justify-start py-1.5 gap-0.5'
                                : 'justify-start py-1 gap-0.5'
                              : 'justify-center py-0.5 gap-[1px]'
                          } ${palette.bg} ${palette.border} ${palette.text}`}
                        >
                          {isEditableEv && !placementDraft && (
                            <div
                              onPointerDown={(e) =>
                                startExistingEventDrag(e, ev, key, 'event-resize-bottom')
                              }
                              aria-hidden="true"
                              className="hidden sm:block absolute inset-x-0 bottom-0 h-2 cursor-ns-resize opacity-0 group-hover/ev:opacity-100"
                            />
                          )}
                          {isSplitCol ? (
                            <div
                              className={`font-semibold leading-[1.18] min-w-0 ${titleClampClass} ${
                                isCompleted ? 'line-through decoration-[1.5px]' : ''
                              } ${isExpanded ? 'text-[11.5px]' : 'text-[10.5px]'}`}
                            >
                              <span className="inline-flex align-middle mr-1 -mt-[2px]">
                                {renderEventSymbol(
                                  evDisplay.symbolKind,
                                  palette.swatch,
                                  'sm'
                                )}
                              </span>
                              <span>{renderedTitle}</span>
                            </div>
                          ) : (
                            <div className="flex items-start gap-1.5 min-w-0">
                              {renderEventSymbol(
                                evDisplay.symbolKind,
                                palette.swatch,
                                isExpanded || isDayView ? 'md' : 'sm'
                              )}
                              <span
                                className={`font-semibold leading-[1.2] min-w-0 ${titleClampClass} ${
                                  isCompleted ? 'line-through decoration-[1.5px]' : ''
                                } ${
                                  isDayView
                                    ? isExpanded
                                      ? 'text-[14px]'
                                      : 'text-[13px]'
                                    : isExpanded
                                    ? 'text-[12.5px]'
                                    : 'text-[11.5px]'
                                }`}
                              >
                                {renderedTitle}
                              </span>
                              {showInlineTimeInDay && (
                                <span
                                  className={`ml-auto shrink-0 font-mono opacity-80 tabular-nums leading-tight self-center ${
                                    isCompleted ? 'line-through' : ''
                                  } ${
                                    isExpanded ? 'text-xs' : 'text-[11.5px]'
                                  }`}
                                >
                                  {dayMetaText}
                                </span>
                              )}
                            </div>
                          )}
                          {showSecondLine && (
                            <div
                              className={`opacity-80 tabular-nums leading-tight ${
                                isSplitCol
                                  ? `font-sans tracking-tight ${subtitleClampClass}`
                                  : `font-mono ${subtitleClampClass}`
                              } ${isCompleted ? 'line-through' : ''} ${
                                isDayView
                                  ? isExpanded
                                    ? 'text-xs'
                                    : 'text-[11.5px]'
                                  : isSplitCol
                                  ? isExpanded
                                    ? 'text-[10px]'
                                    : 'text-[9.5px]'
                                  : isExpanded
                                  ? 'text-[11px]'
                                  : 'text-[10.5px]'
                              }`}
                            >
                              {isSplitCol && dayMetaText.includes('–') ? (
                                <>
                                  {dayMetaText.slice(0, dayMetaText.indexOf('–') + 1)}
                                  <wbr />
                                  {dayMetaText.slice(dayMetaText.indexOf('–') + 1)}
                                </>
                              ) : (
                                dayMetaText
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            </div>
          </div>
        </div>
      )}

      {/* Quiet Symbol Key — important symbols first, neutral shapes (blocks carry Subject colors, Exams stay crimson) */}
      <div
        aria-label="Color and symbol key"
        className="flex flex-wrap items-center gap-x-3.5 sm:gap-x-4 gap-y-1.5 text-[11.5px] text-[#52525B] dark:text-[#A1A1AA] pt-0.5 shrink-0"
      >
        <span className="inline-flex items-center gap-1 font-medium text-[#18181B] dark:text-[#F4F4F5]">
          <GraduationCap className="w-3.5 h-3.5 text-[#B42323]" strokeWidth={2.2} aria-hidden="true" />
          <span>Exam</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <FinishFlagIcon className="w-3 h-3 text-[#3F3F46] dark:text-[#D4D4D8]" />
          <span>Submission</span>
        </span>
        {hasTimetableEvents ? (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-[2px] bg-[#3F3F46] dark:bg-[#D4D4D8]" aria-hidden="true" />
              <span>Lecture</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <svg viewBox="0 0 12 12" className="w-2.5 h-2.5 text-[#3F3F46] dark:text-[#D4D4D8]" aria-hidden="true">
                <path
                  d="M6 1.75L10.75 10H1.25L6 1.75Z"
                  fill="currentColor"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Tutorial</span>
            </span>
          </>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-[2px] bg-[#3F3F46] dark:bg-[#D4D4D8]" aria-hidden="true" />
            <span>Class</span>
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <BookOpen className="w-3 h-3 text-[#52525B] dark:text-[#A1A1AA]" strokeWidth={2.2} aria-hidden="true" />
          <span>Study</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <PenLine className="w-3 h-3 text-[#52525B] dark:text-[#A1A1AA]" strokeWidth={2.2} aria-hidden="true" />
          <span>Work</span>
        </span>

        <span
          className="hidden sm:inline-block h-3 w-px bg-[#E4E4E7] dark:bg-[#2C3242]"
          aria-hidden="true"
        />

        {hasTimetableEvents && visibleSymbolKinds.has('lectorial') && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rotate-45 rounded-[1px] bg-[#52525B] dark:bg-[#A1A1AA]" aria-hidden="true" />
            <span>Lectorial</span>
          </span>
        )}
        {hasTimetableEvents && visibleSymbolKinds.has('exam_review') && (
          <span className="inline-flex items-center gap-1">
            <Eye className="w-3 h-3 text-[#52525B] dark:text-[#A1A1AA]" strokeWidth={2.2} aria-hidden="true" />
            <span>Exam Review</span>
          </span>
        )}
        {hasTimetableEvents && visibleSymbolKinds.has('qa_other') && (
          <span className="inline-flex items-center gap-1">
            <HelpCircle className="w-3 h-3 text-[#52525B] dark:text-[#A1A1AA]" strokeWidth={2.2} aria-hidden="true" />
            <span>Q&amp;A</span>
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span
            className="w-2 h-2 rounded-full border-[1.5px] border-[#64748B] dark:border-[#94A3B8]"
            aria-hidden="true"
          />
          <span>General</span>
        </span>
      </div>

      {/* Event Detail Popover */}
      {selectedEvent && (() => {
        const selDisplay = resolveEventDisplay(selectedEvent, modules, calendarTasks);
        const isSelCompleted = isCalendarEventCompleted(
          selectedEvent,
          calendarTasks,
          submissionAssignments,
          taskHistory
        );
        const selPalette = getEventPalette(
          selectedEvent.colorId,
          isStudyOrWorkSymbol(selDisplay.symbolKind)
        );
        return (
        <div
          key={selectedEvent.id}
          role="dialog"
          aria-label="Event details"
          className="cadence-popover-in absolute inset-x-4 bottom-4 z-30 bg-white dark:bg-[#191D26] border border-[#E4E4E7] dark:border-[#2C3242] rounded-xl shadow-lg p-4 space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-start gap-2">
                {renderEventSymbol(selDisplay.symbolKind, selPalette.swatch, 'md')}
                <h3
                  className={`text-sm font-semibold text-[#18181B] dark:text-[#F4F4F5] leading-snug break-words ${
                    isSelCompleted ? 'line-through opacity-70' : ''
                  }`}
                >
                  {selDisplay.displayTitle}
                </h3>
              </div>
              <p className="text-xs font-mono text-[#52525B] dark:text-[#A1A1AA] tabular-nums mt-0.5 pl-[18px]">
                {formatEventTimeRange(selectedEvent)}
              </p>
              {selDisplay.metaLabel && (
                <p className="text-xs text-[#71717A] dark:text-[#9CA3AF] mt-1 pl-[18px] leading-snug break-words">
                  {selDisplay.metaLabel}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSelectedEvent(null)}
              aria-label="Close event details"
              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:bg-[#F4F4F5] dark:hover:bg-[#232836] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {(selectedEvent.location || selDisplay.cleanDescription) && (
            <div className="space-y-1 text-xs text-[#3F3F46] dark:text-[#D4D4D8] pl-[18px]">
              {selectedEvent.location && (
                <div className="flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span>{selectedEvent.location}</span>
                </div>
              )}
              {selDisplay.cleanDescription && (
                <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] line-clamp-3 whitespace-pre-line">
                  {selDisplay.cleanDescription}
                </p>
              )}
            </div>
          )}

          {eventRescheduleDraft ? (
            <form
              data-testid="event-reschedule-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (!onRescheduleEvent) return;
                if (!/^\d{4}-\d{2}-\d{2}$/.test(eventRescheduleDraft.date)) {
                  setEventRescheduleDraft((prev) =>
                    prev ? { ...prev, error: 'Pick a valid date.' } : prev
                  );
                  return;
                }
                if (!eventRescheduleDraft.isReminder) {
                  if (!eventRescheduleDraft.startTime || !eventRescheduleDraft.endTime) {
                    setEventRescheduleDraft((prev) =>
                      prev ? { ...prev, error: 'Set a start and end time.' } : prev
                    );
                    return;
                  }
                  if (eventRescheduleDraft.endTime <= eventRescheduleDraft.startTime) {
                    setEventRescheduleDraft((prev) =>
                      prev ? { ...prev, error: 'End time must be after start time.' } : prev
                    );
                    return;
                  }
                }
                const targetEv = selectedEvent;
                const payload = eventRescheduleDraft;
                setEventRescheduleDraft(null);
                setSelectedEvent(null);
                onRescheduleEvent(targetEv, {
                  date: payload.date,
                  startTime: payload.isReminder ? undefined : payload.startTime,
                  endTime: payload.isReminder ? undefined : payload.endTime,
                  isAllDay: false,
                  isReminder: payload.isReminder,
                });
              }}
              className="space-y-2.5 pt-2 border-t border-[#F0F0EE] dark:border-[#272C3A]"
            >
              {onStartPlacement && (
                <button
                  type="button"
                  data-testid="event-drag-reschedule-btn"
                  onClick={() => {
                    const ev = selectedEvent;
                    setEventRescheduleDraft(null);
                    setSelectedEvent(null);
                    onStartPlacement(
                      buildEventReschedulePlacementDraft(ev, modules, calendarTasks)
                    );
                  }}
                  className="w-full h-8 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-medium text-[#3F5E78] dark:text-[#8FB4D4] bg-[#F3F6F9] dark:bg-[#161E29] border border-[#D4DCE4] dark:border-[#2E3A4C] rounded-lg hover:bg-[#E9EFF4] dark:hover:bg-[#1E2938] transition-colors cursor-pointer"
                >
                  <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                  <span>Drag on calendar instead</span>
                </button>
              )}

              <div className="space-y-2">
                <input
                  type="date"
                  aria-label="Reschedule date"
                  data-testid="event-reschedule-date"
                  value={eventRescheduleDraft.date}
                  onChange={(e) =>
                    setEventRescheduleDraft((prev) =>
                      prev ? { ...prev, date: e.target.value, error: null } : prev
                    )
                  }
                  className="w-full h-9 sm:h-8 px-2.5 text-[16px] sm:text-xs font-mono tabular-nums rounded-md border border-[#E4E4E7] dark:border-[#303647] bg-[#FAFAFA] dark:bg-[#0E1117] text-[#18181B] dark:text-[#F4F4F5] focus:outline-none focus:border-[#3F5E78]"
                />

                {!eventRescheduleDraft.isReminder && (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="time"
                      aria-label="Reschedule start time"
                      data-testid="event-reschedule-start"
                      value={eventRescheduleDraft.startTime}
                      onChange={(e) =>
                        setEventRescheduleDraft((prev) =>
                          prev ? { ...prev, startTime: e.target.value, error: null } : prev
                        )
                      }
                      className="w-full h-9 sm:h-8 px-2.5 text-[16px] sm:text-xs font-mono tabular-nums rounded-md border border-[#E4E4E7] dark:border-[#303647] bg-[#FAFAFA] dark:bg-[#0E1117] text-[#18181B] dark:text-[#F4F4F5] focus:outline-none focus:border-[#3F5E78]"
                    />
                    <input
                      type="time"
                      aria-label="Reschedule end time"
                      data-testid="event-reschedule-end"
                      value={eventRescheduleDraft.endTime}
                      onChange={(e) =>
                        setEventRescheduleDraft((prev) =>
                          prev ? { ...prev, endTime: e.target.value, error: null } : prev
                        )
                      }
                      className="w-full h-9 sm:h-8 px-2.5 text-[16px] sm:text-xs font-mono tabular-nums rounded-md border border-[#E4E4E7] dark:border-[#303647] bg-[#FAFAFA] dark:bg-[#0E1117] text-[#18181B] dark:text-[#F4F4F5] focus:outline-none focus:border-[#3F5E78]"
                    />
                  </div>
                )}

                {eventRescheduleDraft.error && (
                  <p role="alert" className="text-[11px] font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
                    {eventRescheduleDraft.error}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setEventRescheduleDraft(null)}
                  className="h-8 sm:h-7 px-2.5 text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] rounded-md hover:bg-[#F4F4F5] dark:hover:bg-[#232836] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="event-reschedule-save-btn"
                  className="h-8 sm:h-7 px-3 text-xs font-medium text-white bg-[#18181B] dark:bg-[#3F5E78] rounded-md hover:opacity-90 cursor-pointer"
                >
                  Save
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F0F0EE] dark:border-[#272C3A]">
              <div className="flex items-center gap-2 flex-wrap">
                {selectedEvent.hangoutLink && (
                  <a
                    href={selectedEvent.hangoutLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-7 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-white bg-[#18181B] dark:bg-[#3F5E78] rounded-md hover:opacity-90"
                  >
                    <Video className="w-3.5 h-3.5" />
                    <span>Join Meet</span>
                  </a>
                )}
                {selectedEvent.htmlLink && (
                  <a
                    href={selectedEvent.htmlLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-7 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-[#3F3F46] dark:text-[#E4E4E7] border border-[#E4E4E7] dark:border-[#303647] rounded-md hover:bg-[#F7F7F6] dark:hover:bg-[#232836]"
                  >
                    <span>Google Calendar</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {isEditableCalendarEvent(selectedEvent) && onRescheduleEvent && (
                  <button
                    type="button"
                    data-testid="event-reschedule-btn"
                    onClick={() => {
                      const s = new Date(selectedEvent.start);
                      const endDt = new Date(selectedEvent.end);
                      const dateKey = toLocalDateKey(selectedEvent.start);
                      const startMin = Number.isNaN(s.getTime())
                        ? 9 * 60
                        : s.getHours() * 60 + s.getMinutes();
                      const endMin =
                        Number.isNaN(endDt.getTime()) || endDt.getTime() <= s.getTime()
                          ? Math.min(GRID_END_MIN - 1, startMin + 60)
                          : endDt.getHours() * 60 + endDt.getMinutes();
                      setEventRescheduleDraft({
                        date: dateKey,
                        startTime: minutesToHHMM(startMin),
                        endTime: minutesToHHMM(endMin),
                        isReminder: Boolean(selectedEvent.isReminder),
                        error: null,
                      });
                    }}
                    className="h-7 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-[#3F3F46] dark:text-[#E4E4E7] border border-[#E4E4E7] dark:border-[#303647] rounded-md hover:bg-[#F7F7F6] dark:hover:bg-[#232836] cursor-pointer"
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                    <span>Reschedule</span>
                  </button>
                )}
              </div>

              {isEditableCalendarEvent(selectedEvent) && (
                <button
                  type="button"
                  onClick={() => {
                    const ev = selectedEvent;
                    setSelectedEvent(null);
                    onRequestDeleteEvent(ev);
                  }}
                  className="h-7 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-[#B91C1C] dark:text-[#F87171] border border-[#FECACA] dark:border-[#7F1D1D] rounded-md hover:bg-[#FEF2F2] dark:hover:bg-[#7F1D1D]/30 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              )}
            </div>
          )}
        </div>
        );
      })()}
    </section>
  );

  const hoverPreviewNode =
    hoveredPreview && !selectedEvent && typeof document !== 'undefined'
      ? (() => {
          const ev = hoveredPreview.event;
          const evDisplay = resolveEventDisplay(ev, modules, calendarTasks);
          const isHoverCompleted = isCalendarEventCompleted(
            ev,
            calendarTasks,
            submissionAssignments,
            taskHistory
          );
          const posStyle = getHoverCardStyle(hoveredPreview.rect);
          const palette = getEventPalette(
            ev.colorId,
            isStudyOrWorkSymbol(evDisplay.symbolKind)
          );
          return createPortal(
            <div
              key={ev.id}
              role="tooltip"
              data-testid="calendar-hover-preview"
              style={posStyle}
              className="cadence-tooltip-in pointer-events-none fixed z-[60] w-[296px] max-w-[calc(100vw-24px)] rounded-xl border border-[#E4E4E7] dark:border-[#2C3242] bg-white/98 dark:bg-[#191D26]/98 shadow-xl p-3 space-y-1.5 backdrop-blur-xs"
            >
              <div className="flex items-start gap-2">
                {renderEventSymbol(evDisplay.symbolKind, palette.swatch, 'md')}
                <p
                  className={`text-[12.5px] font-semibold text-[#18181B] dark:text-[#F4F4F5] leading-snug break-words ${
                    isHoverCompleted ? 'line-through opacity-70' : ''
                  }`}
                >
                  {evDisplay.displayTitle}
                </p>
              </div>
              <p className="text-[11px] font-mono text-[#52525B] dark:text-[#A1A1AA] tabular-nums pl-[18px]">
                {formatEventTimeRange(ev)}
              </p>
              {evDisplay.metaLabel && (
                <p className="pl-[18px] text-[11.5px] text-[#71717A] dark:text-[#9CA3AF] leading-snug break-words">
                  {evDisplay.metaLabel}
                </p>
              )}
              {ev.location && (
                <div className="flex items-center gap-1.5 pl-[18px] text-[11px] text-[#3F3F46] dark:text-[#D4D4D8]">
                  <MapPin className="w-3 h-3 shrink-0 opacity-70" />
                  <span className="truncate">{ev.location}</span>
                </div>
              )}
              {evDisplay.cleanDescription && (
                <p className="pl-[18px] text-[11px] text-[#71717A] dark:text-[#9CA3AF] line-clamp-3 leading-snug whitespace-pre-line">
                  {evDisplay.cleanDescription}
                </p>
              )}
            </div>,
            document.body
          );
        })()
      : null;

  const quickPopoverNode =
    pinnedDraft && pinnedDraftClass && typeof document !== 'undefined'
      ? (() => {
          const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;
          const isStudy = pinnedDraftClass.isStudy;
          const activeWorkType = pinnedDraftClass.workType ?? 'study';
          const colorId = pinnedDraftClass.colorId;
          const palette = getEventPalette(colorId, isStudy);
          const headerSymbolKind: EventSymbolKind = isStudy
            ? activeWorkType === 'assignment'
              ? 'work'
              : 'study'
            : 'general';
          const durationMin = Math.max(SNAP_MINUTES, pinnedDraft.endMin - pinnedDraft.startMin);
          const isDraggingPinned = Boolean(activeInteraction);

          let desktopStyle: React.CSSProperties | undefined;
          if (!isMobile) {
            if (!popoverRect) {
              desktopStyle = { top: -9999, left: -9999, opacity: 0, pointerEvents: 'none' };
            } else {
              const popW = 316;
              const popH = popoverRef.current?.offsetHeight || (isStudy ? 316 : 280);
              const vw = window.innerWidth;
              const vh = window.innerHeight;
              const margin = 12;
              const gap = 12;
              let left: number;
              if (popoverRect.right + gap + popW <= vw - margin) {
                left = popoverRect.right + gap;
              } else if (popoverRect.left - gap - popW >= margin) {
                left = popoverRect.left - gap - popW;
              } else {
                left = Math.max(
                  margin,
                  Math.min(vw - popW - margin, popoverRect.left + popoverRect.width / 2 - popW / 2)
                );
              }
              const top = Math.max(
                margin,
                Math.min(vh - popH - margin, popoverRect.top - 12)
              );
              desktopStyle = { top: `${top}px`, left: `${left}px` };
            }
          }

          const handleDateChange = (nextDate: string) => {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) return;
            setPinnedDraft((prev) => (prev ? { ...prev, dateKey: nextDate } : prev));
            const isVisible = visibleDays.some((d) => toLocalDateKey(d) === nextDate);
            if (!isVisible) {
              const [y, m, d] = nextDate.split('-').map(Number);
              setAnchorDate(new Date(y, m - 1, d, 12, 0, 0));
            }
          };

          const handleStartTimeChange = (value: string) => {
            const parsed = hhmmToMinutes(value);
            if (parsed === null) return;
            setPinnedDraft((prev) => {
              if (!prev) return prev;
              const duration = Math.max(SNAP_MINUTES, prev.endMin - prev.startMin);
              const nextStart = Math.max(
                GRID_START_MIN,
                Math.min(GRID_END_MIN - SNAP_MINUTES, parsed)
              );
              const nextEnd =
                nextStart >= prev.endMin
                  ? Math.min(GRID_END_MIN, nextStart + duration)
                  : prev.endMin;
              return { ...prev, startMin: nextStart, endMin: nextEnd };
            });
          };

          const handleEndTimeChange = (value: string) => {
            const parsed = hhmmToMinutes(value);
            if (parsed === null) return;
            setPinnedDraft((prev) => {
              if (!prev) return prev;
              const nextEnd = Math.max(
                GRID_START_MIN + SNAP_MINUTES,
                Math.min(GRID_END_MIN, parsed)
              );
              const nextStart =
                nextEnd <= prev.startMin
                  ? Math.max(GRID_START_MIN, nextEnd - SNAP_MINUTES)
                  : prev.startMin;
              return { ...prev, startMin: nextStart, endMin: nextEnd };
            });
          };

          const handleSelectCategory = (nextCategory: ChecklistCategory) => {
            setPinnedDraft((prev) =>
              prev
                ? {
                    ...prev,
                    category: nextCategory,
                    subjectId: nextCategory === 'daily_life' ? undefined : prev.subjectId,
                    includeTask: isExistingTaskLockedContext(prev.lockedContext)
                      ? false
                      : true,
                  }
                : prev
            );
          };

          const handleSelectWorkType = (nextWorkType: 'study' | 'assignment') => {
            setPinnedDraft((prev) =>
              prev
                ? {
                    ...prev,
                    category: 'study_uni',
                    workType: nextWorkType,
                    workTypeLocked: true,
                    includeTask: isExistingTaskLockedContext(prev.lockedContext)
                      ? false
                      : true,
                  }
                : prev
            );
          };

          const handleSelectSubject = (nextSubjectIdRaw: string) => {
            setPinnedDraft((prev) =>
              prev
                ? {
                    ...prev,
                    category: 'study_uni',
                    subjectId: nextSubjectIdRaw || undefined,
                    includeTask: isExistingTaskLockedContext(prev.lockedContext)
                      ? false
                      : true,
                  }
                : prev
            );
          };

          return createPortal(
            <div
              ref={popoverRef}
              role="dialog"
              aria-modal="false"
              aria-label="New calendar block"
              data-testid="calendar-quick-popover"
              style={desktopStyle}
              className={
                isMobile
                  ? `cadence-sheet-in fixed inset-x-0 bottom-0 z-[70] rounded-t-2xl border-t border-[#E4E4E7] dark:border-[#2C3242] bg-white dark:bg-[#191D26] shadow-[0_-12px_36px_rgba(0,0,0,0.16)] px-4 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3 transition-opacity duration-150 ${
                      isDraggingPinned ? 'opacity-40 pointer-events-none' : 'opacity-100'
                    }`
                  : `cadence-tooltip-in fixed z-[70] w-[316px] max-w-[calc(100vw-24px)] rounded-xl border border-[#E4E4E7] dark:border-[#2C3242] bg-white dark:bg-[#191D26] shadow-2xl p-3.5 space-y-3 transition-opacity duration-150 ${
                      isDraggingPinned ? 'opacity-40 pointer-events-none' : 'opacity-100'
                    }`
              }
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveQuickDraft();
                }}
                className="space-y-3"
              >
                <div className="flex items-center gap-2">
                  <div className="shrink-0 flex items-center">
                    {renderEventSymbol(headerSymbolKind, palette.swatch, 'md')}
                  </div>
                  <input
                    ref={titleInputRef}
                    type="text"
                    value={pinnedDraft.title}
                    onChange={(e) => {
                      const nextTitle = e.target.value;
                      setPinnedDraft((prev) =>
                        prev ? { ...prev, title: nextTitle } : prev
                      );
                    }}
                    placeholder={isStudy ? 'Study or work session...' : 'Add title'}
                    aria-label="Event title"
                    className="flex-1 min-w-0 bg-transparent border-b border-[#E4E4E7] dark:border-[#303647] focus:border-[#3F5E78] dark:focus:border-[#8FB4D4] pb-1 text-[16px] sm:text-[14px] font-medium text-[#18181B] dark:text-[#F4F4F5] placeholder:text-[#A1A1AA] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setPinnedDraft(null)}
                    aria-label="Cancel draft"
                    className="h-7 w-7 inline-flex items-center justify-center rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:bg-[#F4F4F5] dark:hover:bg-[#232836] cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Fundamental Category Switcher: Study & Work vs Daily Uni Life */}
                <div
                  role="radiogroup"
                  aria-label="Category"
                  className="grid grid-cols-2 gap-1 p-0.5 bg-[#F4F4F3] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg"
                >
                  {(
                    [
                      { id: 'study_uni', label: 'Study & Work' },
                      { id: 'daily_life', label: 'Daily Uni Life' },
                    ] as const
                  ).map((opt) => {
                    const selected = pinnedDraftClass.category === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        data-testid={`quick-category-${opt.id}`}
                        onClick={() => handleSelectCategory(opt.id)}
                        className={`h-8 sm:h-7 px-2 text-xs sm:text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          selected
                            ? 'bg-white dark:bg-[#1E222D] text-[#18181B] dark:text-[#F4F4F5] shadow-xs'
                            : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {isStudy && (
                  <div className="space-y-2">
                    <div
                      role="radiogroup"
                      aria-label="Study block symbol"
                      className="grid grid-cols-2 gap-1 p-0.5 bg-[#F4F4F3] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg"
                    >
                      {(
                        [
                          { value: 'study', label: 'Study' },
                          { value: 'assignment', label: 'Work' },
                        ] as const
                      ).map((opt) => {
                        const selected = activeWorkType === opt.value;
                        const optHex = getSubjectWorkHex(
                          opt.value,
                          pinnedDraftClass.matchedSubject,
                          pinnedDraftClass.matchedModule
                        );
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            data-testid={`quick-symbol-${opt.value}`}
                            onClick={() => handleSelectWorkType(opt.value)}
                            className={`h-7 sm:h-6 inline-flex items-center justify-center gap-1 px-1.5 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                              selected
                                ? 'bg-white dark:bg-[#1E222D] text-[#18181B] dark:text-[#F4F4F5] shadow-xs'
                                : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                            }`}
                          >
                            <WorkTypeIcon
                              workType={opt.value}
                              color={optHex}
                              className="w-3 h-3 shrink-0"
                            />
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {moduleSubjects.length > 0 && (
                      <select
                        aria-label="Subject"
                        data-testid="quick-subject-select"
                        value={pinnedDraft.subjectId ?? ''}
                        onChange={(e) => handleSelectSubject(e.target.value)}
                        className="w-full h-8 px-2 text-[16px] sm:text-xs text-[#18181B] dark:text-[#F4F4F5] bg-[#FAFAFA] dark:bg-[#13161E] border border-[#E4E4E7] dark:border-[#303647] rounded-md focus:outline-none focus:border-[#3F5E78] dark:focus:border-[#8FB4D4]"
                      >
                        <option value="">
                          {pinnedDraftClass.matchedSubject && !pinnedDraft.subjectId
                            ? `Auto · ${formatSubjectDisplayLabel(pinnedDraftClass.matchedSubject).primary}`
                            : 'Auto-detect subject'}
                        </option>
                        {moduleSubjects.map((sub) => {
                          const label = formatSubjectDisplayLabel(sub);
                          return (
                            <option key={sub.id} value={sub.id}>
                              {label.secondary
                                ? `${label.primary} · ${label.secondary}`
                                : label.primary}
                            </option>
                          );
                        })}
                      </select>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={pinnedDraft.dateKey}
                      onChange={(e) => handleDateChange(e.target.value)}
                      aria-label="Date"
                      className="flex-1 min-w-0 h-8 px-2 text-[16px] sm:text-xs font-mono tabular-nums rounded-md border border-[#E4E4E7] dark:border-[#303647] bg-[#FAFAFA] dark:bg-[#13161E] text-[#18181B] dark:text-[#F4F4F5] focus:outline-none focus:border-[#3F5E78] dark:focus:border-[#8FB4D4]"
                    />
                    <span className="text-[11px] font-mono tabular-nums text-[#71717A] dark:text-[#9CA3AF] shrink-0">
                      {formatDragDuration(durationMin)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="time"
                      value={minutesToHHMM(pinnedDraft.startMin)}
                      onChange={(e) => handleStartTimeChange(e.target.value)}
                      aria-label="Start time"
                      className="flex-1 min-w-0 h-8 px-2 text-[16px] sm:text-xs font-mono tabular-nums rounded-md border border-[#E4E4E7] dark:border-[#303647] bg-[#FAFAFA] dark:bg-[#13161E] text-[#18181B] dark:text-[#F4F4F5] focus:outline-none focus:border-[#3F5E78] dark:focus:border-[#8FB4D4]"
                    />
                    <span className="text-xs text-[#71717A] dark:text-[#9CA3AF] select-none">
                      –
                    </span>
                    <input
                      type="time"
                      value={minutesToHHMM(pinnedDraft.endMin)}
                      onChange={(e) => handleEndTimeChange(e.target.value)}
                      aria-label="End time"
                      className="flex-1 min-w-0 h-8 px-2 text-[16px] sm:text-xs font-mono tabular-nums rounded-md border border-[#E4E4E7] dark:border-[#303647] bg-[#FAFAFA] dark:bg-[#13161E] text-[#18181B] dark:text-[#F4F4F5] focus:outline-none focus:border-[#3F5E78] dark:focus:border-[#8FB4D4]"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F0F0EE] dark:border-[#272C3A]">
                  <button
                    type="button"
                    onClick={handleExpandToMoreOptions}
                    className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] cursor-pointer"
                  >
                    More options
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPinnedDraft(null)}
                      className="h-7 px-2.5 text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] rounded-md hover:bg-[#F4F4F5] dark:hover:bg-[#232836] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      ref={saveButtonRef}
                      type="submit"
                      data-testid="quick-save-btn"
                      className="h-7 px-3 text-xs font-medium text-white bg-[#18181B] dark:bg-[#3F5E78] rounded-md hover:opacity-90 cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </div>
              </form>
            </div>,
            document.body
          );
        })()
      : null;

  if (isExpanded && typeof document !== 'undefined') {
    return (
      <>
        {createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Expanded Google Calendar"
            data-testid="calendar-expanded-overlay"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                clearHoverPreview();
                setPinnedDraft(null);
                setIsExpanded(false);
              }
            }}
            className="cadence-backdrop-in fixed inset-0 z-40 bg-[#18181B]/35 dark:bg-black/65 backdrop-blur-[1.5px] p-0 sm:p-6 lg:p-8 flex items-center justify-center"
          >
            {calendarCard}
          </div>,
          document.body
        )}
        {hoverPreviewNode}
        {quickPopoverNode}
      </>
    );
  }

  return (
    <>
      {calendarCard}
      {hoverPreviewNode}
      {quickPopoverNode}
    </>
  );
}
