import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import type {
  AcademicModule,
  CanvasAssignmentItem,
  ExamItem,
  HabitItem,
  HabitLogsMap,
  HabitScheduleOverrides,
  MindsetLogEntry,
  TaskHistoryEntry,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';

const DATE_KEY_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const VALID_SOURCES_ASSIGNMENT = new Set(['canvas', 'preview']);
const VALID_SOURCES_EXAM = new Set(['canvas', 'manual', 'calendar', 'preview']);
const VALID_WORK_TYPES = new Set(['', 'study', 'assignment', 'submission', 'test']);
const VALID_CATEGORIES = new Set(['daily_life', 'study_uni']);

function clampStr(val: string | null | undefined, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.length > maxLen ? val.slice(0, maxLen) : val;
}

function clampNum(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function fnv1aHash(str: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Deterministically maps any string ID into a Firestore-safe document ID
 * matching ^[a-zA-Z0-9_\-]+$ and <= 128 chars.
 */
export function toFirestoreDocId(rawId: string): string {
  const safe = rawId.replace(/[^a-zA-Z0-9_\-]/g, '_');
  if (safe === rawId && safe.length >= 1 && safe.length <= 128) {
    return safe;
  }
  const suffix = `_${fnv1aHash(rawId)}`;
  const prefix = (safe || 'id').slice(0, 128 - suffix.length);
  return `${prefix}${suffix}`;
}

export function toHabitOverrideDocId(habitId: string, dateKey: string): string {
  const suffix = `__${dateKey}`;
  const safeHabit = toFirestoreDocId(habitId).slice(0, 128 - suffix.length);
  return `${safeHabit}${suffix}`;
}

export interface CloudProfileMeta {
  hasCustomPastedCanvas: boolean;
  habitsPausedSince: string | null;
  habitPausedDates: string[];
  dismissedExamIds: string[];
  progressResetAt?: string;
}

export interface CloudWorkspaceSnapshot {
  profile: CloudProfileMeta;
  modules: AcademicModule[];
  assignments: CanvasAssignmentItem[];
  exams: ExamItem[];
  habits: HabitItem[];
  habitLogs: HabitLogsMap;
  habitScheduleOverrides: HabitScheduleOverrides;
  mindsetLogs: MindsetLogEntry[];
  taskHistory: TaskHistoryEntry[];
}

// ---------- Blueprint-aligned Serializers ----------

function serializeProfileFields(
  user: Pick<User, 'uid' | 'email' | 'displayName'>,
  meta: CloudProfileMeta
) {
  const pausedSince =
    meta.habitsPausedSince && DATE_KEY_RE.test(meta.habitsPausedSince)
      ? meta.habitsPausedSince
      : '';
  return {
    ownerId: user.uid,
    email: clampStr(user.email, 254),
    displayName: clampStr(user.displayName, 120),
    hasCustomPastedCanvas: Boolean(meta.hasCustomPastedCanvas),
    habitsPausedSince: pausedSince,
    habitPausedDates: meta.habitPausedDates
      .filter((d) => typeof d === 'string' && DATE_KEY_RE.test(d))
      .slice(0, 500),
    dismissedExamIds: meta.dismissedExamIds
      .filter((id) => typeof id === 'string')
      .map((id) => clampStr(id, 128))
      .slice(0, 300),
    ...(meta.progressResetAt !== undefined
      ? { progressResetAt: clampStr(meta.progressResetAt, 64) }
      : {}),
    migratedFromLocal: true,
  };
}

function serializeModuleFields(uid: string, mod: AcademicModule) {
  return {
    ownerId: uid,
    id: clampStr(mod.id || 'module', 128),
    name: clampStr(mod.name || 'Untitled Module', 160),
    targetEcs: clampNum(mod.targetEcs, 0, 500),
    colorId: clampStr(mod.colorId || '1', 16),
    subjects: (Array.isArray(mod.subjects) ? mod.subjects : [])
      .slice(0, 40)
      .map((s) => ({
        id: clampStr(s.id, 128),
        code: clampStr(s.code, 64),
        name: clampStr(s.name, 160),
        ecs: clampNum(s.ecs, 0, 100),
        colorId: clampStr(s.colorId || '1', 16),
        ...(s.linkGroup ? { linkGroup: clampStr(s.linkGroup, 128) } : {}),
      })),
  };
}

function serializeAssignmentFields(uid: string, a: CanvasAssignmentItem) {
  return {
    ownerId: uid,
    id: clampStr(a.id || 'assignment', 128),
    courseId: clampStr(a.courseId, 128),
    courseName: clampStr(a.courseName, 200),
    courseCode: clampStr(a.courseCode, 64),
    title: clampStr(a.title || 'Untitled Assignment', 300),
    dueAt: clampStr(a.dueAt, 64),
    pointsPossible:
      typeof a.pointsPossible === 'number' && Number.isFinite(a.pointsPossible)
        ? clampNum(a.pointsPossible, 0, 100000)
        : -1,
    htmlUrl: clampStr(a.htmlUrl, 500),
    rawDescription: clampStr(a.rawDescription, 8000),
    plainDescription: clampStr(a.plainDescription, 4000),
    hasDescription: Boolean(a.hasDescription),
    submitted: Boolean(a.submitted),
    submittedAt: clampStr(a.submittedAt, 64),
    personalNote: clampStr(a.personalNote, 2000),
    source: VALID_SOURCES_ASSIGNMENT.has(a.source) ? a.source : 'canvas',
  };
}

function serializeExamFields(uid: string, e: ExamItem) {
  return {
    ownerId: uid,
    id: clampStr(e.id || 'exam', 128),
    courseCode: clampStr(e.courseCode, 64),
    courseName: clampStr(e.courseName, 200),
    title: clampStr(e.title || 'Exam', 300),
    dateTime: clampStr(e.dateTime, 64),
    location: clampStr(e.location, 200),
    isRetake: Boolean(e.isRetake),
    subjectId: clampStr(e.subjectId, 128),
    source: VALID_SOURCES_EXAM.has(e.source) ? e.source : 'manual',
  };
}

function serializeHabitFields(uid: string, h: HabitItem) {
  return {
    ownerId: uid,
    id: clampStr(h.id || 'habit', 128),
    name: clampStr(h.name || 'Habit', 120),
    days: (Array.isArray(h.days) ? h.days : [])
      .filter((d) => typeof d === 'number' && d >= 0 && d <= 6)
      .slice(0, 7)
      .map((d) => Math.round(d)),
  };
}

function serializeHabitLogFields(uid: string, dateKey: string, ids: string[]) {
  return {
    ownerId: uid,
    date: dateKey,
    completedHabitIds: ids
      .filter((id) => typeof id === 'string')
      .map((id) => clampStr(id, 128))
      .slice(0, 100),
  };
}

function serializeHabitOverrideFields(
  uid: string,
  habitId: string,
  dateKey: string,
  scheduled: boolean
) {
  return {
    ownerId: uid,
    habitId: clampStr(habitId, 128),
    date: dateKey,
    scheduled: Boolean(scheduled),
  };
}

function serializeMindsetFields(uid: string, entry: MindsetLogEntry) {
  return {
    ownerId: uid,
    date: entry.date,
    energy: Math.round(clampNum(entry.energy, 1, 10)),
    focus: Math.round(clampNum(entry.focus, 1, 10)),
    motivation: Math.round(clampNum(entry.motivation, 1, 10)),
    updatedAtIso: clampStr(entry.updatedAt, 64),
  };
}

function serializeTaskHistoryFields(uid: string, entry: TaskHistoryEntry) {
  const workType =
    entry.workType && VALID_WORK_TYPES.has(entry.workType)
      ? entry.workType
      : '';
  return {
    ownerId: uid,
    id: clampStr(entry.id || 'history', 128),
    title: clampStr(entry.title || 'Completed task', 300),
    category: VALID_CATEGORIES.has(entry.category) ? entry.category : 'daily_life',
    workType,
    subjectId: clampStr(entry.subjectId, 128),
    notes: clampStr(entry.notes, 2000),
    ...(entry.due !== undefined ? { due: clampStr(entry.due, 64) } : {}),
    completedAt: clampStr(entry.completedAt, 64),
  };
}

// ---------- Deserializers ----------

function deserializeModule(data: DocumentData): AcademicModule {
  return {
    id: String(data.id ?? ''),
    name: String(data.name ?? ''),
    targetEcs: Number(data.targetEcs ?? 0),
    colorId: String(data.colorId ?? '1'),
    subjects: Array.isArray(data.subjects) ? data.subjects : [],
  };
}

function deserializeAssignment(data: DocumentData): CanvasAssignmentItem {
  const pts = Number(data.pointsPossible ?? -1);
  return {
    id: String(data.id ?? ''),
    courseId: String(data.courseId ?? ''),
    courseName: String(data.courseName ?? ''),
    courseCode: String(data.courseCode ?? ''),
    title: String(data.title ?? ''),
    dueAt: data.dueAt ? String(data.dueAt) : null,
    pointsPossible: pts >= 0 ? pts : null,
    htmlUrl: data.htmlUrl ? String(data.htmlUrl) : undefined,
    rawDescription: data.rawDescription ? String(data.rawDescription) : null,
    plainDescription: String(data.plainDescription ?? ''),
    hasDescription: Boolean(data.hasDescription),
    submitted: Boolean(data.submitted),
    submittedAt: data.submittedAt ? String(data.submittedAt) : undefined,
    personalNote: data.personalNote ? String(data.personalNote) : undefined,
    source: data.source === 'preview' ? 'preview' : 'canvas',
  };
}

function deserializeExam(data: DocumentData): ExamItem {
  return {
    id: String(data.id ?? ''),
    courseCode: String(data.courseCode ?? ''),
    courseName: String(data.courseName ?? ''),
    title: String(data.title ?? ''),
    dateTime: String(data.dateTime ?? ''),
    location: data.location ? String(data.location) : undefined,
    isRetake: Boolean(data.isRetake),
    subjectId: data.subjectId ? String(data.subjectId) : undefined,
    source: VALID_SOURCES_EXAM.has(data.source) ? data.source : 'manual',
  };
}

function deserializeHabit(data: DocumentData): HabitItem {
  return {
    id: String(data.id ?? ''),
    name: String(data.name ?? ''),
    days: Array.isArray(data.days) ? data.days.map(Number) : [],
  };
}

function deserializeMindset(data: DocumentData): MindsetLogEntry {
  return {
    date: String(data.date ?? ''),
    energy: Number(data.energy ?? 5),
    focus: Number(data.focus ?? 5),
    motivation: Number(data.motivation ?? 5),
    updatedAt: String(data.updatedAtIso ?? ''),
  };
}

function deserializeTaskHistory(data: DocumentData): TaskHistoryEntry {
  return {
    id: String(data.id ?? ''),
    title: String(data.title ?? ''),
    category: data.category === 'study_uni' ? 'study_uni' : 'daily_life',
    workType: data.workType ? (data.workType as TaskHistoryEntry['workType']) : undefined,
    subjectId: data.subjectId ? String(data.subjectId) : undefined,
    notes: data.notes ? String(data.notes) : undefined,
    ...(typeof data.due === 'string' ? { due: data.due } : {}),
    completedAt: String(data.completedAt ?? ''),
  };
}

// ---------- Stable Fingerprint Map Builders (for no-op diffing) ----------

export function buildProfileFingerprint(meta: CloudProfileMeta): string {
  return JSON.stringify({
    hasCustomPastedCanvas: Boolean(meta.hasCustomPastedCanvas),
    habitsPausedSince: meta.habitsPausedSince ?? '',
    habitPausedDates: meta.habitPausedDates,
    dismissedExamIds: meta.dismissedExamIds,
    progressResetAt: meta.progressResetAt ?? '',
  });
}

export function buildRecordMap<T>(
  uid: string,
  items: T[],
  getDocId: (item: T) => string,
  serialize: (uid: string, item: T) => Record<string, unknown>
): Map<string, { payload: Record<string, unknown>; hash: string }> {
  const map = new Map<string, { payload: Record<string, unknown>; hash: string }>();
  for (const item of items) {
    const docId = getDocId(item);
    const payload = serialize(uid, item);
    map.set(docId, { payload, hash: JSON.stringify(payload) });
  }
  return map;
}

export function buildHabitLogsMap(uid: string, logs: HabitLogsMap) {
  const map = new Map<string, { payload: Record<string, unknown>; hash: string }>();
  for (const [dateKey, ids] of Object.entries(logs)) {
    if (!DATE_KEY_RE.test(dateKey)) continue;
    if (!Array.isArray(ids) || ids.length === 0) continue;
    const payload = serializeHabitLogFields(uid, dateKey, ids);
    map.set(dateKey, { payload, hash: JSON.stringify(payload) });
  }
  return map;
}

export function buildHabitOverridesMap(
  uid: string,
  overrides: HabitScheduleOverrides
) {
  const map = new Map<string, { payload: Record<string, unknown>; hash: string }>();
  for (const [rawKey, scheduled] of Object.entries(overrides)) {
    const sep = rawKey.lastIndexOf('|');
    if (sep <= 0) continue;
    const habitId = rawKey.slice(0, sep);
    const dateKey = rawKey.slice(sep + 1);
    if (!DATE_KEY_RE.test(dateKey)) continue;
    const docId = toHabitOverrideDocId(habitId, dateKey);
    const payload = serializeHabitOverrideFields(uid, habitId, dateKey, scheduled);
    map.set(docId, { payload, hash: JSON.stringify(payload) });
  }
  return map;
}

export const serial = {
  profile: serializeProfileFields,
  module: serializeModuleFields,
  assignment: serializeAssignmentFields,
  exam: serializeExamFields,
  habit: serializeHabitFields,
  habitLog: serializeHabitLogFields,
  habitOverride: serializeHabitOverrideFields,
  mindset: serializeMindsetFields,
  taskHistory: serializeTaskHistoryFields,
};

// ---------- One-Time First-Sign-In Migration ----------

export async function ensureUserWorkspaceInitialized(
  user: User,
  localData: CloudWorkspaceSnapshot
): Promise<'existing' | 'migrated'> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (snap.exists()) {
    return 'existing';
  }

  // Queue initial writes into <=400-op batches (well under Firestore's 500-op cap)
  type PendingOp = { path: string; data: Record<string, unknown> };
  const ops: PendingOp[] = [];

  ops.push({
    path: userPath,
    data: serializeProfileFields(user, localData.profile),
  });

  for (const mod of localData.modules.slice(0, 50)) {
    ops.push({
      path: `${userPath}/modules/${toFirestoreDocId(mod.id)}`,
      data: serializeModuleFields(user.uid, mod),
    });
  }
  for (const a of localData.assignments
    .filter((item) => item.source !== 'preview')
    .slice(0, 200)) {
    ops.push({
      path: `${userPath}/assignments/${toFirestoreDocId(a.id)}`,
      data: serializeAssignmentFields(user.uid, a),
    });
  }
  for (const e of localData.exams
    .filter((item) => item.source !== 'preview')
    .slice(0, 100)) {
    ops.push({
      path: `${userPath}/exams/${toFirestoreDocId(e.id)}`,
      data: serializeExamFields(user.uid, e),
    });
  }
  for (const h of localData.habits.slice(0, 50)) {
    ops.push({
      path: `${userPath}/habits/${toFirestoreDocId(h.id)}`,
      data: serializeHabitFields(user.uid, h),
    });
  }
  for (const [dateKey, ids] of Object.entries(localData.habitLogs)) {
    if (!DATE_KEY_RE.test(dateKey) || !ids.length) continue;
    ops.push({
      path: `${userPath}/habitLogs/${dateKey}`,
      data: serializeHabitLogFields(user.uid, dateKey, ids),
    });
  }
  for (const [rawKey, scheduled] of Object.entries(localData.habitScheduleOverrides)) {
    const sep = rawKey.lastIndexOf('|');
    if (sep <= 0) continue;
    const habitId = rawKey.slice(0, sep);
    const dateKey = rawKey.slice(sep + 1);
    if (!DATE_KEY_RE.test(dateKey)) continue;
    ops.push({
      path: `${userPath}/habitOverrides/${toHabitOverrideDocId(habitId, dateKey)}`,
      data: serializeHabitOverrideFields(user.uid, habitId, dateKey, scheduled),
    });
  }
  for (const entry of localData.mindsetLogs.slice(-366)) {
    if (!DATE_KEY_RE.test(entry.date)) continue;
    ops.push({
      path: `${userPath}/mindsetLogs/${entry.date}`,
      data: serializeMindsetFields(user.uid, entry),
    });
  }
  for (const entry of localData.taskHistory.slice(0, 500)) {
    ops.push({
      path: `${userPath}/taskHistory/${toFirestoreDocId(entry.id)}`,
      data: serializeTaskHistoryFields(user.uid, entry),
    });
  }

  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + CHUNK_SIZE);
    for (const op of slice) {
      batch.set(doc(db, op.path), {
        ...op.data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }
  }

  return 'migrated';
}

// ---------- Diff Writers (Zero No-Op Writes, Atomic Multi-Doc Batches) ----------

export async function writeProfileUpdate(
  user: User,
  meta: CloudProfileMeta
): Promise<void> {
  const path = `users/${user.uid}`;
  const full = serializeProfileFields(user, meta);
  try {
    await updateDoc(doc(db, 'users', user.uid), {
      email: full.email,
      displayName: full.displayName,
      hasCustomPastedCanvas: full.hasCustomPastedCanvas,
      habitsPausedSince: full.habitsPausedSince,
      habitPausedDates: full.habitPausedDates,
      dismissedExamIds: full.dismissedExamIds,
      ...(full.progressResetAt !== undefined
        ? { progressResetAt: full.progressResetAt }
        : {}),
      migratedFromLocal: full.migratedFromLocal,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncSubcollectionDiff(
  uid: string,
  subcollection:
    | 'modules'
    | 'assignments'
    | 'exams'
    | 'habits'
    | 'habitLogs'
    | 'habitOverrides'
    | 'mindsetLogs'
    | 'taskHistory',
  prevMap: Map<string, { payload: Record<string, unknown>; hash: string }>,
  nextMap: Map<string, { payload: Record<string, unknown>; hash: string }>,
  stripImmutableOnUpdate: (payload: Record<string, unknown>) => Record<string, unknown>
): Promise<void> {
  const basePath = `users/${uid}/${subcollection}`;
  const toCreate: { docId: string; payload: Record<string, unknown> }[] = [];
  const toUpdate: { docId: string; payload: Record<string, unknown> }[] = [];
  const toDelete: string[] = [];

  for (const [docId, entry] of nextMap.entries()) {
    const prev = prevMap.get(docId);
    if (!prev) {
      toCreate.push({ docId, payload: entry.payload });
    } else if (prev.hash !== entry.hash) {
      toUpdate.push({ docId, payload: entry.payload });
    }
  }
  for (const docId of prevMap.keys()) {
    if (!nextMap.has(docId)) {
      toDelete.push(docId);
    }
  }

  const totalOps = toCreate.length + toUpdate.length + toDelete.length;
  if (totalOps === 0) return;

  // Single-op fast path (no batch overhead)
  if (totalOps === 1) {
    try {
      if (toCreate.length === 1) {
        const { docId, payload } = toCreate[0];
        await setDoc(doc(db, 'users', uid, subcollection, docId), {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (toUpdate.length === 1) {
        const { docId, payload } = toUpdate[0];
        await updateDoc(doc(db, 'users', uid, subcollection, docId), {
          ...stripImmutableOnUpdate(payload),
          updatedAt: serverTimestamp(),
        });
      } else {
        const docId = toDelete[0];
        await deleteDoc(doc(db, 'users', uid, subcollection, docId));
      }
      return;
    } catch (error) {
      const opType =
        toCreate.length === 1
          ? OperationType.CREATE
          : toUpdate.length === 1
          ? OperationType.UPDATE
          : OperationType.DELETE;
      handleFirestoreError(error, opType, basePath);
    }
  }

  // Multi-op batched path (chunked <= 400 ops)
  type Op =
    | { kind: 'create'; docId: string; payload: Record<string, unknown> }
    | { kind: 'update'; docId: string; payload: Record<string, unknown> }
    | { kind: 'delete'; docId: string };
  const allOps: Op[] = [
    ...toCreate.map((x) => ({ kind: 'create' as const, ...x })),
    ...toUpdate.map((x) => ({ kind: 'update' as const, ...x })),
    ...toDelete.map((docId) => ({ kind: 'delete' as const, docId })),
  ];

  const CHUNK_SIZE = 400;
  for (let i = 0; i < allOps.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    for (const op of allOps.slice(i, i + CHUNK_SIZE)) {
      const ref = doc(db, 'users', uid, subcollection, op.docId);
      if (op.kind === 'create') {
        batch.set(ref, {
          ...op.payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (op.kind === 'update') {
        batch.update(ref, {
          ...stripImmutableOnUpdate(op.payload),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.delete(ref);
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, basePath);
    }
  }
}

export function stripImmutableFields(
  payload: Record<string, unknown>,
  extraKeys: string[] = []
): Record<string, unknown> {
  const copy = { ...payload };
  delete copy.ownerId;
  delete copy.id;
  for (const k of extraKeys) {
    delete copy[k];
  }
  return copy;
}

export async function deleteTaskHistoryDocs(
  uid: string,
  entryIds: string[]
): Promise<void> {
  const uniqueDocIds = Array.from(
    new Set(entryIds.filter(Boolean).map((id) => toFirestoreDocId(id)))
  );
  if (uniqueDocIds.length === 0) return;
  const basePath = `users/${uid}/taskHistory`;

  try {
    if (uniqueDocIds.length === 1) {
      await deleteDoc(doc(db, 'users', uid, 'taskHistory', uniqueDocIds[0]));
      return;
    }
    const CHUNK_SIZE = 400;
    for (let i = 0; i < uniqueDocIds.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const docId of uniqueDocIds.slice(i, i + CHUNK_SIZE)) {
        batch.delete(doc(db, 'users', uid, 'taskHistory', docId));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, basePath);
  }
}

// ---------- Live onSnapshot Subscriptions ----------

export interface CloudSyncCallbacks {
  onProfile: (meta: CloudProfileMeta) => void;
  onModules: (items: AcademicModule[]) => void;
  onAssignments: (items: CanvasAssignmentItem[]) => void;
  onExams: (items: ExamItem[]) => void;
  onHabits: (items: HabitItem[]) => void;
  onHabitLogs: (logs: HabitLogsMap) => void;
  onHabitOverrides: (overrides: HabitScheduleOverrides) => void;
  onMindsetLogs: (logs: MindsetLogEntry[]) => void;
  onTaskHistory: (items: TaskHistoryEntry[]) => void;
}

export function subscribeToCloudWorkspace(
  uid: string,
  callbacks: CloudSyncCallbacks
): () => void {
  const unsubs: (() => void)[] = [];

  const profilePath = `users/${uid}`;
  unsubs.push(
    onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        const paused =
          typeof data.habitsPausedSince === 'string' &&
          DATE_KEY_RE.test(data.habitsPausedSince)
            ? data.habitsPausedSince
            : null;
        callbacks.onProfile({
          hasCustomPastedCanvas: Boolean(data.hasCustomPastedCanvas),
          habitsPausedSince: paused,
          habitPausedDates: Array.isArray(data.habitPausedDates)
            ? data.habitPausedDates.map(String)
            : [],
          dismissedExamIds: Array.isArray(data.dismissedExamIds)
            ? data.dismissedExamIds.map(String)
            : [],
          progressResetAt:
            typeof data.progressResetAt === 'string' ? data.progressResetAt : '',
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, profilePath);
      }
    )
  );

  const sub = (
    name: string,
    maxDocs: number,
    handler: (docs: DocumentData[]) => void
  ) => {
    const path = `users/${uid}/${name}`;
    const q = query(collection(db, 'users', uid, name), limit(maxDocs));
    unsubs.push(
      onSnapshot(
        q,
        (snapshot) => {
          handler(snapshot.docs.map((d) => d.data()));
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, path);
        }
      )
    );
  };

  sub('modules', 50, (docs) => {
    callbacks.onModules(docs.map(deserializeModule));
  });

  sub('assignments', 200, (docs) => {
    callbacks.onAssignments(
      docs.map(deserializeAssignment).filter((a) => a.source !== 'preview')
    );
  });

  sub('exams', 100, (docs) => {
    callbacks.onExams(
      docs.map(deserializeExam).filter((e) => e.source !== 'preview')
    );
  });

  sub('habits', 50, (docs) => {
    callbacks.onHabits(docs.map(deserializeHabit));
  });

  sub('habitLogs', 366, (docs) => {
    const map: HabitLogsMap = {};
    for (const d of docs) {
      if (typeof d.date === 'string' && DATE_KEY_RE.test(d.date)) {
        map[d.date] = Array.isArray(d.completedHabitIds)
          ? d.completedHabitIds.map(String)
          : [];
      }
    }
    callbacks.onHabitLogs(map);
  });

  sub('habitOverrides', 300, (docs) => {
    const map: HabitScheduleOverrides = {};
    for (const d of docs) {
      if (typeof d.habitId === 'string' && typeof d.date === 'string') {
        map[`${d.habitId}|${d.date}`] = Boolean(d.scheduled);
      }
    }
    callbacks.onHabitOverrides(map);
  });

  sub('mindsetLogs', 366, (docs) => {
    const items = docs
      .map(deserializeMindset)
      .filter((m) => DATE_KEY_RE.test(m.date))
      .sort((a, b) => a.date.localeCompare(b.date));
    callbacks.onMindsetLogs(items);
  });

  sub('taskHistory', 500, (docs) => {
    const items = docs
      .map(deserializeTaskHistory)
      .sort((a, b) => b.completedAt.localeCompare(a.completedAt));
    callbacks.onTaskHistory(items);
  });

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}
