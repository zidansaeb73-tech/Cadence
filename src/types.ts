export type ChecklistCategory = 'daily_life' | 'study_uni';

export type StudyWorkType = 'study' | 'assignment' | 'submission' | 'test';

export type RecurrenceFrequency = 'none' | 'daily' | 'weekly' | 'biweekly' | 'monthly';

export type NavSection = 'overview' | 'canvas';

export interface AcademicSubject {
  id: string;
  code: string;
  name: string;
  ecs: number;
  colorId: string; // Google Calendar colorId '1'..'11'
  linkGroup?: string; // Shared key when subjects are linked (fail one -> fail all, combined ECs)
}

export interface AcademicModule {
  id: string;
  name: string;
  targetEcs: number;
  colorId: string;
  subjects: AcademicSubject[];
}

export interface CalendarEventItem {
  id: string;
  title: string;
  start: string; // ISO string or YYYY-MM-DD
  end: string; // ISO string or YYYY-MM-DD
  isAllDay: boolean;
  isReminder?: boolean;
  location?: string;
  description?: string;
  colorId?: string;
  subjectId?: string;
  subjectLabel?: string;
  workType?: StudyWorkType;
  completed?: boolean;
  linkedTaskId?: string;
  recurrenceRule?: string; // e.g. "RRULE:FREQ=WEEKLY;BYDAY=TU"
  recurrenceSummary?: string;
  isRecurringInstance?: boolean;
  source: 'google' | 'preview';
  calendarId?: string;
  calendarName?: string;
  isReadOnlyCalendar?: boolean;
  htmlLink?: string;
  hangoutLink?: string;
}

export interface TodoTaskItem {
  id: string;
  title: string;
  notes?: string;
  due?: string; // ISO date string
  completed: boolean;
  completedAt?: string; // ISO timestamp when checked off
  category: ChecklistCategory;
  workType?: StudyWorkType;
  subjectId?: string;
  calendarEventId?: string;
  taskListId?: string;
  source: 'google' | 'preview';
  updatedAt: string;
}

export interface TaskHistoryEntry {
  id: string;
  title: string;
  category: ChecklistCategory;
  workType?: StudyWorkType;
  subjectId?: string;
  notes?: string;
  due?: string; // Scheduled ISO due date ('' when explicitly unscheduled; undefined for legacy entries)
  completedAt: string;
}

export interface MindsetLogEntry {
  date: string; // YYYY-MM-DD local date key
  energy: number; // 1..10
  focus: number; // 1..10
  motivation: number; // 1..10
  updatedAt: string;
}

export interface HabitItem {
  id: string;
  name: string;
  days: number[]; // Weekday indices 0 (Sun) .. 6 (Sat)
}

export type HabitLogsMap = Record<string, string[]>; // dateKey YYYY-MM-DD -> completed habit IDs

export type HabitScheduleOverrides = Record<string, boolean>; // `${habitId}|${dateKey}` -> explicitly scheduled/unscheduled

export interface CanvasAssignmentItem {
  id: string;
  courseId: string;
  courseName: string;
  courseCode: string;
  title: string;
  dueAt: string | null;
  pointsPossible: number | null;
  htmlUrl?: string;
  rawDescription: string | null;
  plainDescription: string;
  hasDescription: boolean;
  submitted?: boolean;
  submittedAt?: string;
  personalNote?: string;
  source: 'canvas' | 'preview';
}

export interface ExamItem {
  id: string;
  courseCode: string;
  courseName: string;
  title: string;
  dateTime: string; // ISO string or YYYY-MM-DDTHH:mm
  location?: string;
  isRetake: boolean;
  subjectId?: string;
  source: 'canvas' | 'manual' | 'calendar' | 'preview';
}

export interface PendingConfirmation {
  type:
    | 'create_combined'
    | 'create_calendar_event'
    | 'delete_calendar_event'
    | 'create_task'
    | 'toggle_task'
    | 'delete_task';
  title: string;
  description: string;
  confirmLabel: string;
  isDestructive?: boolean;
  lockedContext?:
    | 'assignment'
    | 'exam_prep'
    | 'study_task'
    | 'daily_task'
    | 'general';
  isMoreOptions?: boolean;
  hideDragOption?: boolean;
  allowNoTiming?: boolean;
  includeCalendar?: boolean;
  includeTask?: boolean;
  calendarDraft?: {
    title: string;
    date: string; // YYYY-MM-DD
    startTime: string; // HH:mm
    endTime: string; // HH:mm
    isAllDay: boolean;
    isReminder?: boolean;
    location: string;
    description: string;
    recurrenceFrequency: RecurrenceFrequency;
    recurrenceRule?: string;
    colorId?: string;
    workType?: StudyWorkType;
    subjectId?: string;
    linkedTaskId?: string;
  };
  taskDraft?: {
    title: string;
    notes: string;
    dueDate: string;
    category: ChecklistCategory;
    workType?: StudyWorkType;
    subjectId?: string;
  };
  targetEvent?: CalendarEventItem;
  targetTask?: TodoTaskItem;
  rescheduleEventId?: string;
  rescheduleTaskId?: string;
}
