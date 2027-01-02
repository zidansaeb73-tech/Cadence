import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CalendarOverview,
  type CalendarNewEventPrefill,
  type ExternalDraftPreview,
  type QuickCalendarBlockDraft,
} from './components/CalendarOverview';
import { CanvasAssignments } from './components/CanvasAssignments';
import type { IngestSummary } from './components/CanvasImportPage';
import { DualChecklists } from './components/DualChecklists';
import { HabitTrackerCard } from './components/HabitTrackerCard';
import { MindsetTrackerCard } from './components/MindsetTrackerCard';
import { OverallProgressCard } from './components/OverallProgressCard';
import { TopBar } from './components/TopBar';
import { createDefaultHabits } from './data/defaultHabits';
import type { CloudProfileMeta } from './services/cloudSync';
import {
  readCachedUserHint,
  readStoredAccessTokenSync,
  TOKEN_STORAGE_KEY,
  type CachedUserHint,
} from './services/localAuthCache';
import {
  clearGoogleCalendarListCache,
  createGoogleCalendarEvent,
  createGoogleTask,
  deleteGoogleCalendarEvent,
  deleteGoogleTask,
  ensureDualGoogleTaskLists,
  fetchGoogleCalendarEvents,
  fetchGoogleTasks,
  GoogleApiAuthError,
  toggleGoogleTask,
  updateGoogleCalendarEventSchedule,
  updateGoogleTaskDue,
} from './services/googleWorkspace';
import type {
  AcademicModule,
  CalendarEventItem,
  CanvasAssignmentItem,
  ChecklistCategory,
  ExamItem,
  HabitItem,
  HabitLogsMap,
  HabitScheduleOverrides,
  MindsetLogEntry,
  NavSection,
  PendingConfirmation,
  TaskHistoryEntry,
  TodoTaskItem,
} from './types';
import {
  autoColorizeCalendarEvents,
  buildAutonomousPlan,
  buildHabitDateToggleWithAutoSync,
  buildHabitWeekdayToggleUpdate,
  buildHistoryReschedulePlacementDraft,
  buildTaskReschedulePlacementDraft,
  buildUpcomingAssignmentScheduleDraft,
  buildUpcomingExamScheduleDraft,
  computeWeeklyProgress,
  ensureDistinctSubjectColors,
  filterOutModuleCalendarEvents,
  findPairedEventsForTask,
  findPairedTasksForCalendarEvent,
  findTasksMatchingAssignment,
  formatRRuleHuman,
  GENERAL_EVENT_COLOR_ID,
  getHabitScheduleOverrideKey,
  getOverdueReviewTasks,
  getWeekDates,
  hasMeaningfulDescription,
  matchSubjectInModules,
  mergeCalendarAndStoredExams,
  mergeRemoteEventsWithLocalMeta,
  mergeRemoteTasksWithLocalMeta,
  removeTaskIdsFromHistory,
  rescheduleCalendarEventSchedule,
  resolveDraftClassification,
  resolveStudyBlockColorId,
  sortAssignmentsByDue,
  sortExamsByDate,
  syncCompletedAssignmentsToHistory,
  syncCompletedTasksToHistory,
  toLocalDateKey,
  type CalendarEventScheduleUpdate,
  type PersistedTaskMeta,
  type UpcomingSchedulePlacementDraft,
} from './utils/schedule';
import { applyThemeToDocument, resolveInitialTheme } from './utils/theme';

const CanvasImportPage = lazy(() =>
  import('./components/CanvasImportPage').then((m) => ({ default: m.CanvasImportPage }))
);
const ConfirmActionModal = lazy(() =>
  import('./components/ConfirmActionModal').then((m) => ({ default: m.ConfirmActionModal }))
);
const HabitHistoryModal = lazy(() =>
  import('./components/HabitHistoryModal').then((m) => ({ default: m.HabitHistoryModal }))
);
const HabitScheduleModal = lazy(() =>
  import('./components/HabitScheduleModal').then((m) => ({ default: m.HabitScheduleModal }))
);
const MindsetHistoryModal = lazy(() =>
  import('./components/MindsetHistoryModal').then((m) => ({ default: m.MindsetHistoryModal }))
);
const MissedTasksModal = lazy(() =>
  import('./components/MissedTasksModal').then((m) => ({ default: m.MissedTasksModal }))
);
const ProgressHistoryModal = lazy(() =>
  import('./components/ProgressHistoryModal').then((m) => ({ default: m.ProgressHistoryModal }))
);
const TaskHistoryModal = lazy(() =>
  import('./components/TaskHistoryModal').then((m) => ({ default: m.TaskHistoryModal }))
);

let googleAuthModulePromise: Promise<typeof import('./services/googleAuth')> | null = null;
function loadGoogleAuth() {
  return (googleAuthModulePromise ??= import('./services/googleAuth'));
}

let cloudSyncModulePromise: Promise<typeof import('./services/cloudSync')> | null = null;
function loadCloudSync() {
  return (cloudSyncModulePromise ??= import('./services/cloudSync'));
}

function clearCachedAccessToken(): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem('cadence-gws-token-v3');
    } catch {
      // ignore storage errors
    }
  }
  void loadGoogleAuth().then((m) => m.clearCachedAccessToken());
}

async function getAccessToken(): Promise<string | null> {
  const fastToken = readStoredAccessTokenSync();
  if (fastToken) return fastToken;
  const mod = await loadGoogleAuth();
  return mod.getAccessToken();
}

async function getSilentAccessToken(
  excludeToken?: string | null
): Promise<string | null> {
  if (!excludeToken) {
    const fastToken = readStoredAccessTokenSync();
    if (fastToken) return fastToken;
  }
  const mod = await loadGoogleAuth();
  return mod.getOrRecheckAccessToken(excludeToken);
}

const STORAGE_KEYS = {
  theme: 'cadence-theme',
  modules: 'cadence-modules-v1',
  assignments: 'cadence-assignments-v1',
  exams: 'cadence-exams-v1',
  dismissedExams: 'cadence-dismissed-exams-v1',
  hasCustomImport: 'cadence-has-custom-import-v1',
  taskHistory: 'cadence-task-history-v1',
  progressResetAt: 'cadence-progress-reset-at-v1',
  mindsetLogs: 'cadence-mindset-logs-v1',
  habits: 'cadence-habits-v1',
  habitLogs: 'cadence-habit-logs-v1',
  habitsPausedSince: 'cadence-habits-paused-since-v1',
  habitPausedDates: 'cadence-habit-paused-dates-v1',
  habitScheduleOverrides: 'cadence-habit-schedule-overrides-v1',
  eventsCache: 'cadence-events-cache-v1',
  tasksCache: 'cadence-tasks-cache-v1',
  taskMeta: 'cadence-task-meta-v1',
  taskListIdsCache: 'cadence-tasklist-ids-v1',
} as const;

function getTodayDateString(): string {
  return toLocalDateKey(new Date());
}

function loadJsonFromStorage<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function useEffectAfterMount(effect: () => void, deps: unknown[]): void {
  const didMountRef = useRef(false);
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    effect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('overview');

  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(STORAGE_KEYS.theme);
    } catch {
      saved = null;
    }
    const systemPrefersDark =
      window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    return resolveInitialTheme(saved, systemPrefersDark);
  });

  useEffect(() => {
    const currentlyDark = document.documentElement.classList.contains('dark');
    if (currentlyDark !== isDark) {
      applyThemeToDocument(document, isDark);
    }
  }, [isDark]);

  useEffectAfterMount(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.theme, isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  // Google Workspace Auth + persisted Firebase Auth (with 0ms local hint so TopBar never flickers)
  const [cachedUserHint, setCachedUserHint] = useState<CachedUserHint | null>(() =>
    readCachedUserHint()
  );
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [needsAuth, setNeedsAuth] = useState(() => !readStoredAccessTokenSync());
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [isCloudReady, setIsCloudReady] = useState(false);
  const effectiveUser = user ?? cachedUserHint;

  // Calendar & Tasks state (cached locally for instant mobile/PWA resume; synced with Google Workspace)
  const [events, setEvents] = useState<CalendarEventItem[]>(() => {
    const saved = loadJsonFromStorage<CalendarEventItem[]>(STORAGE_KEYS.eventsCache);
    return Array.isArray(saved)
      ? saved.filter((ev) => ev.source === 'google' && !ev.id.startsWith('opt-'))
      : [];
  });
  const [isLoadingCalendar, setIsLoadingCalendar] = useState(false);
  const [tasks, setTasks] = useState<TodoTaskItem[]>(() => {
    const saved = loadJsonFromStorage<TodoTaskItem[]>(STORAGE_KEYS.tasksCache);
    return Array.isArray(saved)
      ? saved.filter((t) => t.source === 'google' && !t.id.startsWith('opt-'))
      : [];
  });
  const [taskListIds, setTaskListIds] = useState<Record<ChecklistCategory, string>>(() => {
    const saved = loadJsonFromStorage<Record<ChecklistCategory, string>>(
      STORAGE_KEYS.taskListIdsCache
    );
    if (saved?.daily_life && saved?.study_uni) {
      return saved;
    }
    return {
      daily_life: 'preview-daily',
      study_uni: 'preview-study',
    };
  });
  const taskListIdsRef = useRef(taskListIds);
  taskListIdsRef.current = taskListIds;
  const [isLoadingTasks, setIsLoadingTasks] = useState(false);

  const eventsRef = useRef(events);
  eventsRef.current = events;

  const taskMetaRef = useRef<Record<string, PersistedTaskMeta>>(
    (() => {
      const saved = loadJsonFromStorage<Record<string, PersistedTaskMeta>>(
        STORAGE_KEYS.taskMeta
      );
      return saved && typeof saved === 'object' ? saved : {};
    })()
  );

  const persistTaskMeta = useCallback(
    (taskId: string, patch: PersistedTaskMeta) => {
      if (!taskId || taskId.startsWith('opt-') || taskId.startsWith('preview-')) {
        return;
      }
      if (!patch.subjectId && !patch.workType && !patch.calendarEventId) {
        return;
      }
      const prev = taskMetaRef.current[taskId];
      const nextEntry: PersistedTaskMeta = {
        subjectId: patch.subjectId ?? prev?.subjectId,
        workType: patch.workType ?? prev?.workType,
        calendarEventId: patch.calendarEventId ?? prev?.calendarEventId,
      };
      if (
        prev &&
        prev.subjectId === nextEntry.subjectId &&
        prev.workType === nextEntry.workType &&
        prev.calendarEventId === nextEntry.calendarEventId
      ) {
        return;
      }
      taskMetaRef.current = {
        ...taskMetaRef.current,
        [taskId]: nextEntry,
      };
      try {
        window.localStorage.setItem(
          STORAGE_KEYS.taskMeta,
          JSON.stringify(taskMetaRef.current)
        );
      } catch {
        // ignore storage errors
      }
    },
    []
  );

  useEffectAfterMount(() => {
    try {
      const cacheable = events.filter(
        (ev) => ev.source === 'google' && !ev.id.startsWith('opt-')
      );
      window.localStorage.setItem(STORAGE_KEYS.eventsCache, JSON.stringify(cacheable));
    } catch {
      // ignore storage errors
    }
  }, [events]);

  useEffectAfterMount(() => {
    try {
      const cacheable = tasks.filter(
        (t) => t.source === 'google' && !t.id.startsWith('opt-')
      );
      window.localStorage.setItem(STORAGE_KEYS.tasksCache, JSON.stringify(cacheable));
      let metaChanged = false;
      const nextMeta = { ...taskMetaRef.current };
      for (const t of cacheable) {
        if (t.subjectId || t.workType || t.calendarEventId) {
          const prev = nextMeta[t.id];
          const updated: PersistedTaskMeta = {
            subjectId: t.subjectId ?? prev?.subjectId,
            workType: t.workType ?? prev?.workType,
            calendarEventId: t.calendarEventId ?? prev?.calendarEventId,
          };
          if (
            !prev ||
            prev.subjectId !== updated.subjectId ||
            prev.workType !== updated.workType ||
            prev.calendarEventId !== updated.calendarEventId
          ) {
            nextMeta[t.id] = updated;
            metaChanged = true;
          }
        }
      }
      if (metaChanged) {
        taskMetaRef.current = nextMeta;
        window.localStorage.setItem(STORAGE_KEYS.taskMeta, JSON.stringify(nextMeta));
      }
    } catch {
      // ignore storage errors
    }
  }, [tasks]);

  useEffectAfterMount(() => {
    try {
      if (
        !taskListIds.daily_life.startsWith('preview-') &&
        !taskListIds.study_uni.startsWith('preview-')
      ) {
        window.localStorage.setItem(
          STORAGE_KEYS.taskListIdsCache,
          JSON.stringify(taskListIds)
        );
      }
    } catch {
      // ignore storage errors
    }
  }, [taskListIds]);

  // Persisted manual Canvas state (modules, assignments, exams)
  const [hasCustomPastedCanvas, setHasCustomPastedCanvas] = useState<boolean>(() =>
    Boolean(loadJsonFromStorage<boolean>(STORAGE_KEYS.hasCustomImport))
  );

  const [modules, setModules] = useState<AcademicModule[]>(() => {
    const saved = loadJsonFromStorage<AcademicModule[]>(STORAGE_KEYS.modules);
    if (Array.isArray(saved)) {
      const isLegacyDefaultPreview =
        (saved.length === 2 &&
          saved[0]?.id === 'mod-1' &&
          saved[1]?.id === 'mod-2') ||
        (saved.length === 1 &&
          saved[0]?.id === 'mod-1' &&
          saved[0]?.subjects?.some((s) => s.id === 'sub-cs301'));
      if (!isLegacyDefaultPreview) {
        return ensureDistinctSubjectColors(saved);
      }
    }
    return [];
  });

  const [assignments, setAssignments] = useState<CanvasAssignmentItem[]>(() => {
    const saved = loadJsonFromStorage<CanvasAssignmentItem[]>(
      STORAGE_KEYS.assignments
    );
    return Array.isArray(saved)
      ? saved.filter((item) => item.source !== 'preview')
      : [];
  });

  const [exams, setExams] = useState<ExamItem[]>(() => {
    const saved = loadJsonFromStorage<ExamItem[]>(STORAGE_KEYS.exams);
    return Array.isArray(saved)
      ? saved.filter((item) => item.source !== 'preview')
      : [];
  });

  const [dismissedExamIds, setDismissedExamIds] = useState<Set<string>>(() => {
    const saved = loadJsonFromStorage<string[]>(STORAGE_KEYS.dismissedExams);
    return new Set(Array.isArray(saved) ? saved : []);
  });

  useEffectAfterMount(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.modules, JSON.stringify(modules));
    } catch {
      // ignore storage errors
    }
  }, [modules]);

  useEffectAfterMount(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.assignments,
        JSON.stringify(assignments)
      );
    } catch {
      // ignore storage errors
    }
  }, [assignments]);

  useEffectAfterMount(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.exams, JSON.stringify(exams));
    } catch {
      // ignore storage errors
    }
  }, [exams]);

  useEffectAfterMount(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.dismissedExams,
        JSON.stringify(Array.from(dismissedExamIds))
      );
    } catch {
      // ignore storage errors
    }
  }, [dismissedExamIds]);

  useEffectAfterMount(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.hasCustomImport,
        JSON.stringify(hasCustomPastedCanvas)
      );
    } catch {
      // ignore storage errors
    }
  }, [hasCustomPastedCanvas]);

  // Manual importer status notices
  const [isResettingModule, setIsResettingModule] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [lastIngestSummary, setLastIngestSummary] = useState<IngestSummary | null>(
    null
  );
  const lastSyncAtRef = useRef<number>(0);
  const inFlightMutationCountRef = useRef<number>(0);
  const inFlightTaskCreationsRef = useRef<
    Map<string, Promise<TodoTaskItem | null>>
  >(new Map());
  const inFlightEventCreationsRef = useRef<
    Map<string, Promise<CalendarEventItem | null>>
  >(new Map());
  const deletedTempIdsRef = useRef<Set<string>>(new Set());
  const deletedRemoteIdsRef = useRef<Set<string>>(new Set());
  const deletedTaskHistoryIdsRef = useRef<Set<string>>(new Set());
  const toggledTempStatesRef = useRef<
    Map<string, { completed: boolean; completedAt?: string }>
  >(new Map());
  const activeRangeRef = useRef<{ timeMin: string; timeMax: string } | undefined>(
    undefined
  );
  const fetchedCalendarWindowRef = useRef<{ timeMin: number; timeMax: number } | null>(
    null
  );
  const isExpandingWindowRef = useRef<boolean>(false);

  useEffect(() => {
    if (!lastIngestSummary) return;
    const timer = window.setTimeout(() => setLastIngestSummary(null), 4000);
    return () => window.clearTimeout(timer);
  }, [lastIngestSummary]);

  useEffect(() => {
    if (!resetNotice) return;
    const timer = window.setTimeout(() => setResetNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [resetNotice]);

  // Confirmation Modal & direct calendar placement state
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const [isConfirmingAction, setIsConfirmingAction] = useState(false);
  const [pendingCalendarPlacement, setPendingCalendarPlacement] =
    useState<UpcomingSchedulePlacementDraft | null>(null);
  const calendarContainerRef = useRef<HTMLDivElement | null>(null);

  // Persistent All-Time Completed Task History
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isProgressHistoryOpen, setIsProgressHistoryOpen] = useState(false);
  const [isMindsetHistoryOpen, setIsMindsetHistoryOpen] = useState(false);
  const [isHabitHistoryOpen, setIsHabitHistoryOpen] = useState(false);
  const [isHabitEditorOpen, setIsHabitEditorOpen] = useState(false);
  const [isMissedModalOpen, setIsMissedModalOpen] = useState(false);
  const autoOpenedMissedDayRef = useRef<string | null>(null);
  const [taskHistory, setTaskHistory] = useState<TaskHistoryEntry[]>(() => {
    const saved = loadJsonFromStorage<TaskHistoryEntry[]>(STORAGE_KEYS.taskHistory);
    return Array.isArray(saved) ? saved : [];
  });
  const [progressResetAt, setProgressResetAt] = useState<string>(() => {
    const saved = loadJsonFromStorage<string>(STORAGE_KEYS.progressResetAt);
    return typeof saved === 'string' ? saved : '';
  });

  useEffect(() => {
    setTaskHistory((prev) =>
      syncCompletedTasksToHistory(tasks, prev, deletedTaskHistoryIdsRef.current)
    );
  }, [tasks]);

  useEffect(() => {
    setTaskHistory((prev) =>
      syncCompletedAssignmentsToHistory(
        assignments,
        prev,
        deletedTaskHistoryIdsRef.current
      )
    );
  }, [assignments]);

  useEffectAfterMount(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.taskHistory,
        JSON.stringify(taskHistory)
      );
    } catch {
      // ignore storage errors
    }
  }, [taskHistory]);

  useEffectAfterMount(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.progressResetAt,
        JSON.stringify(progressResetAt)
      );
    } catch {
      // ignore storage errors
    }
  }, [progressResetAt]);

  // Persistent daily Mindset check-in entries (Energy, Focus, Motivation)
  const [mindsetLogs, setMindsetLogs] = useState<MindsetLogEntry[]>(() => {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(STORAGE_KEYS.mindsetLogs);
    if (raw !== null) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) return parsed as MindsetLogEntry[];
      } catch {
        // fall through to empty array
      }
    }
    return [];
  });

  useEffectAfterMount(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.mindsetLogs,
        JSON.stringify(mindsetLogs)
      );
    } catch {
      // ignore storage errors
    }
  }, [mindsetLogs]);

  const handleSaveMindsetLog = useCallback(
    (entry: Omit<MindsetLogEntry, 'updatedAt'>) => {
      const clamp = (n: number) => Math.max(1, Math.min(10, Math.round(n)));
      const nextEntry: MindsetLogEntry = {
        date: entry.date,
        energy: clamp(entry.energy),
        focus: clamp(entry.focus),
        motivation: clamp(entry.motivation),
        updatedAt: new Date().toISOString(),
      };
      setMindsetLogs((prev) => {
        const idx = prev.findIndex((item) => item.date === nextEntry.date);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = nextEntry;
          return updated;
        }
        return [...prev, nextEntry].sort((a, b) => a.date.localeCompare(b.date));
      });
    },
    []
  );

  // Persistent weekly Habits & completion logs
  const [habits, setHabits] = useState<HabitItem[]>(() => {
    const saved = loadJsonFromStorage<HabitItem[]>(STORAGE_KEYS.habits);
    return Array.isArray(saved) ? saved : createDefaultHabits();
  });

  const [habitLogs, setHabitLogs] = useState<HabitLogsMap>(() => {
    const saved = loadJsonFromStorage<HabitLogsMap>(STORAGE_KEYS.habitLogs);
    return saved && typeof saved === 'object' ? saved : {};
  });

  const [habitsPausedSince, setHabitsPausedSince] = useState<string | null>(() => {
    const saved = loadJsonFromStorage<string | null>(STORAGE_KEYS.habitsPausedSince);
    return typeof saved === 'string' && saved.length === 10 ? saved : null;
  });

  const [habitPausedDates, setHabitPausedDates] = useState<string[]>(() => {
    const saved = loadJsonFromStorage<string[]>(STORAGE_KEYS.habitPausedDates);
    return Array.isArray(saved) ? saved : [];
  });

  const [habitScheduleOverrides, setHabitScheduleOverrides] =
    useState<HabitScheduleOverrides>(() => {
      const saved = loadJsonFromStorage<HabitScheduleOverrides>(
        STORAGE_KEYS.habitScheduleOverrides
      );
      return saved && typeof saved === 'object' ? saved : {};
    });

  const [todayKey, setTodayKey] = useState<string>(() => toLocalDateKey(new Date()));

  useEffect(() => {
    const syncTodayKey = () => {
      const next = toLocalDateKey(new Date());
      setTodayKey((prev) => (prev === next ? prev : next));
    };
    const interval = window.setInterval(syncTodayKey, 60_000);
    window.addEventListener('focus', syncTodayKey);
    document.addEventListener('visibilitychange', syncTodayKey);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncTodayKey);
      document.removeEventListener('visibilitychange', syncTodayKey);
    };
  }, []);

  useEffectAfterMount(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.habits, JSON.stringify(habits));
    } catch {
      // ignore storage errors
    }
  }, [habits]);

  useEffectAfterMount(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.habitLogs, JSON.stringify(habitLogs));
    } catch {
      // ignore storage errors
    }
  }, [habitLogs]);

  useEffectAfterMount(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.habitsPausedSince,
        JSON.stringify(habitsPausedSince)
      );
    } catch {
      // ignore storage errors
    }
  }, [habitsPausedSince]);

  useEffectAfterMount(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.habitPausedDates,
        JSON.stringify(habitPausedDates)
      );
    } catch {
      // ignore storage errors
    }
  }, [habitPausedDates]);

  useEffectAfterMount(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.habitScheduleOverrides,
        JSON.stringify(habitScheduleOverrides)
      );
    } catch {
      // ignore storage errors
    }
  }, [habitScheduleOverrides]);

  const handleToggleHabitsEnabled = useCallback(() => {
    if (habitsPausedSince === null) {
      // Turning OFF: cross out today and every following day until turned back ON
      setHabitsPausedSince(todayKey);
      return;
    }

    // Turning ON: archive any past elapsed days strictly before today
    const startDate = new Date(`${habitsPausedSince}T12:00:00`);
    const todayDate = new Date(`${todayKey}T12:00:00`);
    const elapsedDays: string[] = [];
    const cursor = new Date(startDate);
    while (cursor < todayDate) {
      elapsedDays.push(toLocalDateKey(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }

    if (elapsedDays.length > 0) {
      setHabitPausedDates((prev) => {
        const merged = new Set([...prev, ...elapsedDays]);
        return Array.from(merged).sort();
      });
    }
    setHabitsPausedSince(null);
  }, [habitsPausedSince, todayKey]);

  const handleToggleHabit = useCallback((habitId: string, dateKey: string) => {
    setHabitLogs((prev) => {
      const current = prev[dateKey] ?? [];
      const exists = current.includes(habitId);
      const nextList = exists
        ? current.filter((id) => id !== habitId)
        : [...current, habitId];
      return { ...prev, [dateKey]: nextList };
    });
  }, []);

  const handleToggleHabitScheduleDate = useCallback(
    (habitId: string, dateKey: string, nextScheduled: boolean) => {
      const targetHabit = habits.find((h) => h.id === habitId);
      if (targetHabit) {
        setHabitScheduleOverrides((prev) =>
          buildHabitDateToggleWithAutoSync(targetHabit, dateKey, nextScheduled, prev)
        );
      } else {
        const overrideKey = getHabitScheduleOverrideKey(habitId, dateKey);
        setHabitScheduleOverrides((prev) => ({
          ...prev,
          [overrideKey]: nextScheduled,
        }));
      }
      if (!nextScheduled) {
        setHabitLogs((prev) => {
          const current = prev[dateKey];
          if (!current || !current.includes(habitId)) return prev;
          return {
            ...prev,
            [dateKey]: current.filter((id) => id !== habitId),
          };
        });
      }
    },
    [habits]
  );

  const handleAddHabit = useCallback(
    (name: string, days: number[], specificDates?: string[]) => {
      const id = `habit-${Date.now()}`;
      setHabits((prev) => [
        ...prev,
        {
          id,
          name: name.trim(),
          days,
        },
      ]);
      if (specificDates && specificDates.length > 0) {
        setHabitScheduleOverrides((prev) => {
          const next = { ...prev };
          for (const dateKey of specificDates) {
            next[getHabitScheduleOverrideKey(id, dateKey)] = true;
          }
          return next;
        });
      }
    },
    []
  );

  const handleToggleHabitWeekday = useCallback(
    (
      habit: HabitItem,
      weekday: number,
      nextScheduled: boolean,
      fromYear: number,
      fromMonthIndex: number
    ) => {
      const updated = buildHabitWeekdayToggleUpdate(
        habit,
        weekday,
        nextScheduled,
        habitScheduleOverrides,
        fromYear,
        fromMonthIndex
      );
      setHabits((prev) =>
        prev.map((h) => (h.id === habit.id ? { ...h, days: updated.days } : h))
      );
      setHabitScheduleOverrides(updated.overrides);
    },
    [habitScheduleOverrides]
  );

  const handleDeleteHabit = useCallback((habitId: string) => {
    setHabits((prev) => prev.filter((h) => h.id !== habitId));
    setHabitLogs((prev) => {
      const next: HabitLogsMap = {};
      for (const [dateKey, ids] of Object.entries(prev)) {
        next[dateKey] = ids.filter((id) => id !== habitId);
      }
      return next;
    });
    setHabitScheduleOverrides((prev) => {
      const prefix = `${habitId}|`;
      const next: HabitScheduleOverrides = {};
      for (const [k, v] of Object.entries(prev)) {
        if (!k.startsWith(prefix)) next[k] = v;
      }
      return next;
    });
  }, []);

  const handleResetHabitLogs = useCallback(() => {
    setHabitLogs({});
  }, []);

  const handleResetMindsetLogs = useCallback(() => {
    setMindsetLogs([]);
  }, []);

  const currentWeekDates = useMemo(
    () => getWeekDates(new Date(`${todayKey}T12:00:00`)),
    [todayKey]
  );

  const weeklyProgress = useMemo(
    () =>
      computeWeeklyProgress(
        currentWeekDates,
        tasks,
        taskHistory,
        assignments,
        new Date(`${todayKey}T12:00:00`),
        progressResetAt
      ),
    [currentWeekDates, tasks, taskHistory, assignments, todayKey, progressResetAt]
  );

  const displayEvents = useMemo(
    () => autoColorizeCalendarEvents(events, modules),
    [events, modules]
  );

  const displayExams = useMemo(
    () =>
      mergeCalendarAndStoredExams(exams, displayEvents, modules, dismissedExamIds),
    [exams, displayEvents, modules, dismissedExamIds]
  );

  const isGoogleConnected = Boolean(user && !needsAuth);

  const loadGoogleWorkspaceData = useCallback(
    async (
      token: string,
      silent = false,
      range?: { timeMin: string; timeMax: string },
      options?: { forceRefreshCalendars?: boolean; isAuthRetry?: boolean }
    ) => {
      if (!silent) {
        setIsLoadingCalendar(true);
        setIsLoadingTasks(true);
        setWorkspaceError(null);
      }

      const targetRange = range ?? activeRangeRef.current;
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const lookbackStart = new Date(todayStart);
      lookbackStart.setDate(lookbackStart.getDate() - 14);
      const lookaheadEnd = new Date(todayStart);
      lookaheadEnd.setDate(lookaheadEnd.getDate() + 90);
      const fetchRange = targetRange
        ? {
            timeMin: (() => {
              const ms = Math.min(
                new Date(targetRange.timeMin).getTime(),
                lookbackStart.getTime()
              );
              return Number.isFinite(ms) ? new Date(ms).toISOString() : targetRange.timeMin;
            })(),
            timeMax: (() => {
              const ms = Math.max(
                new Date(targetRange.timeMax).getTime(),
                lookaheadEnd.getTime()
              );
              return Number.isFinite(ms) ? new Date(ms).toISOString() : targetRange.timeMax;
            })(),
          }
        : {
            timeMin: lookbackStart.toISOString(),
            timeMax: lookaheadEnd.toISOString(),
          };

      let hadAuthError = false;
      let authErrorMessage = 'Google Workspace session expired.';
      const handleErr = (err: unknown) => {
        if (err instanceof GoogleApiAuthError) {
          if (!hadAuthError) {
            hadAuthError = true;
            authErrorMessage = err.message;
          }
        } else if (!silent) {
          setWorkspaceError(
            err instanceof Error
              ? err.message
              : 'Unable to sync Google Calendar or Tasks.'
          );
        }
      };

      let latestSyncedEvents: CalendarEventItem[] = eventsRef.current;

      // Fetch calendar and tasks independently so calendar events render immediately
      // without waiting for Google Tasks round-trips.
      const calPromise = fetchGoogleCalendarEvents(token, fetchRange, {
        forceRefreshCalendars: options?.forceRefreshCalendars,
      })
        .then((calResult) => {
          const remoteFiltered = calResult.events.filter(
            (ev) => !deletedRemoteIdsRef.current.has(ev.id)
          );
          const pendingEventIds = new Set(inFlightEventCreationsRef.current.keys());
          const nextEvents = mergeRemoteEventsWithLocalMeta(
            remoteFiltered,
            eventsRef.current,
            pendingEventIds,
            deletedTempIdsRef.current
          );
          latestSyncedEvents = nextEvents;
          setEvents((prev) =>
            mergeRemoteEventsWithLocalMeta(
              remoteFiltered,
              prev,
              new Set(inFlightEventCreationsRef.current.keys()),
              deletedTempIdsRef.current
            )
          );
          // Reconcile any paired Google Tasks with fresh extendedProperties.private metadata
          // (so even fresh reloads/mobile devices restore subjectId/workType when events arrive after tasks).
          setTasks((prev) =>
            mergeRemoteTasksWithLocalMeta(
              prev,
              prev,
              taskMetaRef.current,
              nextEvents,
              new Set(inFlightTaskCreationsRef.current.keys()),
              deletedTempIdsRef.current
            )
          );
          const minMs = new Date(fetchRange.timeMin).getTime();
          const maxMs = new Date(fetchRange.timeMax).getTime();
          if (Number.isFinite(minMs) && Number.isFinite(maxMs)) {
            fetchedCalendarWindowRef.current = { timeMin: minMs, timeMax: maxMs };
          }
          if (calResult.warning) {
            setWorkspaceError(calResult.warning);
          }
        })
        .catch(handleErr)
        .finally(() => {
          if (!silent) setIsLoadingCalendar(false);
        });

      const knownListIds = taskListIdsRef.current;
      const hasKnownListIds =
        !options?.forceRefreshCalendars &&
        !knownListIds.daily_life.startsWith('preview-') &&
        !knownListIds.study_uni.startsWith('preview-');

      const tasksPromise = (async () => {
        let googleTasks: TodoTaskItem[];
        if (hasKnownListIds) {
          try {
            googleTasks = await fetchGoogleTasks(token, knownListIds);
          } catch (err) {
            if (err instanceof GoogleApiAuthError) throw err;
            const freshListIds = await ensureDualGoogleTaskLists(token);
            setTaskListIds(freshListIds);
            googleTasks = await fetchGoogleTasks(token, freshListIds);
          }
        } else {
          const freshListIds = await ensureDualGoogleTaskLists(token);
          setTaskListIds(freshListIds);
          googleTasks = await fetchGoogleTasks(token, freshListIds);
        }

        setTasks((prev) => {
          const remoteFiltered = googleTasks.filter(
            (t) => !deletedRemoteIdsRef.current.has(t.id)
          );
          return mergeRemoteTasksWithLocalMeta(
            remoteFiltered,
            prev,
            taskMetaRef.current,
            latestSyncedEvents,
            new Set(inFlightTaskCreationsRef.current.keys()),
            deletedTempIdsRef.current
          );
        });
      })()
        .catch(handleErr)
        .finally(() => {
          if (!silent) setIsLoadingTasks(false);
        });

      await Promise.all([calPromise, tasksPromise]);
      if (hadAuthError) {
        if (!options?.isAuthRetry) {
          const refreshedToken = await getSilentAccessToken(token);
          if (refreshedToken) {
            setNeedsAuth(false);
            setWorkspaceError(null);
            await loadGoogleWorkspaceData(refreshedToken, silent, range, {
              ...options,
              isAuthRetry: true,
            });
            return;
          }
        }
        clearCachedAccessToken();
        clearGoogleCalendarListCache();
        fetchedCalendarWindowRef.current = null;
        setNeedsAuth(true);
        if (!silent) {
          setWorkspaceError(authErrorMessage);
        }
      } else {
        setNeedsAuth(false);
        lastSyncAtRef.current = Date.now();
      }
    },
    []
  );

  // Refs for loop-free, no-op-guarded Firestore diff sync
  type SyncMap = Map<string, { payload: Record<string, unknown>; hash: string }>;
  const loadedSlicesRef = useRef<Set<string>>(new Set());
  const cloudProfileHashRef = useRef<string>('');
  const cloudModulesMapRef = useRef<SyncMap>(new Map());
  const cloudAssignmentsMapRef = useRef<SyncMap>(new Map());
  const cloudExamsMapRef = useRef<SyncMap>(new Map());
  const cloudHabitsMapRef = useRef<SyncMap>(new Map());
  const cloudHabitLogsMapRef = useRef<SyncMap>(new Map());
  const cloudHabitOverridesMapRef = useRef<SyncMap>(new Map());
  const cloudMindsetLogsMapRef = useRef<SyncMap>(new Map());
  const cloudTaskHistoryMapRef = useRef<SyncMap>(new Map());

  const dismissedExamIdsList = useMemo(
    () => Array.from(dismissedExamIds).sort(),
    [dismissedExamIds]
  );

  const profileMeta: CloudProfileMeta = useMemo(
    () => ({
      hasCustomPastedCanvas,
      habitsPausedSince,
      habitPausedDates,
      dismissedExamIds: dismissedExamIdsList,
      progressResetAt,
    }),
    [
      hasCustomPastedCanvas,
      habitsPausedSince,
      habitPausedDates,
      dismissedExamIdsList,
      progressResetAt,
    ]
  );

  const latestLocalRef = useRef({
    profile: profileMeta,
    modules,
    assignments,
    exams,
    habits,
    habitLogs,
    habitScheduleOverrides,
    mindsetLogs,
    taskHistory,
  });
  latestLocalRef.current = {
    profile: profileMeta,
    modules,
    assignments,
    exams,
    habits,
    habitLogs,
    habitScheduleOverrides,
    mindsetLogs,
    taskHistory,
  };

  const startupSyncedTokenRef = useRef<string | null>(null);
  const hasCachedWorkspaceRef = useRef<boolean>(
    events.length > 0 || tasks.length > 0 || Boolean(cachedUserHint)
  );

  useEffect(() => {
    // 1. Fire Google Calendar & Tasks sync at 0ms from cached localStorage token (no Firebase wait!)
    const immediateToken = readStoredAccessTokenSync();
    if (immediateToken) {
      startupSyncedTokenRef.current = immediateToken;
      void loadGoogleWorkspaceData(immediateToken, true);
    }

    // 2. Defer Firebase Auth/Firestore initialization cleanly until after first paint
    let cancelled = false;
    let unsubscribeAuth: (() => void) | null = null;
    void loadGoogleAuth().then(({ initAuth }) => {
      if (cancelled) return;
      unsubscribeAuth = initAuth(
        (signedInUser, accessToken) => {
          setUser(signedInUser);
          setCachedUserHint(null);
          setNeedsAuth(false);
          setAuthReady(true);
          if (startupSyncedTokenRef.current !== accessToken) {
            startupSyncedTokenRef.current = accessToken;
            void loadGoogleWorkspaceData(
              accessToken,
              hasCachedWorkspaceRef.current
            );
          }
        },
        () => {
          setNeedsAuth(true);
          setAuthReady(true);
        },
        (firebaseUser) => {
          setUser(firebaseUser);
          if (!firebaseUser) {
            setCachedUserHint(null);
          }
          setAuthReady(true);
        }
      );
    });

    // 3. Quietly warm lazy UI chunks on browser idle so modals & Canvas tab open in 0ms
    const warmLazyChunks = () => {
      if (cancelled) return;
      void import('./components/ConfirmActionModal');
      void import('./components/CanvasImportPage');
      void import('./components/MissedTasksModal');
      void import('./components/TaskHistoryModal');
    };
    const idleWindow = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId: number | null = null;
    let timerId: number | null = null;
    if (typeof idleWindow.requestIdleCallback === 'function') {
      idleId = idleWindow.requestIdleCallback(warmLazyChunks, { timeout: 1500 });
    } else {
      timerId = window.setTimeout(warmLazyChunks, 600);
    }

    return () => {
      cancelled = true;
      if (unsubscribeAuth) unsubscribeAuth();
      if (idleId !== null && typeof idleWindow.cancelIdleCallback === 'function') {
        idleWindow.cancelIdleCallback(idleId);
      }
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live Firestore cloud sync (restricted strictly to your owner Google account)
  const OWNER_EMAIL = 'zidansaeb73@gmail.com';
  const isAuthorizedAccount = Boolean(
    user?.emailVerified && user.email === OWNER_EMAIL
  );
  const cloudUid = authReady && isAuthorizedAccount && user ? user.uid : null;
  useEffect(() => {
    if (!cloudUid || !user) {
      setIsCloudReady(false);
      loadedSlicesRef.current.clear();
      return;
    }

    let cancelled = false;
    let unsubscribeWorkspace: (() => void) | null = null;
    loadedSlicesRef.current.clear();

    const startSync = async () => {
      try {
        const cloudSync = await loadCloudSync();
        if (cancelled) return;
        const {
          buildHabitLogsMap,
          buildHabitOverridesMap,
          buildProfileFingerprint,
          buildRecordMap,
          ensureUserWorkspaceInitialized,
          serial,
          subscribeToCloudWorkspace,
          toFirestoreDocId,
        } = cloudSync;

        const snapshot = latestLocalRef.current;
        const result = await ensureUserWorkspaceInitialized(user, snapshot);
        if (cancelled) return;

        if (result === 'migrated') {
          cloudProfileHashRef.current = buildProfileFingerprint(snapshot.profile);
          cloudModulesMapRef.current = buildRecordMap(cloudUid, snapshot.modules, (m) => toFirestoreDocId(m.id), serial.module);
          cloudAssignmentsMapRef.current = buildRecordMap(cloudUid, snapshot.assignments, (a) => toFirestoreDocId(a.id), serial.assignment);
          cloudExamsMapRef.current = buildRecordMap(cloudUid, snapshot.exams, (e) => toFirestoreDocId(e.id), serial.exam);
          cloudHabitsMapRef.current = buildRecordMap(cloudUid, snapshot.habits, (h) => toFirestoreDocId(h.id), serial.habit);
          cloudHabitLogsMapRef.current = buildHabitLogsMap(cloudUid, snapshot.habitLogs);
          cloudHabitOverridesMapRef.current = buildHabitOverridesMap(cloudUid, snapshot.habitScheduleOverrides);
          cloudMindsetLogsMapRef.current = buildRecordMap(cloudUid, snapshot.mindsetLogs, (m) => m.date, serial.mindset);
          cloudTaskHistoryMapRef.current = buildRecordMap(cloudUid, snapshot.taskHistory, (t) => toFirestoreDocId(t.id), serial.taskHistory);
          for (const key of [
            'profile',
            'modules',
            'assignments',
            'exams',
            'habits',
            'habitLogs',
            'habitOverrides',
            'mindsetLogs',
            'taskHistory',
          ]) {
            loadedSlicesRef.current.add(key);
          }
        }

        unsubscribeWorkspace = subscribeToCloudWorkspace(cloudUid, {
          onProfile: (meta) => {
            if (cancelled) return;
            cloudProfileHashRef.current = buildProfileFingerprint(meta);
            loadedSlicesRef.current.add('profile');
            setHasCustomPastedCanvas(meta.hasCustomPastedCanvas);
            setHabitsPausedSince(meta.habitsPausedSince);
            setHabitPausedDates(meta.habitPausedDates);
            setDismissedExamIds(new Set(meta.dismissedExamIds));
            setProgressResetAt(meta.progressResetAt ?? '');
          },
          onModules: (items) => {
            if (cancelled) return;
            cloudModulesMapRef.current = buildRecordMap(cloudUid, items, (m) => toFirestoreDocId(m.id), serial.module);
            loadedSlicesRef.current.add('modules');
            setModules(ensureDistinctSubjectColors(items));
          },
          onAssignments: (items) => {
            if (cancelled) return;
            cloudAssignmentsMapRef.current = buildRecordMap(cloudUid, items, (a) => toFirestoreDocId(a.id), serial.assignment);
            loadedSlicesRef.current.add('assignments');
            setAssignments(sortAssignmentsByDue(items));
          },
          onExams: (items) => {
            if (cancelled) return;
            cloudExamsMapRef.current = buildRecordMap(cloudUid, items, (e) => toFirestoreDocId(e.id), serial.exam);
            loadedSlicesRef.current.add('exams');
            setExams(sortExamsByDate(items));
          },
          onHabits: (items) => {
            if (cancelled) return;
            cloudHabitsMapRef.current = buildRecordMap(cloudUid, items, (h) => toFirestoreDocId(h.id), serial.habit);
            loadedSlicesRef.current.add('habits');
            setHabits(items);
          },
          onHabitLogs: (logs) => {
            if (cancelled) return;
            cloudHabitLogsMapRef.current = buildHabitLogsMap(cloudUid, logs);
            loadedSlicesRef.current.add('habitLogs');
            setHabitLogs(logs);
          },
          onHabitOverrides: (overrides) => {
            if (cancelled) return;
            cloudHabitOverridesMapRef.current = buildHabitOverridesMap(cloudUid, overrides);
            loadedSlicesRef.current.add('habitOverrides');
            setHabitScheduleOverrides(overrides);
          },
          onMindsetLogs: (logs) => {
            if (cancelled) return;
            cloudMindsetLogsMapRef.current = buildRecordMap(cloudUid, logs, (m) => m.date, serial.mindset);
            loadedSlicesRef.current.add('mindsetLogs');
            setMindsetLogs(logs);
          },
          onTaskHistory: (items) => {
            if (cancelled) return;
            cloudTaskHistoryMapRef.current = buildRecordMap(cloudUid, items, (t) => toFirestoreDocId(t.id), serial.taskHistory);
            loadedSlicesRef.current.add('taskHistory');
            const deletedIds = deletedTaskHistoryIdsRef.current;
            setTaskHistory(
              deletedIds.size > 0
                ? items.filter((entry) => !deletedIds.has(entry.id))
                : items
            );
          },
        });

        setIsCloudReady(true);
      } catch (err: unknown) {
        if (!cancelled) {
          setWorkspaceError(
            err instanceof Error && err.message.includes('Quota exceeded')
              ? 'Daily cloud sync quota reached. Quota resets at midnight Pacific.'
              : 'Could not connect to cloud sync right now.'
          );
        }
      }
    };

    void startSync();

    return () => {
      cancelled = true;
      setIsCloudReady(false);
      loadedSlicesRef.current.clear();
      if (unsubscribeWorkspace) unsubscribeWorkspace();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudUid]);

  const handleCloudWriteError = useCallback((err: unknown) => {
    setWorkspaceError(
      err instanceof Error && err.message.includes('Quota exceeded')
        ? 'Daily cloud sync quota reached. Quota resets at midnight Pacific.'
        : 'Changes saved locally, but could not sync to the cloud.'
    );
  }, []);

  const removeHistoryEntries = useCallback(
    (entryIds: string[]) => {
      const uniqueIds = Array.from(new Set(entryIds.filter(Boolean)));
      if (uniqueIds.length === 0) return;
      for (const id of uniqueIds) {
        deletedTaskHistoryIdsRef.current.add(id);
      }
      setTaskHistory((prev) => removeTaskIdsFromHistory(prev, uniqueIds));
      if (cloudUid && isCloudReady) {
        void loadCloudSync().then(({ deleteTaskHistoryDocs, toFirestoreDocId }) => {
          for (const id of uniqueIds) {
            cloudTaskHistoryMapRef.current.delete(toFirestoreDocId(id));
          }
          return deleteTaskHistoryDocs(cloudUid, uniqueIds);
        }).catch(handleCloudWriteError);
      }
    },
    [cloudUid, isCloudReady, handleCloudWriteError]
  );

  const handleResetWeeklyProgress = useCallback(() => {
    const resetIso = new Date().toISOString();
    setProgressResetAt(resetIso);
    const weekKeys = new Set(currentWeekDates.map((dt) => toLocalDateKey(dt)));
    const idsToDelete = taskHistory
      .filter((entry) => {
        if (!entry.completedAt) return false;
        const entryKey = toLocalDateKey(entry.completedAt);
        return Boolean(entryKey && weekKeys.has(entryKey));
      })
      .map((entry) => entry.id);
    if (idsToDelete.length > 0) {
      removeHistoryEntries(idsToDelete);
    }
  }, [currentWeekDates, taskHistory, removeHistoryEntries]);

  // Debounced, no-op-guarded Firestore diff writers (never write on keystrokes)
  useEffect(() => {
    if (!cloudUid || !user || !isCloudReady || !loadedSlicesRef.current.has('profile')) return;
    const timer = window.setTimeout(() => {
      void loadCloudSync().then(async ({ buildProfileFingerprint, writeProfileUpdate }) => {
        const nextHash = buildProfileFingerprint(profileMeta);
        if (nextHash === cloudProfileHashRef.current) return;
        await writeProfileUpdate(user, profileMeta);
        cloudProfileHashRef.current = nextHash;
      }).catch(handleCloudWriteError);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [cloudUid, user, isCloudReady, profileMeta, handleCloudWriteError]);

  useEffect(() => {
    if (!cloudUid || !isCloudReady || !loadedSlicesRef.current.has('modules')) return;
    const timer = window.setTimeout(() => {
      void loadCloudSync().then(async ({ buildRecordMap, serial, stripImmutableFields, syncSubcollectionDiff, toFirestoreDocId }) => {
        const nextMap = buildRecordMap(cloudUid, modules, (m) => toFirestoreDocId(m.id), serial.module);
        const prevMap = cloudModulesMapRef.current;
        await syncSubcollectionDiff(cloudUid, 'modules', prevMap, nextMap, (p) =>
          stripImmutableFields(p)
        );
        cloudModulesMapRef.current = nextMap;
      }).catch(handleCloudWriteError);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cloudUid, isCloudReady, modules, handleCloudWriteError]);

  useEffect(() => {
    if (!cloudUid || !isCloudReady || !loadedSlicesRef.current.has('assignments')) return;
    const timer = window.setTimeout(() => {
      void loadCloudSync().then(async ({ buildRecordMap, serial, stripImmutableFields, syncSubcollectionDiff, toFirestoreDocId }) => {
        const nextMap = buildRecordMap(cloudUid, assignments, (a) => toFirestoreDocId(a.id), serial.assignment);
        const prevMap = cloudAssignmentsMapRef.current;
        await syncSubcollectionDiff(cloudUid, 'assignments', prevMap, nextMap, (p) =>
          stripImmutableFields(p)
        );
        cloudAssignmentsMapRef.current = nextMap;
      }).catch(handleCloudWriteError);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [cloudUid, isCloudReady, assignments, handleCloudWriteError]);

  useEffect(() => {
    if (!cloudUid || !isCloudReady || !loadedSlicesRef.current.has('exams')) return;
    const timer = window.setTimeout(() => {
      void loadCloudSync().then(async ({ buildRecordMap, serial, stripImmutableFields, syncSubcollectionDiff, toFirestoreDocId }) => {
        const nextMap = buildRecordMap(cloudUid, exams, (e) => toFirestoreDocId(e.id), serial.exam);
        const prevMap = cloudExamsMapRef.current;
        await syncSubcollectionDiff(cloudUid, 'exams', prevMap, nextMap, (p) =>
          stripImmutableFields(p)
        );
        cloudExamsMapRef.current = nextMap;
      }).catch(handleCloudWriteError);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cloudUid, isCloudReady, exams, handleCloudWriteError]);

  useEffect(() => {
    if (!cloudUid || !isCloudReady || !loadedSlicesRef.current.has('habits')) return;
    const timer = window.setTimeout(() => {
      void loadCloudSync().then(async ({ buildRecordMap, serial, stripImmutableFields, syncSubcollectionDiff, toFirestoreDocId }) => {
        const nextMap = buildRecordMap(cloudUid, habits, (h) => toFirestoreDocId(h.id), serial.habit);
        const prevMap = cloudHabitsMapRef.current;
        await syncSubcollectionDiff(cloudUid, 'habits', prevMap, nextMap, (p) =>
          stripImmutableFields(p)
        );
        cloudHabitsMapRef.current = nextMap;
      }).catch(handleCloudWriteError);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cloudUid, isCloudReady, habits, handleCloudWriteError]);

  useEffect(() => {
    if (!cloudUid || !isCloudReady || !loadedSlicesRef.current.has('habitLogs')) return;
    const timer = window.setTimeout(() => {
      void loadCloudSync().then(async ({ buildHabitLogsMap, stripImmutableFields, syncSubcollectionDiff }) => {
        const nextMap = buildHabitLogsMap(cloudUid, habitLogs);
        const prevMap = cloudHabitLogsMapRef.current;
        await syncSubcollectionDiff(cloudUid, 'habitLogs', prevMap, nextMap, (p) =>
          stripImmutableFields(p, ['date'])
        );
        cloudHabitLogsMapRef.current = nextMap;
      }).catch(handleCloudWriteError);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [cloudUid, isCloudReady, habitLogs, handleCloudWriteError]);

  useEffect(() => {
    if (!cloudUid || !isCloudReady || !loadedSlicesRef.current.has('habitOverrides')) return;
    const timer = window.setTimeout(() => {
      void loadCloudSync().then(async ({ buildHabitOverridesMap, stripImmutableFields, syncSubcollectionDiff }) => {
        const nextMap = buildHabitOverridesMap(cloudUid, habitScheduleOverrides);
        const prevMap = cloudHabitOverridesMapRef.current;
        await syncSubcollectionDiff(cloudUid, 'habitOverrides', prevMap, nextMap, (p) =>
          stripImmutableFields(p, ['habitId', 'date'])
        );
        cloudHabitOverridesMapRef.current = nextMap;
      }).catch(handleCloudWriteError);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [cloudUid, isCloudReady, habitScheduleOverrides, handleCloudWriteError]);

  useEffect(() => {
    if (!cloudUid || !isCloudReady || !loadedSlicesRef.current.has('mindsetLogs')) return;
    const timer = window.setTimeout(() => {
      void loadCloudSync().then(async ({ buildRecordMap, serial, stripImmutableFields, syncSubcollectionDiff }) => {
        const nextMap = buildRecordMap(cloudUid, mindsetLogs, (m) => m.date, serial.mindset);
        const prevMap = cloudMindsetLogsMapRef.current;
        await syncSubcollectionDiff(cloudUid, 'mindsetLogs', prevMap, nextMap, (p) =>
          stripImmutableFields(p, ['date'])
        );
        cloudMindsetLogsMapRef.current = nextMap;
      }).catch(handleCloudWriteError);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cloudUid, isCloudReady, mindsetLogs, handleCloudWriteError]);

  useEffect(() => {
    if (!cloudUid || !isCloudReady || !loadedSlicesRef.current.has('taskHistory')) return;
    const timer = window.setTimeout(() => {
      void loadCloudSync().then(async ({ buildRecordMap, serial, stripImmutableFields, syncSubcollectionDiff, toFirestoreDocId }) => {
        const nextMap = buildRecordMap(cloudUid, taskHistory, (t) => toFirestoreDocId(t.id), serial.taskHistory);
        const prevMap = cloudTaskHistoryMapRef.current;
        await syncSubcollectionDiff(cloudUid, 'taskHistory', prevMap, nextMap, (p) =>
          stripImmutableFields(p)
        );
        cloudTaskHistoryMapRef.current = nextMap;
      }).catch(handleCloudWriteError);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [cloudUid, isCloudReady, taskHistory, handleCloudWriteError]);

  // Two-way automatic background sync + proactive silent token refresh
  useEffect(() => {
    if (!effectiveUser) return;

    const triggerSilentSync = async () => {
      if (
        inFlightMutationCountRef.current > 0 ||
        (isGoogleConnected && Date.now() - lastSyncAtRef.current < 2_000)
      ) {
        return;
      }
      const token = await getSilentAccessToken();
      if (token) {
        if (!isGoogleConnected) {
          setNeedsAuth(false);
        }
        await loadGoogleWorkspaceData(token, true);
      }
    };

    const onFocus = () => {
      void triggerSilentSync();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void triggerSilentSync();
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === TOKEN_STORAGE_KEY && e.newValue) {
        void triggerSilentSync();
      }
    };

    window.addEventListener('focus', onFocus);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisibilityChange);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void triggerSilentSync();
      }
    }, 20_000);

    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [effectiveUser, isGoogleConnected, loadGoogleWorkspaceData]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setWorkspaceError(null);
    try {
      const { googleSignIn } = await loadGoogleAuth();
      const hint = user?.email ?? cachedUserHint?.email ?? undefined;
      const res = await googleSignIn(hint);
      if (res) {
        setUser(res.user);
        setCachedUserHint(null);
        setNeedsAuth(false);
        await loadGoogleWorkspaceData(
          res.accessToken,
          events.length > 0 || tasks.length > 0
        );
      }
    } catch (err: unknown) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const resolveWorkspaceToken = useCallback(async (): Promise<string | null> => {
    const existing = await getSilentAccessToken();
    if (existing) {
      setNeedsAuth(false);
      return existing;
    }
    if (!user) return null;
    const { ensureInteractiveAccessToken } = await loadGoogleAuth();
    const refreshed = await ensureInteractiveAccessToken(user.email);
    if (refreshed) {
      setNeedsAuth(false);
    }
    return refreshed;
  }, [user]);

  const runWithAuthRetry = useCallback(
    async <T,>(
      initialToken: string,
      action: (token: string) => Promise<T>
    ): Promise<{ result: T; token: string }> => {
      try {
        return { result: await action(initialToken), token: initialToken };
      } catch (err) {
        if (err instanceof GoogleApiAuthError) {
          const refreshed = await getSilentAccessToken(initialToken);
          if (refreshed) {
            setNeedsAuth(false);
            return { result: await action(refreshed), token: refreshed };
          }
          clearCachedAccessToken();
        }
        throw err;
      }
    },
    []
  );

  const handleLogout = async () => {
    const { logout } = await loadGoogleAuth();
    await logout();
    clearGoogleCalendarListCache();
    fetchedCalendarWindowRef.current = null;
    startupSyncedTokenRef.current = null;
    setPendingCalendarPlacement(null);
    deletedTaskHistoryIdsRef.current.clear();
    taskMetaRef.current = {};
    try {
      window.localStorage.removeItem(STORAGE_KEYS.eventsCache);
      window.localStorage.removeItem(STORAGE_KEYS.tasksCache);
      window.localStorage.removeItem(STORAGE_KEYS.taskMeta);
      window.localStorage.removeItem(STORAGE_KEYS.taskListIdsCache);
    } catch {
      // ignore storage errors
    }
    setUser(null);
    setCachedUserHint(null);
    setNeedsAuth(true);
    setEvents([]);
    setTasks([]);
  };

  const handleRefreshCalendar = async (range?: { timeMin: string; timeMax: string }) => {
    if (range) {
      activeRangeRef.current = range;
    }
    const token = await resolveWorkspaceToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    await loadGoogleWorkspaceData(token, false, range ?? activeRangeRef.current, {
      forceRefreshCalendars: true,
    });
  };

  const handleCalendarRangeChange = useCallback(
    async (range: { timeMin: string; timeMax: string }) => {
      activeRangeRef.current = range;
      const reqMin = new Date(range.timeMin).getTime();
      const reqMax = new Date(range.timeMax).getTime();
      const cached = fetchedCalendarWindowRef.current;

      // Instant 0ms navigation when the requested week/day is already in memory
      if (
        cached &&
        Number.isFinite(reqMin) &&
        Number.isFinite(reqMax) &&
        reqMin >= cached.timeMin &&
        reqMax <= cached.timeMax
      ) {
        return;
      }

      if (isExpandingWindowRef.current) return;
      const token = await getSilentAccessToken();
      if (!token) {
        setNeedsAuth(true);
        return;
      }

      const dayMs = 24 * 60 * 60 * 1000;
      const expandedMin = cached
        ? Math.min(cached.timeMin, reqMin - 30 * dayMs)
        : reqMin - 14 * dayMs;
      const expandedMax = cached
        ? Math.max(cached.timeMax, reqMax + 60 * dayMs)
        : reqMax + 90 * dayMs;
      const fetchMin = reqMin < (cached?.timeMin ?? Infinity) ? reqMin - 30 * dayMs : cached?.timeMax ?? reqMin - 14 * dayMs;
      const fetchMax = reqMax > (cached?.timeMax ?? -Infinity) ? reqMax + 60 * dayMs : cached?.timeMin ?? reqMax + 90 * dayMs;

      if (!Number.isFinite(fetchMin) || !Number.isFinite(fetchMax) || fetchMin >= fetchMax) {
        return;
      }

      isExpandingWindowRef.current = true;
      setIsLoadingCalendar(true);
      try {
        let calResult;
        try {
          calResult = await fetchGoogleCalendarEvents(token, {
            timeMin: new Date(fetchMin).toISOString(),
            timeMax: new Date(fetchMax).toISOString(),
          });
        } catch (err) {
          if (err instanceof GoogleApiAuthError) {
            const retryToken = await getSilentAccessToken(token);
            if (!retryToken) throw err;
            calResult = await fetchGoogleCalendarEvents(retryToken, {
              timeMin: new Date(fetchMin).toISOString(),
              timeMax: new Date(fetchMax).toISOString(),
            });
          } else {
            throw err;
          }
        }
        setEvents((prev) => {
          const seen = new Set(
            prev.map((ev) => `${ev.calendarId ?? 'primary'}:${ev.id}:${ev.start}`)
          );
          const merged = [...prev];
          for (const ev of calResult.events) {
            const key = `${ev.calendarId ?? 'primary'}:${ev.id}:${ev.start}`;
            if (seen.has(key)) continue;
            seen.add(key);
            merged.push(ev);
          }
          merged.sort((a, b) => a.start.localeCompare(b.start));
          return merged;
        });
        fetchedCalendarWindowRef.current = {
          timeMin: expandedMin,
          timeMax: expandedMax,
        };
        if (calResult.warning) {
          setWorkspaceError(calResult.warning);
        }
      } catch (err: unknown) {
        if (err instanceof GoogleApiAuthError) {
          clearCachedAccessToken();
          clearGoogleCalendarListCache();
          fetchedCalendarWindowRef.current = null;
          setNeedsAuth(true);
          setWorkspaceError(err.message);
        }
      } finally {
        isExpandingWindowRef.current = false;
        setIsLoadingCalendar(false);
      }
    },
    []
  );

  // 100% local JSON import: NEVER auto-creates study tasks or study/work calendar blocks.
  // Only assignment submission due dates are plotted via CalendarOverview.
  const handleImportJson = async (rawJson: string): Promise<boolean> => {
    setIngestError(null);
    setResetNotice(null);
    setLastIngestSummary(null);

    try {
      const { parseManualCanvasJson } = await import('./utils/manualImport');
      const parsed = parseManualCanvasJson(rawJson);
      const plan = buildAutonomousPlan({
        incomingModules: parsed.modules,
        incomingAssignments: parsed.assignments,
        incomingExams: parsed.exams,
        existingModules: modules,
        existingAssignments: assignments,
        existingExams: exams,
        hadCustomImport: hasCustomPastedCanvas,
      });

      setModules(ensureDistinctSubjectColors(plan.modules));
      setAssignments(plan.assignments);
      setExams(plan.exams);
      setHasCustomPastedCanvas(true);
      setLastIngestSummary({
        modulesCount: parsed.modules.length,
        subjectsCount: parsed.modules.reduce((acc, m) => acc + m.subjects.length, 0),
        assignmentsCount: parsed.assignments.length,
        examsCount: parsed.exams.length,
      });
      return true;
    } catch (err: unknown) {
      setIngestError(
        err instanceof Error ? err.message : 'Could not parse JSON.'
      );
      return false;
    }
  };

  const handleResetForNextModule = async () => {
    setIsResettingModule(true);
    setIngestError(null);
    setLastIngestSummary(null);
    setResetNotice(null);

    try {
      const token = isGoogleConnected ? await getSilentAccessToken() : null;
      if (token) {
        const studyGoogleTasks = tasks.filter(
          (t) =>
            t.category === 'study_uni' &&
            t.source === 'google' &&
            Boolean(t.taskListId)
        );
        await Promise.allSettled(
          studyGoogleTasks.map((t) => deleteGoogleTask(token, t.taskListId!, t.id))
        );
      }

      const studyTaskIds = tasks
        .filter((t) => t.category === 'study_uni')
        .map((t) => t.id);
      if (studyTaskIds.length > 0) {
        const nextMeta = { ...taskMetaRef.current };
        let metaChanged = false;
        for (const id of studyTaskIds) {
          if (id in nextMeta) {
            delete nextMeta[id];
            metaChanged = true;
          }
        }
        if (metaChanged) {
          taskMetaRef.current = nextMeta;
          try {
            window.localStorage.setItem(STORAGE_KEYS.taskMeta, JSON.stringify(nextMeta));
          } catch {
            // ignore storage errors
          }
        }
      }
      const assignmentHistoryIds = assignments.map((a) => `assign-hist-${a.id}`);
      setModules([]);
      setAssignments([]);
      setExams([]);
      setDismissedExamIds(new Set());
      setPendingCalendarPlacement(null);
      setTasks((prev) => prev.filter((t) => t.category !== 'study_uni'));
      removeHistoryEntries([...studyTaskIds, ...assignmentHistoryIds]);
      setEvents((prev) => filterOutModuleCalendarEvents(prev));
      setHasCustomPastedCanvas(true);
      setResetNotice('Cleared module, assignments, and exams.');
    } catch (err: unknown) {
      setIngestError(
        err instanceof Error ? err.message : 'Could not reset module data.'
      );
    } finally {
      setIsResettingModule(false);
    }
  };

  const handleAddManualAssignment = (input: {
    courseCode: string;
    courseName: string;
    title: string;
    dueAt: string | null;
    description: string;
  }) => {
    const item: CanvasAssignmentItem = {
      id: `manual-assign-${Date.now()}`,
      courseId: input.courseCode,
      courseCode: input.courseCode,
      courseName: input.courseName,
      title: input.title,
      dueAt: input.dueAt,
      pointsPossible: null,
      rawDescription: input.description,
      plainDescription: input.description,
      hasDescription: hasMeaningfulDescription(input.description),
      source: 'canvas',
    };
    setAssignments((prev) => sortAssignmentsByDue([...prev, item]));
    setHasCustomPastedCanvas(true);
  };

  const handleToggleAssignmentSubmitted = (assignmentId: string) => {
    const nowIso = new Date().toISOString();
    const target = assignments.find((a) => a.id === assignmentId);
    const nextSubmitted = target ? !target.submitted : false;

    setAssignments((prev) =>
      prev.map((a) => {
        if (a.id !== assignmentId) return a;
        const nextVal = !a.submitted;
        return {
          ...a,
          submitted: nextVal,
          submittedAt: nextVal ? nowIso : undefined,
        };
      })
    );

    if (target && nextSubmitted) {
      const matchingOpenTasks = findTasksMatchingAssignment(target, tasks).filter(
        (t) => !t.completed
      );
      if (matchingOpenTasks.length > 0) {
        const matchedIds = new Set(matchingOpenTasks.map((t) => t.id));
        setTasks((prev) =>
          prev.map((t) =>
            matchedIds.has(t.id)
              ? {
                  ...t,
                  completed: true,
                  completedAt: nowIso,
                  updatedAt: nowIso,
                }
              : t
          )
        );
        if (isGoogleConnected) {
          const remoteToComplete = matchingOpenTasks.filter(
            (t) => t.source === 'google' && Boolean(t.taskListId)
          );
          if (remoteToComplete.length > 0) {
            inFlightMutationCountRef.current += 1;
            lastSyncAtRef.current = Date.now();
            void (async () => {
              try {
                const token = await getSilentAccessToken();
                if (!token) throw new GoogleApiAuthError();
                await runWithAuthRetry(token, (t) =>
                  Promise.all(
                    remoteToComplete.map((taskItem) =>
                      toggleGoogleTask(t, taskItem.taskListId!, taskItem.id, true)
                    )
                  )
                );
                lastSyncAtRef.current = Date.now();
              } catch (err: unknown) {
                if (err instanceof GoogleApiAuthError) {
                  clearCachedAccessToken();
                  setNeedsAuth(true);
                }
              } finally {
                inFlightMutationCountRef.current = Math.max(
                  0,
                  inFlightMutationCountRef.current - 1
                );
              }
            })();
          }
        }
      }
    }
  };

  const handleUpdateAssignmentNote = (assignmentId: string, note: string) => {
    setAssignments((prev) =>
      prev.map((a) =>
        a.id === assignmentId
          ? { ...a, personalNote: note || undefined }
          : a
      )
    );
  };

  const handleDeleteAssignment = (assignmentId: string) => {
    setAssignments((prev) => prev.filter((a) => a.id !== assignmentId));
    removeHistoryEntries([`assign-hist-${assignmentId}`]);
  };

  const handleAddManualExam = (examInput: Omit<ExamItem, 'id' | 'source'>) => {
    setExams((prev) =>
      sortExamsByDate([
        ...prev,
        {
          ...examInput,
          id: `manual-exam-${Date.now()}`,
          source: 'manual',
        },
      ])
    );
  };

  const handleUpdateExam = (
    examId: string,
    examInput: Omit<ExamItem, 'id' | 'source'>
  ) => {
    const isStored = exams.some((e) => e.id === examId);
    if (isStored) {
      setExams((prev) =>
        sortExamsByDate(
          prev.map((e) => (e.id === examId ? { ...e, ...examInput } : e))
        )
      );
      return;
    }

    // Overriding a TimeEdit/calendar-detected exam: store a manual replacement
    // and dismiss the original auto-detected ID so it never reverts or duplicates.
    setExams((prev) =>
      sortExamsByDate([
        ...prev,
        {
          ...examInput,
          id: `manual-${examId}`,
          source: 'manual',
        },
      ])
    );
    setDismissedExamIds((prev) => {
      const next = new Set(prev);
      next.add(examId);
      return next;
    });
  };

  const handleDeleteExam = (examId: string) => {
    setExams((prev) => prev.filter((e) => e.id !== examId));
    setDismissedExamIds((prev) => {
      const next = new Set(prev);
      next.add(examId);
      return next;
    });
  };

  // Manual Calendar "+ Add Event", slot click, or popover "More options"
  const handleOpenManualNewEvent = (prefill?: CalendarNewEventPrefill) => {
    const today = getTodayDateString();
    const dateVal = prefill?.date !== undefined ? prefill.date : today;
    const hasExplicitSlot = Boolean(prefill?.startTime && prefill?.endTime);
    const titleVal = prefill?.title ?? '';
    const cls = resolveDraftClassification(titleVal, modules, {
      forcedCategory: prefill?.category ?? 'study_uni',
      forcedWorkType: prefill?.workTypeLocked ? prefill.workType : undefined,
      explicitSubjectId: prefill?.subjectId,
    });
    const resolvedSubjectId = prefill?.subjectId ?? cls.subjectId;
    const matchedResolved = resolvedSubjectId
      ? matchSubjectInModules(titleVal, modules, resolvedSubjectId)
      : null;
    const resolvedColorId =
      cls.isStudy && cls.workType && matchedResolved
        ? resolveStudyBlockColorId(
            cls.workType,
            matchedResolved.subject,
            matchedResolved.module
          )
        : cls.colorId;
    const includeTask =
      prefill?.lockedContext === 'study_task' ||
      prefill?.lockedContext === 'daily_task'
        ? false
        : true;
    const includeCalendar = true;
    setPendingConfirmation({
      type: 'create_combined',
      title: prefill?.isMoreOptions
        ? 'More options'
        : prefill?.lockedContext === 'assignment'
        ? 'Schedule Work Session'
        : prefill?.lockedContext === 'exam_prep'
        ? 'Schedule Exam Study'
        : prefill?.lockedContext === 'study_task'
        ? 'Schedule Study Session'
        : prefill?.lockedContext === 'daily_task'
        ? 'Schedule Daily Task'
        : 'Add to Cadence',
      description: '',
      confirmLabel: 'Save',
      lockedContext: prefill?.lockedContext ?? 'general',
      isMoreOptions: Boolean(prefill?.isMoreOptions),
      hideDragOption: Boolean(prefill?.hideDragOption),
      rescheduleEventId: prefill?.rescheduleEventId,
      rescheduleTaskId: prefill?.rescheduleTaskId,
      allowNoTiming: false,
      includeCalendar,
      includeTask,
      calendarDraft: {
        title: titleVal,
        date: dateVal || today,
        startTime: prefill?.startTime ?? '',
        endTime: prefill?.endTime ?? '',
        isAllDay: false,
        isReminder: cls.isStudy ? false : !hasExplicitSlot,
        location: prefill?.location ?? '',
        description: prefill?.description ?? '',
        recurrenceFrequency: 'none',
        colorId: resolvedColorId,
        workType: cls.workType,
        subjectId: resolvedSubjectId,
        linkedTaskId: prefill?.linkedTaskId,
      },
      taskDraft: {
        title: titleVal,
        notes: prefill?.notes ?? '',
        dueDate: dateVal || prefill?.dueDate || today,
        category: cls.category,
        workType: cls.workType,
        subjectId: resolvedSubjectId,
      },
    });
  };

  const handleRequestDeleteEvent = (ev: CalendarEventItem) => {
    setPendingConfirmation({
      type: 'delete_calendar_event',
      title: 'Delete Event?',
      description: `Delete "${ev.title}"?`,
      confirmLabel: 'Delete',
      isDestructive: true,
      targetEvent: ev,
    });
  };

  // Explicit To-Do "+ Add" button — starts as Daily Uni Life with no day/time assigned
  const handleOpenAddTask = () => {
    const dateVal = getTodayDateString();
    setPendingConfirmation({
      type: 'create_combined',
      title: 'Add Task',
      description: '',
      confirmLabel: 'Save',
      lockedContext: 'general',
      allowNoTiming: true,
      includeCalendar: false,
      includeTask: true,
      calendarDraft: {
        title: '',
        date: dateVal,
        startTime: '',
        endTime: '',
        isAllDay: false,
        isReminder: true,
        location: '',
        description: '',
        recurrenceFrequency: 'none',
        colorId: GENERAL_EVENT_COLOR_ID,
      },
      taskDraft: {
        title: '',
        notes: '',
        dueDate: '',
        category: 'daily_life',
      },
    });
  };

  const handleToggleChecklistTask = useCallback(
    (task: TodoTaskItem) => {
      const nextCompleted = !task.completed;
      const nowIso = new Date().toISOString();

      setTasks((prev) =>
        prev.map((t) =>
          t.id === task.id
            ? {
                ...t,
                completed: nextCompleted,
                completedAt: nextCompleted ? nowIso : undefined,
                updatedAt: nowIso,
              }
            : t
        )
      );

      if (inFlightTaskCreationsRef.current.has(task.id)) {
        toggledTempStatesRef.current.set(task.id, {
          completed: nextCompleted,
          completedAt: nextCompleted ? nowIso : undefined,
        });
        return;
      }

      if (task.source === 'google' && user && task.taskListId) {
        inFlightMutationCountRef.current += 1;
        void (async () => {
          try {
            const token = await resolveWorkspaceToken();
            if (!token) {
              throw new GoogleApiAuthError();
            }
            await runWithAuthRetry(token, (t) =>
              toggleGoogleTask(t, task.taskListId!, task.id, nextCompleted)
            );
            lastSyncAtRef.current = Date.now();
          } catch (err: unknown) {
            if (err instanceof GoogleApiAuthError) {
              clearCachedAccessToken();
              setNeedsAuth(true);
            }
            setTasks((prev) =>
              prev.map((t) =>
                t.id === task.id
                  ? {
                      ...t,
                      completed: task.completed,
                      completedAt: task.completedAt,
                      updatedAt: task.updatedAt,
                    }
                  : t
              )
            );
            setWorkspaceError(
              err instanceof Error
                ? err.message
                : 'Could not sync task status to Google Tasks.'
            );
          } finally {
            inFlightMutationCountRef.current = Math.max(
              0,
              inFlightMutationCountRef.current - 1
            );
          }
        })();
      }
    },
    [resolveWorkspaceToken, user]
  );

  const deleteTaskImmediately = useCallback(
    (task: TodoTaskItem) => {
      const pairedEvents = findPairedEventsForTask(task, events);
      const pairedEventIds = new Set(pairedEvents.map((ev) => ev.id));

      deletedTempIdsRef.current.add(task.id);
      if (task.source === 'google' && !inFlightTaskCreationsRef.current.has(task.id)) {
        deletedRemoteIdsRef.current.add(task.id);
      }
      for (const ev of pairedEvents) {
        deletedTempIdsRef.current.add(ev.id);
        if (ev.source === 'google' && !inFlightEventCreationsRef.current.has(ev.id)) {
          deletedRemoteIdsRef.current.add(ev.id);
        }
      }

      setTasks((prev) => prev.filter((t) => t.id !== task.id));
      removeHistoryEntries([task.id]);
      if (pairedEventIds.size > 0) {
        setEvents((prev) => prev.filter((ev) => !pairedEventIds.has(ev.id)));
      }

      const pendingTaskPromise = inFlightTaskCreationsRef.current.get(task.id);
      const needsRemoteTaskDelete =
        Boolean(pendingTaskPromise) ||
        (task.source === 'google' && Boolean(task.taskListId) && Boolean(user));
      const remoteEventsToDelete = pairedEvents.filter(
        (ev) =>
          inFlightEventCreationsRef.current.has(ev.id) ||
          (ev.source === 'google' && Boolean(user))
      );

      if (needsRemoteTaskDelete || remoteEventsToDelete.length > 0) {
        inFlightMutationCountRef.current += 1;
        void (async () => {
          try {
            const token = await resolveWorkspaceToken();
            if (!token) throw new GoogleApiAuthError();

            if (pendingTaskPromise) {
              const resolvedTask = await pendingTaskPromise.catch(() => null);
              if (resolvedTask?.taskListId) {
                await deleteGoogleTask(
                  token,
                  resolvedTask.taskListId,
                  resolvedTask.id
                ).catch(() => undefined);
              }
            } else if (task.source === 'google' && task.taskListId) {
              await deleteGoogleTask(token, task.taskListId, task.id);
            }

            await Promise.all(
              remoteEventsToDelete.map(async (ev) => {
                const pendingEv = inFlightEventCreationsRef.current.get(ev.id);
                if (pendingEv) {
                  const resolvedEv = await pendingEv.catch(() => null);
                  if (resolvedEv) {
                    await deleteGoogleCalendarEvent(
                      token,
                      resolvedEv.id,
                      resolvedEv.calendarId
                    ).catch(() => undefined);
                  }
                } else if (ev.source === 'google') {
                  await deleteGoogleCalendarEvent(token, ev.id, ev.calendarId);
                }
              })
            );
            lastSyncAtRef.current = Date.now();
          } catch (err: unknown) {
            if (err instanceof GoogleApiAuthError) {
              clearCachedAccessToken();
              setNeedsAuth(true);
            }
            deletedRemoteIdsRef.current.delete(task.id);
            deletedTaskHistoryIdsRef.current.delete(task.id);
            for (const ev of pairedEvents) deletedRemoteIdsRef.current.delete(ev.id);
            setTasks((prev) =>
              prev.some((t) => t.id === task.id) ? prev : [task, ...prev]
            );
            if (pairedEvents.length > 0) {
              setEvents((prev) => {
                const existingIds = new Set(prev.map((ev) => ev.id));
                return [
                  ...prev,
                  ...pairedEvents.filter((ev) => !existingIds.has(ev.id)),
                ];
              });
            }
            setWorkspaceError(
              err instanceof Error
                ? err.message
                : 'Failed to delete from Google Workspace.'
            );
          } finally {
            inFlightMutationCountRef.current = Math.max(
              0,
              inFlightMutationCountRef.current - 1
            );
          }
        })();
      }
    },
    [events, removeHistoryEntries, resolveWorkspaceToken, user]
  );

  const handleDeleteChecklistTask = (task: TodoTaskItem) => {
    setPendingConfirmation({
      type: 'delete_task',
      title: 'Delete Task?',
      description: `Delete "${task.title}"?`,
      confirmLabel: 'Delete',
      isDestructive: true,
      targetTask: task,
    });
  };

  const handleRescheduleCalendarEvent = useCallback(
    (event: CalendarEventItem, schedule: CalendarEventScheduleUpdate) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(schedule.date)) return;
      const nowIso = new Date().toISOString();
      const updatedEvent = rescheduleCalendarEventSchedule(event, schedule);
      const pairedTasks = findPairedTasksForCalendarEvent(event, tasks);
      const pairedTaskIds = new Set(pairedTasks.map((t) => t.id));

      setEvents((prev) =>
        prev.map((ev) => (ev.id === event.id ? updatedEvent : ev))
      );
      if (pairedTaskIds.size > 0) {
        setTasks((prev) =>
          prev.map((t) =>
            pairedTaskIds.has(t.id)
              ? { ...t, due: schedule.date, updatedAt: nowIso }
              : t
          )
        );
      }

      const shouldSyncEvent = Boolean(user) && event.source === 'google';
      const remotePairedTasks = user
        ? pairedTasks.filter((t) => t.source === 'google' && Boolean(t.taskListId))
        : [];

      if (shouldSyncEvent || remotePairedTasks.length > 0) {
        inFlightMutationCountRef.current += 1;
        lastSyncAtRef.current = Date.now();
        void (async () => {
          try {
            const token = await resolveWorkspaceToken();
            if (!token) throw new GoogleApiAuthError();
            await runWithAuthRetry(token, (t) =>
              Promise.all([
                shouldSyncEvent
                  ? updateGoogleCalendarEventSchedule(t, event, schedule)
                  : Promise.resolve(),
                ...remotePairedTasks.map((taskItem) =>
                  taskItem.taskListId
                    ? updateGoogleTaskDue(t, taskItem.taskListId, taskItem.id, schedule.date)
                    : Promise.resolve()
                ),
              ])
            );
            lastSyncAtRef.current = Date.now();
          } catch (err: unknown) {
            if (err instanceof GoogleApiAuthError) {
              clearCachedAccessToken();
              setNeedsAuth(true);
            }
            setEvents((prev) =>
              prev.map((ev) => (ev.id === event.id ? event : ev))
            );
            if (pairedTaskIds.size > 0) {
              const origMap = new Map(pairedTasks.map((t) => [t.id, t]));
              setTasks((prev) =>
                prev.map((t) => origMap.get(t.id) ?? t)
              );
            }
            setWorkspaceError(
              err instanceof Error
                ? err.message
                : 'Could not reschedule in Google Workspace.'
            );
          } finally {
            inFlightMutationCountRef.current = Math.max(
              0,
              inFlightMutationCountRef.current - 1
            );
          }
        })();
      }
    },
    [resolveWorkspaceToken, tasks, user]
  );

  const overdueReviewTasks = useMemo(
    () =>
      getOverdueReviewTasks(tasks, todayKey, {
        events,
        assignments,
        history: taskHistory,
      }),
    [tasks, todayKey, events, assignments, taskHistory]
  );

  const overdueTaskIds = useMemo(
    () => new Set(overdueReviewTasks.map((t) => t.id)),
    [overdueReviewTasks]
  );

  const dismissMissedReview = useCallback(() => {
    setIsMissedModalOpen(false);
    try {
      window.localStorage.setItem(`cadence-missed-review-dismissed-${todayKey}`, '1');
    } catch {
      // Ignore storage quota/privacy errors
    }
  }, [todayKey]);

  // Auto-open Missed Tasks popup only after workspace data loads and genuinely missed past-due tasks exist
  useEffect(() => {
    if (!authReady || isLoadingTasks || isLoadingCalendar) return;
    if (cloudUid && !isCloudReady) return;
    if (overdueReviewTasks.length === 0) return;
    if (autoOpenedMissedDayRef.current === todayKey) return;
    const anyOtherModalOpen =
      Boolean(pendingConfirmation) ||
      isHistoryOpen ||
      isProgressHistoryOpen ||
      isMindsetHistoryOpen ||
      isHabitHistoryOpen ||
      isHabitEditorOpen;
    if (anyOtherModalOpen) return;
    try {
      if (window.localStorage.getItem(`cadence-missed-review-dismissed-${todayKey}`)) {
        autoOpenedMissedDayRef.current = todayKey;
        return;
      }
    } catch {
      // Proceed even if storage unavailable
    }
    autoOpenedMissedDayRef.current = todayKey;
    setIsMissedModalOpen(true);
  }, [
    authReady,
    isLoadingTasks,
    isLoadingCalendar,
    cloudUid,
    isCloudReady,
    overdueReviewTasks.length,
    todayKey,
    pendingConfirmation,
    isHistoryOpen,
    isProgressHistoryOpen,
    isMindsetHistoryOpen,
    isHabitHistoryOpen,
    isHabitEditorOpen,
  ]);

  useEffect(() => {
    if (isMissedModalOpen && overdueReviewTasks.length === 0) {
      setIsMissedModalOpen(false);
    }
  }, [isMissedModalOpen, overdueReviewTasks.length]);

  const handleDeleteHistoryEntry = (entry: TaskHistoryEntry) => {
    const activeTask = tasks.find((t) => t.id === entry.id);
    if (activeTask) {
      handleDeleteChecklistTask(activeTask);
      return;
    }
    removeHistoryEntries([entry.id]);
  };

  const activateUpcomingPlacement = useCallback(
    (draft: UpcomingSchedulePlacementDraft) => {
      setPendingConfirmation(null);
      setPendingCalendarPlacement(draft);
      setActiveSection('overview');
      window.requestAnimationFrame(() => {
        window.setTimeout(() => {
          calendarContainerRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'nearest',
          });
        }, 30);
      });
    },
    []
  );

  const handleRescheduleHistoryEntry = useCallback(
    (entry: TaskHistoryEntry) => {
      setIsHistoryOpen(false);
      activateUpcomingPlacement(
        buildHistoryReschedulePlacementDraft(entry, modules)
      );
    },
    [activateUpcomingPlacement, modules]
  );

  const handleScheduleCanvasStudyBlock = (assignment: CanvasAssignmentItem) => {
    activateUpcomingPlacement(
      buildUpcomingAssignmentScheduleDraft(assignment, modules)
    );
  };

  const handleScheduleExamPrepBlock = (exam: ExamItem) => {
    activateUpcomingPlacement(buildUpcomingExamScheduleDraft(exam, modules));
  };

  const handleStartRescheduleTask = useCallback(
    (task: TodoTaskItem) => {
      activateUpcomingPlacement(
        buildTaskReschedulePlacementDraft(task, events, modules)
      );
    },
    [activateUpcomingPlacement, events, modules]
  );

  const handleExecuteConfirmation = (confirmed: PendingConfirmation) => {
    // 0ms Instant UI update: close modal & apply optimistic changes immediately
    setPendingConfirmation(null);
    setIsConfirmingAction(false);
    setWorkspaceError(null);
    lastSyncAtRef.current = Date.now();

    const shouldCreateCalendar =
      confirmed.type === 'create_calendar_event' ||
      (confirmed.type === 'create_combined' && Boolean(confirmed.includeCalendar));
    const shouldCreateTask =
      confirmed.type === 'create_task' ||
      (confirmed.type === 'create_combined' && Boolean(confirmed.includeTask));

    if (shouldCreateCalendar || shouldCreateTask) {
      const calDraft =
        shouldCreateCalendar && confirmed.calendarDraft
          ? confirmed.calendarDraft
          : null;

      // Rescheduling an existing event moves it in place (no duplicate event or task)
      if (confirmed.rescheduleEventId && calDraft) {
        const existingEvent = events.find(
          (ev) => ev.id === confirmed.rescheduleEventId
        );
        if (existingEvent) {
          handleRescheduleCalendarEvent(existingEvent, {
            date: calDraft.date,
            startTime: calDraft.isReminder || calDraft.isAllDay ? undefined : calDraft.startTime,
            endTime: calDraft.isReminder || calDraft.isAllDay ? undefined : calDraft.endTime,
            isAllDay: calDraft.isAllDay,
            isReminder: Boolean(calDraft.isReminder),
          });
          if (confirmed.rescheduleTaskId) {
            const targetTask = tasks.find((t) => t.id === confirmed.rescheduleTaskId);
            const alreadyPaired = findPairedTasksForCalendarEvent(existingEvent, tasks).some(
              (t) => t.id === confirmed.rescheduleTaskId
            );
            if (targetTask && !alreadyPaired && calDraft.date) {
              const nowIso = new Date().toISOString();
              setTasks((prev) =>
                prev.map((t) =>
                  t.id === targetTask.id
                    ? { ...t, due: calDraft.date, updatedAt: nowIso }
                    : t
                )
              );
              if (user && targetTask.source === 'google' && targetTask.taskListId) {
                void resolveWorkspaceToken()
                  .then((token) =>
                    token && targetTask.taskListId
                      ? updateGoogleTaskDue(token, targetTask.taskListId, targetTask.id, calDraft.date)
                      : undefined
                  )
                  .catch(() => undefined);
              }
            }
          }
          return;
        }
      }

      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const taskDraft =
        !confirmed.rescheduleTaskId && shouldCreateTask && confirmed.taskDraft
          ? confirmed.taskDraft
          : null;

      const hasAccount = Boolean(user);
      const optTaskId = taskDraft
        ? `${hasAccount ? 'opt-task' : 'preview-task'}-${stamp}`
        : undefined;
      const optCalId = calDraft
        ? `${hasAccount ? 'opt-ev' : 'preview-ev'}-${stamp}`
        : undefined;

      if (taskDraft && optTaskId) {
        const optimisticTask: TodoTaskItem = {
          id: optTaskId,
          taskListId: taskListIds[taskDraft.category],
          title: taskDraft.title,
          notes: taskDraft.notes || undefined,
          due: taskDraft.dueDate || undefined,
          completed: false,
          category: taskDraft.category,
          workType: taskDraft.workType,
          subjectId: taskDraft.subjectId,
          calendarEventId: optCalId,
          source: hasAccount ? 'google' : 'preview',
          updatedAt: new Date().toISOString(),
        };
        setTasks((prev) => [optimisticTask, ...prev]);
      }

      if (calDraft && optCalId) {
        const matchedForEvent = matchSubjectInModules(
          `${calDraft.title} ${calDraft.description ?? ''}`,
          modules,
          calDraft.subjectId
        );
        const resolvedSubjectLabel =
          matchedForEvent?.subject.name ||
          matchedForEvent?.subject.code ||
          undefined;
        const startIso = calDraft.isReminder
          ? new Date(`${calDraft.date}T09:00:00`).toISOString()
          : calDraft.isAllDay
          ? calDraft.date
          : new Date(`${calDraft.date}T${calDraft.startTime}:00`).toISOString();
        const endIso = calDraft.isReminder
          ? startIso
          : calDraft.isAllDay
          ? calDraft.date
          : new Date(`${calDraft.date}T${calDraft.endTime}:00`).toISOString();

        const optimisticLinkedTaskId =
          optTaskId ?? confirmed.rescheduleTaskId ?? calDraft.linkedTaskId;
        const optimisticEvent: CalendarEventItem = {
          id: optCalId,
          calendarId: 'primary',
          title: calDraft.title,
          subjectId: calDraft.subjectId,
          subjectLabel: resolvedSubjectLabel,
          start: startIso,
          end: endIso,
          isAllDay: calDraft.isAllDay,
          isReminder: Boolean(calDraft.isReminder),
          location: calDraft.location || undefined,
          description: calDraft.description || undefined,
          colorId: calDraft.colorId,
          workType: calDraft.workType,
          linkedTaskId: optimisticLinkedTaskId,
          recurrenceRule: calDraft.recurrenceRule,
          recurrenceSummary: calDraft.recurrenceRule
            ? formatRRuleHuman(calDraft.recurrenceRule, calDraft.date)
            : undefined,
          source: hasAccount ? 'google' : 'preview',
        };
        setEvents((prev) => [...prev, optimisticEvent]);
        const existingLinkedTaskId = confirmed.rescheduleTaskId ?? calDraft.linkedTaskId;
        if (!optTaskId && existingLinkedTaskId) {
          const linkedId = existingLinkedTaskId;
          const nextDue = calDraft.date || undefined;
          const existingLinked = tasks.find((t) => t.id === linkedId);
          const forceUpdateDue = Boolean(confirmed.rescheduleTaskId && nextDue);
          const shouldSetDue =
            forceUpdateDue ||
            Boolean(nextDue && !(existingLinked?.due && existingLinked.due.trim().length > 0));
          setTasks((prev) =>
            prev.map((t) =>
              t.id === linkedId
                ? {
                    ...t,
                    calendarEventId: optCalId,
                    due: shouldSetDue ? nextDue : t.due,
                    updatedAt: shouldSetDue ? new Date().toISOString() : t.updatedAt,
                  }
                : t
            )
          );
          if (
            hasAccount &&
            nextDue &&
            shouldSetDue &&
            existingLinked &&
            existingLinked.source === 'google' &&
            existingLinked.taskListId
          ) {
            void resolveWorkspaceToken()
              .then((token) => {
                if (token && existingLinked.taskListId) {
                  return updateGoogleTaskDue(
                    token,
                    existingLinked.taskListId,
                    linkedId,
                    nextDue
                  );
                }
                return undefined;
              })
              .catch(() => undefined);
          }
        }
      }

      if (!hasAccount) {
        return;
      }

      inFlightMutationCountRef.current += 1;
      const sharedTokenPromise = resolveWorkspaceToken();

      const taskPromise: Promise<TodoTaskItem | null> =
        taskDraft && optTaskId
          ? (async () => {
              const initialToken = await sharedTokenPromise;
              if (!initialToken) throw new GoogleApiAuthError();

              const { result: created, token } = await runWithAuthRetry(
                initialToken,
                async (t) => {
                  let activeListIds = taskListIds;
                  if (activeListIds[taskDraft.category].startsWith('preview-')) {
                    activeListIds = await ensureDualGoogleTaskLists(t);
                    setTaskListIds(activeListIds);
                  }
                  const listId = activeListIds[taskDraft.category];
                  return createGoogleTask(
                    t,
                    listId,
                    taskDraft.category,
                    taskDraft
                  );
                }
              );

              if (deletedTempIdsRef.current.has(optTaskId)) {
                deletedTempIdsRef.current.delete(optTaskId);
                toggledTempStatesRef.current.delete(optTaskId);
                if (created.taskListId) {
                  void deleteGoogleTask(token, created.taskListId, created.id).catch(
                    () => undefined
                  );
                }
                return null;
              }

              const toggledState = toggledTempStatesRef.current.get(optTaskId);
              if (toggledState !== undefined) {
                toggledTempStatesRef.current.delete(optTaskId);
                if (created.taskListId) {
                  void toggleGoogleTask(
                    token,
                    created.taskListId,
                    created.id,
                    toggledState.completed
                  ).catch(() => undefined);
                }
              }

              const reconciledTask: TodoTaskItem = {
                ...created,
                workType: taskDraft.workType,
                subjectId: taskDraft.subjectId,
                calendarEventId: optCalId,
                completed: toggledState ? toggledState.completed : created.completed,
                completedAt: toggledState ? toggledState.completedAt : created.completedAt,
              };

              persistTaskMeta(created.id, {
                subjectId: taskDraft.subjectId,
                workType: taskDraft.workType,
              });

              setTasks((prev) =>
                prev.map((t) =>
                  t.id === optTaskId
                    ? {
                        ...reconciledTask,
                        calendarEventId: t.calendarEventId ?? reconciledTask.calendarEventId,
                      }
                    : t
                )
              );
              if (optCalId) {
                setEvents((prev) =>
                  prev.map((ev) =>
                    ev.linkedTaskId === optTaskId
                      ? { ...ev, linkedTaskId: created.id }
                      : ev
                  )
                );
              }
              return reconciledTask;
            })()
          : Promise.resolve(null);

      if (optTaskId) {
        inFlightTaskCreationsRef.current.set(optTaskId, taskPromise);
      }

      const eventPromise: Promise<CalendarEventItem | null> =
        calDraft && optCalId
          ? (async () => {
              const initialToken = await sharedTokenPromise;
              if (!initialToken) throw new GoogleApiAuthError();

              const resolvedTask = await taskPromise.catch(() => null);
              const linkedTaskId =
                resolvedTask?.id ?? confirmed.rescheduleTaskId ?? calDraft.linkedTaskId;

              const matchedForEvent = matchSubjectInModules(
                `${calDraft.title} ${calDraft.description ?? ''}`,
                modules,
                calDraft.subjectId
              );
              const resolvedSubjectId =
                calDraft.subjectId ?? matchedForEvent?.subject.id;
              const resolvedSubjectLabel =
                matchedForEvent?.subject.name ||
                matchedForEvent?.subject.code ||
                undefined;

              const { result: created, token } = await runWithAuthRetry(
                initialToken,
                (t) =>
                  createGoogleCalendarEvent(t, {
                    ...calDraft,
                    subjectId: resolvedSubjectId,
                    subjectLabel: resolvedSubjectLabel,
                    linkedTaskId,
                  })
              );

              if (deletedTempIdsRef.current.has(optCalId)) {
                deletedTempIdsRef.current.delete(optCalId);
                void deleteGoogleCalendarEvent(
                  token,
                  created.id,
                  created.calendarId
                ).catch(() => undefined);
                return null;
              }

              const reconciledEvent: CalendarEventItem = {
                ...created,
                subjectId: created.subjectId ?? resolvedSubjectId,
                subjectLabel: resolvedSubjectLabel ?? created.subjectLabel,
                workType: calDraft.workType ?? created.workType,
                linkedTaskId: linkedTaskId ?? created.linkedTaskId,
              };

              setEvents((prev) =>
                prev.map((ev) => (ev.id === optCalId ? reconciledEvent : ev))
              );
              const targetTaskIdForCal = resolvedTask?.id ?? calDraft.linkedTaskId;
              if (targetTaskIdForCal) {
                persistTaskMeta(targetTaskIdForCal, {
                  subjectId: reconciledEvent.subjectId,
                  workType: reconciledEvent.workType,
                  calendarEventId: created.id,
                });
                setTasks((prev) =>
                  prev.map((t) =>
                    t.id === targetTaskIdForCal || t.calendarEventId === optCalId
                      ? { ...t, calendarEventId: created.id }
                      : t
                  )
                );
              }
              return reconciledEvent;
            })()
          : Promise.resolve(null);

      if (optCalId) {
        inFlightEventCreationsRef.current.set(optCalId, eventPromise);
      }

      void Promise.all([taskPromise, eventPromise])
        .then(() => {
          lastSyncAtRef.current = Date.now();
        })
        .catch((err: unknown) => {
          if (err instanceof GoogleApiAuthError) {
            clearCachedAccessToken();
            setNeedsAuth(true);
          }
          if (optTaskId) {
            setTasks((prev) => prev.filter((t) => t.id !== optTaskId));
          }
          if (optCalId) {
            setEvents((prev) => prev.filter((ev) => ev.id !== optCalId));
          }
          setWorkspaceError(
            err instanceof Error
              ? err.message
              : 'Could not save to Google Workspace.'
          );
        })
        .finally(() => {
          if (optTaskId) inFlightTaskCreationsRef.current.delete(optTaskId);
          if (optCalId) inFlightEventCreationsRef.current.delete(optCalId);
          inFlightMutationCountRef.current = Math.max(
            0,
            inFlightMutationCountRef.current - 1
          );
        });
      return;
    }

    if (
      confirmed.type === 'delete_calendar_event' &&
      confirmed.targetEvent
    ) {
      const ev = confirmed.targetEvent;
      const pairedTasks = findPairedTasksForCalendarEvent(ev, tasks);
      const pairedTaskIds = new Set(pairedTasks.map((t) => t.id));

      deletedTempIdsRef.current.add(ev.id);
      if (ev.source === 'google' && !inFlightEventCreationsRef.current.has(ev.id)) {
        deletedRemoteIdsRef.current.add(ev.id);
      }
      for (const task of pairedTasks) {
        deletedTempIdsRef.current.add(task.id);
        if (task.source === 'google' && !inFlightTaskCreationsRef.current.has(task.id)) {
          deletedRemoteIdsRef.current.add(task.id);
        }
      }

      setEvents((prev) => prev.filter((item) => item.id !== ev.id));
      if (pairedTaskIds.size > 0) {
        setTasks((prev) => prev.filter((t) => !pairedTaskIds.has(t.id)));
        removeHistoryEntries(Array.from(pairedTaskIds));
      }

      const pendingEvPromise = inFlightEventCreationsRef.current.get(ev.id);
      const needsRemoteEvDelete =
        Boolean(pendingEvPromise) || (ev.source === 'google' && Boolean(user));
      const remoteTasksToDelete = pairedTasks.filter(
        (t) =>
          inFlightTaskCreationsRef.current.has(t.id) ||
          (t.source === 'google' && Boolean(t.taskListId) && Boolean(user))
      );

      if (needsRemoteEvDelete || remoteTasksToDelete.length > 0) {
        inFlightMutationCountRef.current += 1;
        void (async () => {
          try {
            const token = await resolveWorkspaceToken();
            if (!token) throw new GoogleApiAuthError();

            if (pendingEvPromise) {
              const resolvedEv = await pendingEvPromise.catch(() => null);
              if (resolvedEv) {
                await deleteGoogleCalendarEvent(
                  token,
                  resolvedEv.id,
                  resolvedEv.calendarId
                ).catch(() => undefined);
              }
            } else if (ev.source === 'google') {
              await deleteGoogleCalendarEvent(token, ev.id, ev.calendarId);
            }

            await Promise.all(
              remoteTasksToDelete.map(async (t) => {
                const pendingTask = inFlightTaskCreationsRef.current.get(t.id);
                if (pendingTask) {
                  const resolvedTask = await pendingTask.catch(() => null);
                  if (resolvedTask?.taskListId) {
                    await deleteGoogleTask(
                      token,
                      resolvedTask.taskListId,
                      resolvedTask.id
                    ).catch(() => undefined);
                  }
                } else if (t.source === 'google' && t.taskListId) {
                  await deleteGoogleTask(token, t.taskListId, t.id);
                }
              })
            );
            lastSyncAtRef.current = Date.now();
          } catch (err: unknown) {
            if (err instanceof GoogleApiAuthError) {
              clearCachedAccessToken();
              setNeedsAuth(true);
            }
            deletedRemoteIdsRef.current.delete(ev.id);
            for (const t of pairedTasks) deletedRemoteIdsRef.current.delete(t.id);
            setEvents((prev) =>
              prev.some((item) => item.id === ev.id) ? prev : [...prev, ev]
            );
            if (pairedTasks.length > 0) {
              for (const t of pairedTasks) {
                deletedTaskHistoryIdsRef.current.delete(t.id);
              }
              setTasks((prev) => {
                const existingIds = new Set(prev.map((t) => t.id));
                return [...pairedTasks.filter((t) => !existingIds.has(t.id)), ...prev];
              });
            }
            setWorkspaceError(
              err instanceof Error
                ? err.message
                : 'Failed to delete from Google Workspace.'
            );
          } finally {
            inFlightMutationCountRef.current = Math.max(
              0,
              inFlightMutationCountRef.current - 1
            );
          }
        })();
      }
      return;
    }

    if (confirmed.type === 'toggle_task' && confirmed.targetTask) {
      handleToggleChecklistTask(confirmed.targetTask);
      return;
    }

    if (confirmed.type === 'delete_task' && confirmed.targetTask) {
      deleteTaskImmediately(confirmed.targetTask);
    }
  };

  const handleQuickSaveCalendarBlock = (draft: QuickCalendarBlockDraft) => {
    const cleanTitle = draft.title.trim();
    if (!cleanTitle) return;
    const cls = resolveDraftClassification(cleanTitle, modules, {
      forcedCategory: draft.category,
      forcedWorkType: draft.workType,
      explicitSubjectId: draft.subjectId,
    });
    const includeTask =
      draft.lockedContext === 'study_task' ||
      draft.lockedContext === 'daily_task'
        ? false
        : true;
    const resolvedSubjectId = draft.subjectId ?? cls.subjectId;
    const matchedResolved = resolvedSubjectId
      ? matchSubjectInModules(cleanTitle, modules, resolvedSubjectId)
      : null;
    const resolvedColorId =
      cls.isStudy && cls.workType && matchedResolved
        ? resolveStudyBlockColorId(
            cls.workType,
            matchedResolved.subject,
            matchedResolved.module
          )
        : cls.colorId;

    const shouldIncludeCal = true;

    handleExecuteConfirmation({
      type: 'create_combined',
      title: 'Add to Cadence',
      description: '',
      confirmLabel: 'Save',
      lockedContext: draft.lockedContext ?? 'general',
      rescheduleEventId: draft.rescheduleEventId,
      rescheduleTaskId: draft.rescheduleTaskId,
      allowNoTiming: false,
      includeCalendar: shouldIncludeCal,
      includeTask: draft.rescheduleTaskId ? false : includeTask,
      calendarDraft: {
        title: cleanTitle,
        date: draft.date,
        startTime: draft.startTime,
        endTime: draft.endTime,
        isAllDay: false,
        isReminder: false,
        location: draft.location ?? '',
        description: draft.description ?? '',
        recurrenceFrequency: 'none',
        colorId: resolvedColorId,
        workType: cls.workType,
        subjectId: resolvedSubjectId,
        linkedTaskId: draft.linkedTaskId,
      },
      taskDraft: {
        title: cleanTitle,
        notes: draft.notes ?? '',
        dueDate: draft.date || draft.dueDate || '',
        category: cls.category,
        workType: cls.workType,
        subjectId: resolvedSubjectId,
      },
    });
  };

  const externalDraftPreview = useMemo<ExternalDraftPreview | null>(() => {
    if (
      !pendingConfirmation ||
      pendingConfirmation.type !== 'create_combined' ||
      pendingConfirmation.includeCalendar === false
    ) {
      return null;
    }
    const cal = pendingConfirmation.calendarDraft;
    if (!cal?.date || !cal.startTime || !cal.endTime) {
      return null;
    }
    return {
      title: cal.title,
      date: cal.date,
      startTime: cal.startTime,
      endTime: cal.endTime,
      colorId: cal.colorId,
      workType: cal.workType,
    };
  }, [pendingConfirmation]);

  return (
    <div className="min-h-dvh flex flex-col bg-[#F7F7F6] dark:bg-[#0C0E13] text-[#18181B] dark:text-[#F4F4F5]">
      <TopBar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        user={effectiveUser}
        needsAuth={needsAuth}
        isLoggingIn={isLoggingIn}
        isDark={isDark}
        onToggleDark={() => setIsDark((d) => !d)}
        onLogin={handleLogin}
        onLogout={handleLogout}
      />

      <main className="flex-1 w-full max-w-[1620px] mx-auto pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-6 xl:px-8 pt-3.5 sm:py-4 pb-[calc(1.75rem+env(safe-area-inset-bottom))] space-y-4">
        {workspaceError && (
          <div
            role="alert"
            className="bg-[#FEF2F2] dark:bg-[#7F1D1D]/25 border border-[#FECACA] dark:border-[#7F1D1D] text-[#B91C1C] dark:text-[#FCA5A5] text-xs px-4 py-2.5 rounded-xl flex items-center justify-between gap-3"
          >
            <span>{workspaceError}</span>
            <button
              type="button"
              onClick={() => setWorkspaceError(null)}
              className="font-medium underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeSection === 'overview' && (
          <div key="view-overview" className="cadence-fade-in space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px] gap-4 items-start lg:items-stretch">
              {/* Left: Wide Google Calendar Window (with inset expand option) */}
              <div ref={calendarContainerRef} className="min-w-0 scroll-mt-16">
                <CalendarOverview
                  events={displayEvents}
                  calendarTasks={tasks}
                  taskHistory={taskHistory}
                  submissionAssignments={assignments}
                  modules={modules}
                  todayKey={todayKey}
                  isLoading={isLoadingCalendar}
                  isConnected={Boolean(effectiveUser)}
                  externalDraftPreview={externalDraftPreview}
                  placementDraft={pendingCalendarPlacement}
                  onStartPlacement={activateUpcomingPlacement}
                  onCancelPlacement={() => setPendingCalendarPlacement(null)}
                  onRefresh={handleRefreshCalendar}
                  onRangeChange={handleCalendarRangeChange}
                  onOpenNewEvent={handleOpenManualNewEvent}
                  onQuickSaveEvent={handleQuickSaveCalendarBlock}
                  onRescheduleEvent={handleRescheduleCalendarEvent}
                  onRequestDeleteEvent={handleRequestDeleteEvent}
                />
              </div>

              {/* Right: Clean Linear Panel matched to calendar height so lists breathe before scrolling */}
              <div className="min-w-0 lg:relative">
                <div className="lg:absolute lg:inset-0 bg-white dark:bg-[#13161E] border border-[#E5E5E3] dark:border-[#232734] rounded-xl flex flex-col overflow-hidden">
                  <div className="flex-1 min-h-0 lg:overflow-y-auto divide-y divide-[#EAEAE8] dark:divide-[#232734]">
                  <DualChecklists
                    tasks={tasks}
                    modules={modules}
                    exams={displayExams}
                    historyCount={taskHistory.length}
                    isLoading={isLoadingTasks}
                    todayKey={todayKey}
                    overdueTaskIds={overdueTaskIds}
                    onAddTask={handleOpenAddTask}
                    onToggleTask={handleToggleChecklistTask}
                    onDeleteTask={handleDeleteChecklistTask}
                    onStartRescheduleTask={handleStartRescheduleTask}
                    onOpenHistory={() => setIsHistoryOpen(true)}
                    onOpenCanvasImport={() => setActiveSection('canvas')}
                  />

                  <CanvasAssignments
                    assignments={assignments}
                    exams={displayExams}
                    modules={modules}
                    tasks={tasks}
                    taskHistory={taskHistory}
                    hasCustomPasted={hasCustomPastedCanvas}
                    compact
                    embedded
                    readOnly
                    showImportButton={false}
                    onOpenImportPage={() => setActiveSection('canvas')}
                    onScheduleStudyBlock={handleScheduleCanvasStudyBlock}
                    onScheduleExamPrepBlock={handleScheduleExamPrepBlock}
                    onAddManualAssignment={handleAddManualAssignment}
                    onToggleAssignmentSubmitted={handleToggleAssignmentSubmitted}
                    onUpdateAssignmentNote={handleUpdateAssignmentNote}
                    onDeleteAssignment={handleDeleteAssignment}
                    onAddManualExam={handleAddManualExam}
                    onUpdateExam={handleUpdateExam}
                    onDeleteExam={handleDeleteExam}
                  />
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom insights row: adapts cleanly across all screen widths and when Habits is folded */}
            <div
              className={`grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch ${
                habitsPausedSince === null
                  ? 'xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_420px]'
                  : ''
              }`}
            >
              <div className="min-w-0 flex flex-col">
                <OverallProgressCard
                  summary={weeklyProgress}
                  weekDates={currentWeekDates}
                  todayKey={todayKey}
                  onOpenHistory={() => setIsProgressHistoryOpen(true)}
                />
              </div>
              <div className="min-w-0 flex flex-col">
                <MindsetTrackerCard
                  logs={mindsetLogs}
                  weekDates={currentWeekDates}
                  todayKey={todayKey}
                  onSaveLog={handleSaveMindsetLog}
                  onOpenHistory={() => setIsMindsetHistoryOpen(true)}
                />
              </div>
              <div
                className={`flex flex-col min-w-0 w-full self-start ${
                  habitsPausedSince === null
                    ? 'md:col-span-2 xl:col-span-1'
                    : 'md:col-span-2 order-last'
                }`}
              >
                <HabitTrackerCard
                  habits={habits}
                  habitLogs={habitLogs}
                  scheduleOverrides={habitScheduleOverrides}
                  todayKey={todayKey}
                  pausedSince={habitsPausedSince}
                  pausedDates={habitPausedDates}
                  onToggleEnabled={handleToggleHabitsEnabled}
                  onToggleHabit={handleToggleHabit}
                  onToggleScheduleDate={handleToggleHabitScheduleDate}
                  onOpenEditor={() => setIsHabitEditorOpen(true)}
                  onOpenHistory={() => setIsHabitHistoryOpen(true)}
                />
              </div>
            </div>
          </div>
        )}

        {activeSection === 'canvas' && (
          <div key="view-canvas" className="cadence-fade-in max-w-4xl mx-auto" data-testid="canvas-aligned-column">
            <Suspense fallback={null}>
              <CanvasImportPage
                assignments={assignments}
                exams={displayExams}
                modules={modules}
                tasks={tasks}
                taskHistory={taskHistory}
                hasCustomPasted={hasCustomPastedCanvas}
                isResetting={isResettingModule}
                ingestError={ingestError}
                resetNotice={resetNotice}
                lastSummary={lastIngestSummary}
                onImportJson={handleImportJson}
                onResetForNextModule={handleResetForNextModule}
                onChangeModules={setModules}
                onScheduleStudyBlock={handleScheduleCanvasStudyBlock}
                onScheduleExamPrepBlock={handleScheduleExamPrepBlock}
                onAddManualAssignment={handleAddManualAssignment}
                onToggleAssignmentSubmitted={handleToggleAssignmentSubmitted}
                onUpdateAssignmentNote={handleUpdateAssignmentNote}
                onDeleteAssignment={handleDeleteAssignment}
                onAddManualExam={handleAddManualExam}
                onUpdateExam={handleUpdateExam}
                onDeleteExam={handleDeleteExam}
              />
            </Suspense>
          </div>
        )}
      </main>

      {pendingConfirmation && (
        <Suspense fallback={null}>
          <ConfirmActionModal
            pending={pendingConfirmation}
            modules={modules}
            isSubmitting={isConfirmingAction}
            onCancel={() => setPendingConfirmation(null)}
            onConfirm={handleExecuteConfirmation}
            onPlaceOnCalendar={(draft) => activateUpcomingPlacement(draft)}
          />
        </Suspense>
      )}

      {isHistoryOpen && (
        <Suspense fallback={null}>
          <TaskHistoryModal
            isOpen={isHistoryOpen}
            entries={taskHistory}
            modules={modules}
            onClose={() => setIsHistoryOpen(false)}
            onRescheduleEntry={handleRescheduleHistoryEntry}
            onDeleteEntry={handleDeleteHistoryEntry}
          />
        </Suspense>
      )}

      {isProgressHistoryOpen && (
        <Suspense fallback={null}>
          <ProgressHistoryModal
            isOpen={isProgressHistoryOpen}
            tasks={tasks}
            taskHistory={taskHistory}
            assignments={assignments}
            todayKey={todayKey}
            resetAt={progressResetAt}
            onClose={() => setIsProgressHistoryOpen(false)}
            onResetProgress={handleResetWeeklyProgress}
          />
        </Suspense>
      )}

      {isMindsetHistoryOpen && (
        <Suspense fallback={null}>
          <MindsetHistoryModal
            isOpen={isMindsetHistoryOpen}
            logs={mindsetLogs}
            onClose={() => setIsMindsetHistoryOpen(false)}
            onResetLogs={handleResetMindsetLogs}
          />
        </Suspense>
      )}

      {isHabitHistoryOpen && (
        <Suspense fallback={null}>
          <HabitHistoryModal
            isOpen={isHabitHistoryOpen}
            habits={habits}
            habitLogs={habitLogs}
            scheduleOverrides={habitScheduleOverrides}
            pausedDates={habitPausedDates}
            pausedSince={habitsPausedSince}
            onClose={() => setIsHabitHistoryOpen(false)}
            onResetHistory={handleResetHabitLogs}
          />
        </Suspense>
      )}

      {isHabitEditorOpen && (
        <Suspense fallback={null}>
          <HabitScheduleModal
            isOpen={isHabitEditorOpen}
            habits={habits}
            scheduleOverrides={habitScheduleOverrides}
            todayKey={todayKey}
            onClose={() => setIsHabitEditorOpen(false)}
            onToggleWeekday={handleToggleHabitWeekday}
            onToggleDate={handleToggleHabitScheduleDate}
            onAddHabit={(name, days) => handleAddHabit(name, days)}
            onDeleteHabit={handleDeleteHabit}
          />
        </Suspense>
      )}

      {isMissedModalOpen && (
        <Suspense fallback={null}>
          <MissedTasksModal
            isOpen={isMissedModalOpen}
            tasks={overdueReviewTasks}
            onDeleteTask={deleteTaskImmediately}
            onDismiss={dismissMissedReview}
          />
        </Suspense>
      )}
    </div>
  );
}
