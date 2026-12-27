import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CalendarOverview,
  type CalendarNewEventPrefill,
  type ExternalDraftPreview,
  type QuickCalendarBlockDraft,
} from './components/CalendarOverview';
import { CanvasAssignments } from './components/CanvasAssignments';
import {
  CanvasImportPage,
  type IngestSummary,
} from './components/CanvasImportPage';
import { ConfirmActionModal } from './components/ConfirmActionModal';
import { DualChecklists } from './components/DualChecklists';
import { HabitTrackerCard } from './components/HabitTrackerCard';
import { MindsetHistoryModal } from './components/MindsetHistoryModal';
import { MindsetTrackerCard } from './components/MindsetTrackerCard';
import { OverallProgressCard } from './components/OverallProgressCard';
import { QuickCommandBar } from './components/QuickCommandBar';
import { TaskHistoryModal } from './components/TaskHistoryModal';
import { TopBar } from './components/TopBar';
import { createDefaultHabits } from './data/defaultHabits';
import {
  buildHabitLogsMap,
  buildHabitOverridesMap,
  buildProfileFingerprint,
  buildRecordMap,
  ensureUserWorkspaceInitialized,
  serial,
  stripImmutableFields,
  subscribeToCloudWorkspace,
  syncSubcollectionDiff,
  toFirestoreDocId,
  writeProfileUpdate,
  type CloudProfileMeta,
} from './services/cloudSync';
import {
  clearCachedAccessToken,
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './services/googleAuth';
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
import { parseManualCanvasJson } from './utils/manualImport';
import {
  autoColorizeCalendarEvents,
  buildAutonomousPlan,
  computeWeeklyProgress,
  ensureDistinctSubjectColors,
  filterOutModuleCalendarEvents,
  formatRRuleHuman,
  formatWorkTypeLabel,
  GENERAL_EVENT_COLOR_ID,
  getHabitScheduleOverrideKey,
  getWeekDates,
  hasMeaningfulDescription,
  inferEventContext,
  inferWorkTypeFromText,
  matchSubjectInModules,
  mergeCalendarAndStoredExams,
  resolveDraftClassification,
  resolveStudyBlockColorId,
  sortAssignmentsByDue,
  sortExamsByDate,
  syncCompletedAssignmentsToHistory,
  syncCompletedTasksToHistory,
  toLocalDateKey,
} from './utils/schedule';

const STORAGE_KEYS = {
  theme: 'cadence-theme',
  modules: 'cadence-modules-v1',
  assignments: 'cadence-assignments-v1',
  exams: 'cadence-exams-v1',
  dismissedExams: 'cadence-dismissed-exams-v1',
  hasCustomImport: 'cadence-has-custom-import-v1',
  taskHistory: 'cadence-task-history-v1',
  mindsetLogs: 'cadence-mindset-logs-v1',
  habits: 'cadence-habits-v1',
  habitLogs: 'cadence-habit-logs-v1',
  habitsPausedSince: 'cadence-habits-paused-since-v1',
  habitPausedDates: 'cadence-habit-paused-dates-v1',
  habitScheduleOverrides: 'cadence-habit-schedule-overrides-v1',
} as const;

function getTodayDateString(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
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

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('overview');

  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(STORAGE_KEYS.theme) === 'dark';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      window.localStorage.setItem(STORAGE_KEYS.theme, isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', isDark ? '#13161E' : '#FFFFFF');
    }
    const statusMeta = document.querySelector(
      'meta[name="apple-mobile-web-app-status-bar-style"]'
    );
    if (statusMeta) {
      statusMeta.setAttribute('content', isDark ? 'black-translucent' : 'default');
    }
  }, [isDark]);

  // Google Workspace Auth + persisted Firebase Auth (for live Firestore cloud sync)
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [isCloudReady, setIsCloudReady] = useState(false);

  // Calendar & Tasks state (no placeholder data — populated from Google Workspace or user actions)
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [isLoadingCalendar, setIsLoadingCalendar] = useState(false);
  const [tasks, setTasks] = useState<TodoTaskItem[]>([]);
  const [taskListIds, setTaskListIds] = useState<Record<ChecklistCategory, string>>({
    daily_life: 'preview-daily',
    study_uni: 'preview-study',
  });
  const [isLoadingTasks, setIsLoadingTasks] = useState(false);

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

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.modules, JSON.stringify(modules));
    } catch {
      // ignore storage errors
    }
  }, [modules]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.assignments,
        JSON.stringify(assignments)
      );
    } catch {
      // ignore storage errors
    }
  }, [assignments]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.exams, JSON.stringify(exams));
    } catch {
      // ignore storage errors
    }
  }, [exams]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.dismissedExams,
        JSON.stringify(Array.from(dismissedExamIds))
      );
    } catch {
      // ignore storage errors
    }
  }, [dismissedExamIds]);

  useEffect(() => {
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

  // Confirmation Modal state
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const [isConfirmingAction, setIsConfirmingAction] = useState(false);

  // Persistent All-Time Completed Task History
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isMindsetHistoryOpen, setIsMindsetHistoryOpen] = useState(false);
  const [taskHistory, setTaskHistory] = useState<TaskHistoryEntry[]>(() => {
    const saved = loadJsonFromStorage<TaskHistoryEntry[]>(STORAGE_KEYS.taskHistory);
    return Array.isArray(saved) ? saved : [];
  });

  useEffect(() => {
    setTaskHistory((prev) => syncCompletedTasksToHistory(tasks, prev));
  }, [tasks]);

  useEffect(() => {
    setTaskHistory((prev) => syncCompletedAssignmentsToHistory(assignments, prev));
  }, [assignments]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.taskHistory,
        JSON.stringify(taskHistory)
      );
    } catch {
      // ignore storage errors
    }
  }, [taskHistory]);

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

  useEffect(() => {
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

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.habits, JSON.stringify(habits));
    } catch {
      // ignore storage errors
    }
  }, [habits]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.habitLogs, JSON.stringify(habitLogs));
    } catch {
      // ignore storage errors
    }
  }, [habitLogs]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.habitsPausedSince,
        JSON.stringify(habitsPausedSince)
      );
    } catch {
      // ignore storage errors
    }
  }, [habitsPausedSince]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.habitPausedDates,
        JSON.stringify(habitPausedDates)
      );
    } catch {
      // ignore storage errors
    }
  }, [habitPausedDates]);

  useEffect(() => {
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
      const overrideKey = getHabitScheduleOverrideKey(habitId, dateKey);
      setHabitScheduleOverrides((prev) => ({
        ...prev,
        [overrideKey]: nextScheduled,
      }));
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
    []
  );

  const handleAddHabit = useCallback((name: string, days: number[]) => {
    setHabits((prev) => [
      ...prev,
      {
        id: `habit-${Date.now()}`,
        name: name.trim(),
        days,
      },
    ]);
  }, []);

  const handleUpdateHabitDays = useCallback((habitId: string, days: number[]) => {
    setHabits((prev) =>
      prev.map((h) => (h.id === habitId ? { ...h, days } : h))
    );
  }, []);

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
        new Date(`${todayKey}T12:00:00`)
      ),
    [currentWeekDates, tasks, taskHistory, assignments, todayKey]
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
      options?: { forceRefreshCalendars?: boolean }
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
      const handleErr = (err: unknown) => {
        if (err instanceof GoogleApiAuthError) {
          if (!hadAuthError) {
            hadAuthError = true;
            clearCachedAccessToken();
            clearGoogleCalendarListCache();
            fetchedCalendarWindowRef.current = null;
            setNeedsAuth(true);
            setWorkspaceError(err.message);
          }
        } else if (!silent) {
          setWorkspaceError(
            err instanceof Error
              ? err.message
              : 'Unable to sync Google Calendar or Tasks.'
          );
        }
      };

      // Fetch calendar and tasks independently so calendar events render immediately
      // without waiting for Google Tasks round-trips.
      const calPromise = fetchGoogleCalendarEvents(token, fetchRange, {
        forceRefreshCalendars: options?.forceRefreshCalendars,
      })
        .then((calResult) => {
          setEvents(calResult.events);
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

      const tasksPromise = ensureDualGoogleTaskLists(token)
        .then(async (listIds) => {
          setTaskListIds(listIds);
          const googleTasks = await fetchGoogleTasks(token, listIds);
          setTasks(googleTasks);
        })
        .catch(handleErr)
        .finally(() => {
          if (!silent) setIsLoadingTasks(false);
        });

      await Promise.all([calPromise, tasksPromise]);
      if (!hadAuthError) {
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
    }),
    [hasCustomPastedCanvas, habitsPausedSince, habitPausedDates, dismissedExamIdsList]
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

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setNeedsAuth(false);
        setAuthReady(true);
        void loadGoogleWorkspaceData(accessToken);
      },
      () => {
        setNeedsAuth(true);
        setAuthReady(true);
      },
      (firebaseUser) => {
        setUser(firebaseUser);
        setAuthReady(true);
      }
    );

    return () => unsubscribe();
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
            setTaskHistory(items);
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

  // Debounced, no-op-guarded Firestore diff writers (never write on keystrokes)
  useEffect(() => {
    if (!cloudUid || !user || !isCloudReady || !loadedSlicesRef.current.has('profile')) return;
    const nextHash = buildProfileFingerprint(profileMeta);
    if (nextHash === cloudProfileHashRef.current) return;
    const timer = window.setTimeout(() => {
      void writeProfileUpdate(user, profileMeta)
        .then(() => {
          cloudProfileHashRef.current = nextHash;
        })
        .catch(handleCloudWriteError);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [cloudUid, user, isCloudReady, profileMeta, handleCloudWriteError]);

  useEffect(() => {
    if (!cloudUid || !isCloudReady || !loadedSlicesRef.current.has('modules')) return;
    const timer = window.setTimeout(() => {
      const nextMap = buildRecordMap(cloudUid, modules, (m) => toFirestoreDocId(m.id), serial.module);
      const prevMap = cloudModulesMapRef.current;
      void syncSubcollectionDiff(cloudUid, 'modules', prevMap, nextMap, (p) =>
        stripImmutableFields(p)
      )
        .then(() => {
          cloudModulesMapRef.current = nextMap;
        })
        .catch(handleCloudWriteError);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cloudUid, isCloudReady, modules, handleCloudWriteError]);

  useEffect(() => {
    if (!cloudUid || !isCloudReady || !loadedSlicesRef.current.has('assignments')) return;
    const timer = window.setTimeout(() => {
      const nextMap = buildRecordMap(cloudUid, assignments, (a) => toFirestoreDocId(a.id), serial.assignment);
      const prevMap = cloudAssignmentsMapRef.current;
      void syncSubcollectionDiff(cloudUid, 'assignments', prevMap, nextMap, (p) =>
        stripImmutableFields(p)
      )
        .then(() => {
          cloudAssignmentsMapRef.current = nextMap;
        })
        .catch(handleCloudWriteError);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [cloudUid, isCloudReady, assignments, handleCloudWriteError]);

  useEffect(() => {
    if (!cloudUid || !isCloudReady || !loadedSlicesRef.current.has('exams')) return;
    const timer = window.setTimeout(() => {
      const nextMap = buildRecordMap(cloudUid, exams, (e) => toFirestoreDocId(e.id), serial.exam);
      const prevMap = cloudExamsMapRef.current;
      void syncSubcollectionDiff(cloudUid, 'exams', prevMap, nextMap, (p) =>
        stripImmutableFields(p)
      )
        .then(() => {
          cloudExamsMapRef.current = nextMap;
        })
        .catch(handleCloudWriteError);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cloudUid, isCloudReady, exams, handleCloudWriteError]);

  useEffect(() => {
    if (!cloudUid || !isCloudReady || !loadedSlicesRef.current.has('habits')) return;
    const timer = window.setTimeout(() => {
      const nextMap = buildRecordMap(cloudUid, habits, (h) => toFirestoreDocId(h.id), serial.habit);
      const prevMap = cloudHabitsMapRef.current;
      void syncSubcollectionDiff(cloudUid, 'habits', prevMap, nextMap, (p) =>
        stripImmutableFields(p)
      )
        .then(() => {
          cloudHabitsMapRef.current = nextMap;
        })
        .catch(handleCloudWriteError);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cloudUid, isCloudReady, habits, handleCloudWriteError]);

  useEffect(() => {
    if (!cloudUid || !isCloudReady || !loadedSlicesRef.current.has('habitLogs')) return;
    const timer = window.setTimeout(() => {
      const nextMap = buildHabitLogsMap(cloudUid, habitLogs);
      const prevMap = cloudHabitLogsMapRef.current;
      void syncSubcollectionDiff(cloudUid, 'habitLogs', prevMap, nextMap, (p) =>
        stripImmutableFields(p, ['date'])
      )
        .then(() => {
          cloudHabitLogsMapRef.current = nextMap;
        })
        .catch(handleCloudWriteError);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [cloudUid, isCloudReady, habitLogs, handleCloudWriteError]);

  useEffect(() => {
    if (!cloudUid || !isCloudReady || !loadedSlicesRef.current.has('habitOverrides')) return;
    const timer = window.setTimeout(() => {
      const nextMap = buildHabitOverridesMap(cloudUid, habitScheduleOverrides);
      const prevMap = cloudHabitOverridesMapRef.current;
      void syncSubcollectionDiff(cloudUid, 'habitOverrides', prevMap, nextMap, (p) =>
        stripImmutableFields(p, ['habitId', 'date'])
      )
        .then(() => {
          cloudHabitOverridesMapRef.current = nextMap;
        })
        .catch(handleCloudWriteError);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [cloudUid, isCloudReady, habitScheduleOverrides, handleCloudWriteError]);

  useEffect(() => {
    if (!cloudUid || !isCloudReady || !loadedSlicesRef.current.has('mindsetLogs')) return;
    const timer = window.setTimeout(() => {
      const nextMap = buildRecordMap(cloudUid, mindsetLogs, (m) => m.date, serial.mindset);
      const prevMap = cloudMindsetLogsMapRef.current;
      void syncSubcollectionDiff(cloudUid, 'mindsetLogs', prevMap, nextMap, (p) =>
        stripImmutableFields(p, ['date'])
      )
        .then(() => {
          cloudMindsetLogsMapRef.current = nextMap;
        })
        .catch(handleCloudWriteError);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cloudUid, isCloudReady, mindsetLogs, handleCloudWriteError]);

  useEffect(() => {
    if (!cloudUid || !isCloudReady || !loadedSlicesRef.current.has('taskHistory')) return;
    const timer = window.setTimeout(() => {
      const nextMap = buildRecordMap(cloudUid, taskHistory, (t) => toFirestoreDocId(t.id), serial.taskHistory);
      const prevMap = cloudTaskHistoryMapRef.current;
      void syncSubcollectionDiff(cloudUid, 'taskHistory', prevMap, nextMap, (p) =>
        stripImmutableFields(p)
      )
        .then(() => {
          cloudTaskHistoryMapRef.current = nextMap;
        })
        .catch(handleCloudWriteError);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [cloudUid, isCloudReady, taskHistory, handleCloudWriteError]);

  // Two-way automatic background sync when returning to tab or periodically while connected
  useEffect(() => {
    if (!isGoogleConnected) return;

    const triggerSilentSync = async () => {
      if (Date.now() - lastSyncAtRef.current < 2_000) return;
      const token = await getAccessToken();
      if (token) {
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

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void triggerSilentSync();
      }
    }, 20_000);

    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [isGoogleConnected, loadGoogleWorkspaceData]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setWorkspaceError(null);
    try {
      const res = await googleSignIn('zidansaeb73@gmail.com');
      if (res) {
        setUser(res.user);
        setNeedsAuth(false);
        await loadGoogleWorkspaceData(res.accessToken);
      }
    } catch (err: unknown) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    clearGoogleCalendarListCache();
    fetchedCalendarWindowRef.current = null;
    setUser(null);
    setNeedsAuth(true);
    setEvents([]);
    setTasks([]);
  };

  const handleRefreshCalendar = async (range?: { timeMin: string; timeMax: string }) => {
    if (range) {
      activeRangeRef.current = range;
    }
    const token = await getAccessToken();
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
      const token = await getAccessToken();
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
        const calResult = await fetchGoogleCalendarEvents(token, {
          timeMin: new Date(fetchMin).toISOString(),
          timeMax: new Date(fetchMax).toISOString(),
        });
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
  const handleImportJson = (rawJson: string): boolean => {
    setIngestError(null);
    setResetNotice(null);
    setLastIngestSummary(null);

    try {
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
      const token = isGoogleConnected ? await getAccessToken() : null;
      if (token) {
        const studyGoogleTasks = tasks.filter(
          (t) =>
            t.category === 'study_uni' &&
            t.source === 'google' &&
            Boolean(t.taskListId)
        );
        for (const t of studyGoogleTasks) {
          await deleteGoogleTask(token, t.taskListId!, t.id);
        }
      }

      setModules([]);
      setAssignments([]);
      setExams([]);
      setDismissedExamIds(new Set());
      setTasks((prev) => prev.filter((t) => t.category !== 'study_uni'));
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
    setAssignments((prev) =>
      prev.map((a) => {
        if (a.id !== assignmentId) return a;
        const nextSubmitted = !a.submitted;
        return {
          ...a,
          submitted: nextSubmitted,
          submittedAt: nextSubmitted ? nowIso : undefined,
        };
      })
    );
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
    const dateVal = prefill?.date ?? today;
    const hasExplicitSlot = Boolean(prefill?.startTime && prefill?.endTime);
    const titleVal = prefill?.title ?? '';
    const cls = resolveDraftClassification(titleVal, modules, {
      forcedCategory: prefill?.categoryLocked ? prefill.category : undefined,
      forcedWorkType: prefill?.workTypeLocked ? prefill.workType : undefined,
    });
    const includeTask = cls.isStudy ? true : prefill?.includeTask ?? true;
    setPendingConfirmation({
      type: 'create_combined',
      title: 'Add to Cadence',
      description: '',
      confirmLabel: 'Save',
      lockedContext: 'general',
      initialCategoryLocked: Boolean(prefill?.categoryLocked),
      includeCalendar: true,
      includeTask,
      calendarDraft: {
        title: titleVal,
        date: dateVal,
        startTime: prefill?.startTime ?? '',
        endTime: prefill?.endTime ?? '',
        isAllDay: false,
        isReminder: cls.isStudy ? false : !hasExplicitSlot,
        location: '',
        description: '',
        recurrenceFrequency: 'none',
        colorId: cls.colorId,
        workType: cls.workType,
        subjectId: cls.subjectId,
      },
      taskDraft: {
        title: titleVal,
        notes: '',
        dueDate: dateVal,
        category: cls.category,
        workType: cls.workType,
        subjectId: cls.subjectId,
      },
    });
  };

  const handleRequestDeleteEvent = (ev: CalendarEventItem) => {
    setPendingConfirmation({
      type: 'delete_calendar_event',
      title: 'Delete Calendar Event?',
      description:
        ev.source === 'google'
          ? `Are you sure you want to permanently delete "${ev.title}" from your Google Calendar?`
          : `Remove "${ev.title}" from your schedule?`,
      confirmLabel: 'Delete Event',
      isDestructive: true,
      targetEvent: ev,
    });
  };

  // Unified To-Do Quick-Add: automatically classifies Daily Uni Life vs Study & Work
  const handleAddChecklistTask = (
    category: ChecklistCategory,
    title: string
  ) => {
    const cls = resolveDraftClassification(title, modules, {
      forcedCategory: category,
    });
    const dateVal = cls.isStudy ? '' : getTodayDateString();

    setPendingConfirmation({
      type: 'create_combined',
      title: cls.isStudy
        ? cls.workType === 'assignment'
          ? 'Add Work Session'
          : 'Add Study Session'
        : 'Add Daily Task',
      description: '',
      confirmLabel: 'Save',
      lockedContext: 'general',
      includeCalendar: true,
      includeTask: true,
      calendarDraft: {
        title,
        date: dateVal,
        startTime: '',
        endTime: '',
        isAllDay: false,
        isReminder: !cls.isStudy,
        location: '',
        description: '',
        recurrenceFrequency: 'none',
        colorId: cls.colorId,
        workType: cls.workType,
        subjectId: cls.subjectId,
      },
      taskDraft: {
        title,
        notes: '',
        dueDate: dateVal,
        category: cls.category,
        workType: cls.workType,
        subjectId: cls.subjectId,
      },
    });
  };

  const handleAddAutoChecklistTask = (title: string) => {
    const ctx = inferEventContext(title, modules);
    handleAddChecklistTask(ctx.category, title);
  };

  // Top big bar entry: opens decision modal (Study & Work always saves to both Calendar & To-Do)
  const handleQuickBarSubmit = (text: string) => {
    const cls = resolveDraftClassification(text, modules);
    const dateVal = cls.isStudy ? '' : getTodayDateString();

    setPendingConfirmation({
      type: 'create_combined',
      title: 'Add to Cadence',
      description: '',
      confirmLabel: 'Save',
      lockedContext: 'general',
      includeCalendar: true,
      includeTask: true,
      calendarDraft: {
        title: text,
        date: dateVal,
        startTime: '',
        endTime: '',
        isAllDay: false,
        isReminder: !cls.isStudy,
        location: '',
        description: '',
        recurrenceFrequency: 'none',
        colorId: cls.colorId,
        workType: cls.workType,
        subjectId: cls.subjectId,
      },
      taskDraft: {
        title: text,
        notes: '',
        dueDate: dateVal,
        category: cls.category,
        workType: cls.workType,
        subjectId: cls.subjectId,
      },
    });
  };

  const handleToggleChecklistTask = useCallback(
    async (task: TodoTaskItem) => {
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

      if (task.source === 'google' && isGoogleConnected && task.taskListId) {
        try {
          const token = await getAccessToken();
          if (!token) {
            throw new GoogleApiAuthError();
          }
          await toggleGoogleTask(token, task.taskListId, task.id, nextCompleted);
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
        }
      }
    },
    [isGoogleConnected]
  );

  const handleDeleteChecklistTask = (task: TodoTaskItem) => {
    setPendingConfirmation({
      type: 'delete_task',
      title: 'Delete Task?',
      description:
        task.source === 'google'
          ? `Permanently delete "${task.title}" from Google Tasks?`
          : `Remove "${task.title}" from your checklist?`,
      confirmLabel: 'Delete Task',
      isDestructive: true,
      targetTask: task,
    });
  };

  const handleScheduleTaskBlock = (task: TodoTaskItem) => {
    const isStudy = task.category === 'study_uni';
    const matched = isStudy
      ? matchSubjectInModules(
          `${task.title} ${task.notes ?? ''}`,
          modules,
          task.subjectId
        )
      : null;
    const rawWorkType = isStudy
      ? task.workType ?? inferWorkTypeFromText(`${task.title} ${task.notes ?? ''}`)
      : undefined;
    const workType =
      isStudy && rawWorkType
        ? rawWorkType === 'assignment'
          ? 'assignment'
          : 'study'
        : undefined;
    const colorId =
      isStudy && workType
        ? resolveStudyBlockColorId(workType, matched?.subject, matched?.module)
        : GENERAL_EVENT_COLOR_ID;
    const label = workType ? formatWorkTypeLabel(workType) : 'Daily';
    const subjectLabel = matched?.subject.name || matched?.subject.code || null;
    const dailyDefaultDate = task.due ? task.due.slice(0, 10) : getTodayDateString();

    setPendingConfirmation({
      type: 'create_combined',
      title: isStudy
        ? workType === 'assignment'
          ? 'Schedule Work Session'
          : 'Schedule Study Session'
        : 'Schedule Daily Task',
      description: subjectLabel
        ? `Color-coded ${label.toLowerCase()} block for ${subjectLabel}.`
        : isStudy
        ? `Add a color-coded ${label.toLowerCase()} block to your calendar.`
        : 'Set this task generally over the day or at a specific time.',
      confirmLabel: 'Save to Calendar',
      lockedContext: isStudy ? 'study_task' : 'daily_task',
      includeCalendar: true,
      includeTask: false,
      calendarDraft: {
        title: task.title,
        date: isStudy ? '' : dailyDefaultDate,
        startTime: '',
        endTime: '',
        isAllDay: false,
        isReminder: !isStudy,
        location: '',
        description: task.notes ?? '',
        recurrenceFrequency: 'none',
        colorId,
        workType,
        subjectId: matched?.subject.id,
      },
      taskDraft: {
        title: task.title,
        notes: task.notes ?? '',
        dueDate: isStudy ? (task.due ? task.due.slice(0, 10) : '') : dailyDefaultDate,
        category: task.category,
        workType,
        subjectId: matched?.subject.id,
      },
    });
  };

  const handleScheduleCanvasStudyBlock = (assignment: CanvasAssignmentItem) => {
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
    const subjectLabel = matched?.subject.name || matched?.subject.code || assignment.courseCode;
    const cleanTitle = assignment.title.trim() || assignment.courseCode;
    const shortDescription = assignment.hasDescription
      ? assignment.plainDescription.slice(0, 200)
      : '';

    setPendingConfirmation({
      type: 'create_combined',
      title: 'Schedule Work Session',
      description: `Schedule a work session for ${subjectLabel}.`,
      confirmLabel: 'Save',
      lockedContext: 'assignment',
      includeCalendar: true,
      includeTask: true,
      calendarDraft: {
        title: cleanTitle,
        date: '',
        startTime: '',
        endTime: '',
        isAllDay: false,
        isReminder: false,
        location: '',
        description: shortDescription,
        recurrenceFrequency: 'none',
        colorId,
        workType,
        subjectId: matched?.subject.id,
      },
      taskDraft: {
        title: cleanTitle,
        notes: shortDescription,
        dueDate: assignment.dueAt ? assignment.dueAt.slice(0, 10) : '',
        category: 'study_uni',
        workType,
        subjectId: matched?.subject.id,
      },
    });
  };

  const handleScheduleExamPrepBlock = (exam: ExamItem) => {
    const matched = matchSubjectInModules(
      `${exam.courseCode} ${exam.courseName} ${exam.title}`,
      modules,
      exam.subjectId
    );
    const colorId = resolveStudyBlockColorId('study', matched?.subject, matched?.module);
    const subjectLabel = matched?.subject.name || matched?.subject.code || exam.courseCode;
    const prepTitle = `Prep: ${exam.title.trim() || exam.courseCode}`;

    setPendingConfirmation({
      type: 'create_combined',
      title: 'Schedule Exam Prep',
      description: `Schedule exam prep for ${subjectLabel}.`,
      confirmLabel: 'Save',
      lockedContext: 'exam_prep',
      includeCalendar: true,
      includeTask: true,
      calendarDraft: {
        title: prepTitle,
        date: '',
        startTime: '',
        endTime: '',
        isAllDay: false,
        isReminder: false,
        location: exam.location ?? '',
        description: exam.isRetake ? 'Retake exam preparation' : 'Exam preparation',
        recurrenceFrequency: 'none',
        colorId,
        workType: 'study',
        subjectId: matched?.subject.id,
      },
      taskDraft: {
        title: prepTitle,
        notes: exam.location ? `Exam room: ${exam.location}` : '',
        dueDate: exam.dateTime ? exam.dateTime.slice(0, 10) : '',
        category: 'study_uni',
        workType: 'study',
        subjectId: matched?.subject.id,
      },
    });
  };

  const handleExecuteConfirmation = async (confirmed: PendingConfirmation) => {
    setIsConfirmingAction(true);
    setWorkspaceError(null);

    try {
      const token = isGoogleConnected ? await getAccessToken() : null;

      const shouldCreateCalendar =
        confirmed.type === 'create_calendar_event' ||
        (confirmed.type === 'create_combined' && Boolean(confirmed.includeCalendar));
      const shouldCreateTask =
        confirmed.type === 'create_task' ||
        (confirmed.type === 'create_combined' && Boolean(confirmed.includeTask));

      let activeListIds = taskListIds;
      if (token && shouldCreateTask && confirmed.taskDraft) {
        if (activeListIds[confirmed.taskDraft.category].startsWith('preview-')) {
          activeListIds = await ensureDualGoogleTaskLists(token);
          setTaskListIds(activeListIds);
        }
      }

      let createdTaskItem: TodoTaskItem | undefined;
      if (shouldCreateTask && confirmed.taskDraft) {
        const draft = confirmed.taskDraft;
        if (token) {
          const listId = activeListIds[draft.category];
          const created = await createGoogleTask(token, listId, draft.category, draft);
          createdTaskItem = {
            ...created,
            workType: draft.workType,
            subjectId: draft.subjectId,
          };
        } else {
          createdTaskItem = {
            id: `preview-task-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            title: draft.title,
            notes: draft.notes || undefined,
            due: draft.dueDate || undefined,
            completed: false,
            category: draft.category,
            workType: draft.workType,
            subjectId: draft.subjectId,
            source: 'preview',
            updatedAt: new Date().toISOString(),
          };
        }
      }

      let createdCalId: string | undefined;
      if (shouldCreateCalendar && confirmed.calendarDraft) {
        const draft = confirmed.calendarDraft;
        if (token) {
          const created = await createGoogleCalendarEvent(token, {
            ...draft,
            linkedTaskId: createdTaskItem?.id,
          });
          const matchedForEvent = matchSubjectInModules(
            `${draft.title} ${draft.description ?? ''}`,
            modules,
            draft.subjectId
          );
          const resolvedSubjectLabel =
            matchedForEvent?.subject.name ||
            matchedForEvent?.subject.code ||
            undefined;
          createdCalId = created.id;
          setEvents((prev) => [
            ...prev,
            {
              ...created,
              subjectLabel: resolvedSubjectLabel ?? created.subjectLabel,
              workType: draft.workType ?? created.workType,
              linkedTaskId: createdTaskItem?.id ?? created.linkedTaskId,
            },
          ]);
        } else {
          const matchedForEvent = matchSubjectInModules(
            `${draft.title} ${draft.description ?? ''}`,
            modules,
            draft.subjectId
          );
          const resolvedSubjectLabel =
            matchedForEvent?.subject.name ||
            matchedForEvent?.subject.code ||
            undefined;
          const startIso = draft.isReminder
            ? new Date(`${draft.date}T09:00:00`).toISOString()
            : draft.isAllDay
            ? draft.date
            : new Date(`${draft.date}T${draft.startTime}:00`).toISOString();
          const endIso = draft.isReminder
            ? startIso
            : draft.isAllDay
            ? draft.date
            : new Date(`${draft.date}T${draft.endTime}:00`).toISOString();
          createdCalId = `preview-ev-${Date.now()}`;
          setEvents((prev) => [
            ...prev,
            {
              id: createdCalId!,
              title: draft.title,
              subjectLabel: resolvedSubjectLabel,
              start: startIso,
              end: endIso,
              isAllDay: draft.isAllDay,
              isReminder: Boolean(draft.isReminder),
              location: draft.location || undefined,
              description: draft.description || undefined,
              colorId: draft.colorId,
              workType: draft.workType,
              linkedTaskId: createdTaskItem?.id,
              recurrenceRule: draft.recurrenceRule,
              recurrenceSummary: draft.recurrenceRule
                ? formatRRuleHuman(draft.recurrenceRule, draft.date)
                : undefined,
              source: 'preview',
            },
          ]);
        }
      }

      if (createdTaskItem) {
        const finalizedTask: TodoTaskItem = {
          ...createdTaskItem,
          calendarEventId: createdCalId,
        };
        setTasks((prev) => [finalizedTask, ...prev]);
      }

      if (
        confirmed.type === 'delete_calendar_event' &&
        confirmed.targetEvent
      ) {
        const ev = confirmed.targetEvent;
        if (ev.source === 'google' && token) {
          await deleteGoogleCalendarEvent(token, ev.id, ev.calendarId);
        }
        setEvents((prev) => prev.filter((item) => item.id !== ev.id));
      } else if (confirmed.type === 'toggle_task' && confirmed.targetTask) {
        const task = confirmed.targetTask;
        const nextCompleted = !task.completed;
        const nowIso = new Date().toISOString();
        if (task.source === 'google' && token && task.taskListId) {
          await toggleGoogleTask(token, task.taskListId, task.id, nextCompleted);
        }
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
      } else if (confirmed.type === 'delete_task' && confirmed.targetTask) {
        const task = confirmed.targetTask;
        if (task.source === 'google' && token && task.taskListId) {
          await deleteGoogleTask(token, task.taskListId, task.id);
        }
        setTasks((prev) => prev.filter((t) => t.id !== task.id));
      }

      lastSyncAtRef.current = Date.now();
      setPendingConfirmation(null);
    } catch (err: unknown) {
      if (err instanceof GoogleApiAuthError) {
        clearCachedAccessToken();
        setNeedsAuth(true);
      }
      setWorkspaceError(
        err instanceof Error ? err.message : 'Action failed. Please try again.'
      );
      setPendingConfirmation(null);
    } finally {
      setIsConfirmingAction(false);
    }
  };

  const handleQuickSaveCalendarBlock = async (draft: QuickCalendarBlockDraft) => {
    const cleanTitle = draft.title.trim();
    if (!cleanTitle) return;
    const cls = resolveDraftClassification(cleanTitle, modules, {
      forcedCategory: draft.category,
      forcedWorkType: draft.workType,
    });
    const includeTask = cls.isStudy ? true : Boolean(draft.includeTask);

    await handleExecuteConfirmation({
      type: 'create_combined',
      title: 'Add to Cadence',
      description: '',
      confirmLabel: 'Save',
      lockedContext: 'general',
      includeCalendar: true,
      includeTask,
      calendarDraft: {
        title: cleanTitle,
        date: draft.date,
        startTime: draft.startTime,
        endTime: draft.endTime,
        isAllDay: false,
        isReminder: false,
        location: '',
        description: '',
        recurrenceFrequency: 'none',
        colorId: cls.colorId,
        workType: cls.workType,
        subjectId: cls.subjectId,
      },
      taskDraft: {
        title: cleanTitle,
        notes: '',
        dueDate: draft.date,
        category: cls.category,
        workType: cls.workType,
        subjectId: cls.subjectId,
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
        user={user}
        needsAuth={needsAuth}
        isLoggingIn={isLoggingIn}
        isDark={isDark}
        onToggleDark={() => setIsDark((d) => !d)}
        onLogin={handleLogin}
        onLogout={handleLogout}
      />

      <main className="flex-1 w-full max-w-[1760px] mx-auto pl-[max(0.875rem,env(safe-area-inset-left))] pr-[max(0.875rem,env(safe-area-inset-right))] sm:px-6 xl:px-8 pt-3.5 sm:py-4 pb-[calc(1.75rem+env(safe-area-inset-bottom))] space-y-4">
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
            <QuickCommandBar onSubmit={handleQuickBarSubmit} />

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_384px] gap-4 items-start lg:items-stretch">
              {/* Left: Wide Google Calendar Window (with inset expand option) */}
              <div className="min-w-0">
                <CalendarOverview
                  events={displayEvents}
                  calendarTasks={tasks}
                  submissionAssignments={assignments}
                  modules={modules}
                  todayKey={todayKey}
                  isLoading={isLoadingCalendar}
                  isConnected={isGoogleConnected}
                  externalDraftPreview={externalDraftPreview}
                  onRefresh={handleRefreshCalendar}
                  onRangeChange={handleCalendarRangeChange}
                  onOpenNewEvent={handleOpenManualNewEvent}
                  onQuickSaveEvent={handleQuickSaveCalendarBlock}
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
                    historyCount={taskHistory.length}
                    isLoading={isLoadingTasks}
                    showQuickAdd={false}
                    onAddAutoTask={handleAddAutoChecklistTask}
                    onToggleTask={handleToggleChecklistTask}
                    onDeleteTask={handleDeleteChecklistTask}
                    onScheduleStudyBlock={handleScheduleTaskBlock}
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
                  ? 'xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_408px]'
                  : ''
              }`}
            >
              <div className="min-w-0 flex flex-col">
                <OverallProgressCard
                  summary={weeklyProgress}
                  weekDates={currentWeekDates}
                  todayKey={todayKey}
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
                  onAddHabit={handleAddHabit}
                  onUpdateHabitDays={handleUpdateHabitDays}
                  onDeleteHabit={handleDeleteHabit}
                />
              </div>
            </div>
          </div>
        )}

        {activeSection === 'canvas' && (
          <div key="view-canvas" className="cadence-fade-in max-w-4xl mx-auto" data-testid="canvas-aligned-column">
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
              onDeleteExam={handleDeleteExam}
            />
          </div>
        )}
      </main>

      <ConfirmActionModal
        pending={pendingConfirmation}
        modules={modules}
        isSubmitting={isConfirmingAction}
        onCancel={() => setPendingConfirmation(null)}
        onConfirm={handleExecuteConfirmation}
      />

      <TaskHistoryModal
        isOpen={isHistoryOpen}
        entries={taskHistory}
        modules={modules}
        onClose={() => setIsHistoryOpen(false)}
      />

      <MindsetHistoryModal
        isOpen={isMindsetHistoryOpen}
        logs={mindsetLogs}
        onClose={() => setIsMindsetHistoryOpen(false)}
      />
    </div>
  );
}
