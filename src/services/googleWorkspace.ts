import type {
  CalendarEventItem,
  ChecklistCategory,
  StudyWorkType,
  TodoTaskItem,
} from '../types';
import {
  classifyChecklistCategory,
  formatRRuleHuman,
  getWeekDates,
} from '../utils/schedule';

export class GoogleApiAuthError extends Error {
  constructor(message = 'Google session expired. Please sign in again.') {
    super(message);
    this.name = 'GoogleApiAuthError';
  }
}

interface GoogleCalendarEventRaw {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  colorId?: string;
  htmlLink?: string;
  hangoutLink?: string;
  recurringEventId?: string;
  recurrence?: string[];
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  transparency?: 'opaque' | 'transparent';
  extendedProperties?: { private?: Record<string, string> };
}

interface GoogleCalendarListEntryRaw {
  id: string;
  summary?: string;
  summaryOverride?: string;
  primary?: boolean;
  selected?: boolean;
  accessRole?: 'freeBusyReader' | 'reader' | 'writer' | 'owner';
}

interface GoogleTaskListRaw {
  id: string;
  title: string;
}

interface GoogleTaskRaw {
  id: string;
  title?: string;
  notes?: string;
  due?: string;
  status?: 'needsAction' | 'completed';
  completed?: string;
  updated?: string;
}

const VALID_WORK_TYPES = new Set<StudyWorkType>([
  'study',
  'assignment',
  'submission',
  'test',
]);

function parseWorkTypeProp(value?: string): StudyWorkType | undefined {
  if (!value) return undefined;
  return VALID_WORK_TYPES.has(value as StudyWorkType)
    ? (value as StudyWorkType)
    : undefined;
}

export interface FetchCalendarEventsResult {
  events: CalendarEventItem[];
  warning?: string;
}

const CALENDAR_LIST_CACHE_TTL_MS = 30 * 60 * 1000;
const CALENDAR_LIST_REVALIDATE_MS = 5 * 60 * 1000;
const CALENDAR_LIST_STORAGE_KEY = 'cadence-cal-list-v1';

interface CachedCalendarList {
  token?: string;
  calendars: GoogleCalendarListEntryRaw[];
  warning?: string;
  fetchedAt: number;
}

function readPersistedCalendarList(): CachedCalendarList | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CALENDAR_LIST_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedCalendarList>;
    if (
      parsed &&
      Array.isArray(parsed.calendars) &&
      parsed.calendars.length > 0 &&
      typeof parsed.fetchedAt === 'number' &&
      Date.now() - parsed.fetchedAt < CALENDAR_LIST_CACHE_TTL_MS
    ) {
      return {
        calendars: parsed.calendars,
        warning: parsed.warning,
        fetchedAt: parsed.fetchedAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

let cachedCalendarList: CachedCalendarList | null = readPersistedCalendarList();
let inFlightCalendarListRefresh: Promise<{
  calendars: GoogleCalendarListEntryRaw[];
  warning?: string;
}> | null = null;

export function clearGoogleCalendarListCache(): void {
  cachedCalendarList = null;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(CALENDAR_LIST_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
}

async function fetchCalendarListFromNetwork(
  accessToken: string
): Promise<{ calendars: GoogleCalendarListEntryRaw[]; warning?: string }> {
  if (inFlightCalendarListRefresh) return inFlightCalendarListRefresh;
  const req = (async () => {
    try {
      const res = await fetch(
        'https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=100',
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );

      if (res.status === 401) {
        clearGoogleCalendarListCache();
        throw new GoogleApiAuthError();
      }
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        const hint =
          res.status === 403
            ? 'Google did not grant permission to list your other calendars (like TimeEdit). Click Sign out, then Sign in with Google and check all permission boxes.'
            : `Could not list secondary Google Calendars (${res.status}).${errText ? ` ${errText.slice(0, 140)}` : ''}`;
        return {
          calendars: [
            { id: 'primary', summary: 'Primary', primary: true, selected: true, accessRole: 'owner' as const },
          ],
          warning: hint,
        };
      }

      const data = (await res.json()) as { items?: GoogleCalendarListEntryRaw[] };
      const items = data.items ?? [];
      const selected = items.filter((cal) => cal.primary || cal.selected !== false);
      const calendars =
        selected.length > 0
          ? selected
          : [
              { id: 'primary', summary: 'Primary', primary: true, selected: true, accessRole: 'owner' as const },
            ];
      const nextCache: CachedCalendarList = {
        token: accessToken,
        calendars,
        fetchedAt: Date.now(),
      };
      cachedCalendarList = nextCache;
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(
            CALENDAR_LIST_STORAGE_KEY,
            JSON.stringify({
              calendars,
              fetchedAt: nextCache.fetchedAt,
            })
          );
        } catch {
          // ignore storage errors
        }
      }
      return { calendars };
    } finally {
      inFlightCalendarListRefresh = null;
    }
  })();
  inFlightCalendarListRefresh = req;
  return req;
}

async function fetchSelectedGoogleCalendars(
  accessToken: string,
  forceRefresh = false
): Promise<{ calendars: GoogleCalendarListEntryRaw[]; warning?: string }> {
  const age = cachedCalendarList ? Date.now() - cachedCalendarList.fetchedAt : Infinity;
  if (!forceRefresh && cachedCalendarList && age < CALENDAR_LIST_CACHE_TTL_MS) {
    // Serve persisted calendar IDs immediately for 1-RTT /events fetch; revalidate quietly if > 5m
    if (age >= CALENDAR_LIST_REVALIDATE_MS || cachedCalendarList.token !== accessToken) {
      void fetchCalendarListFromNetwork(accessToken).catch(() => undefined);
    }
    return {
      calendars: cachedCalendarList.calendars,
      warning: cachedCalendarList.warning,
    };
  }

  return fetchCalendarListFromNetwork(accessToken);
}

export async function fetchGoogleCalendarEvents(
  accessToken: string,
  range?: { timeMin: string; timeMax: string },
  options?: { forceRefreshCalendars?: boolean }
): Promise<FetchCalendarEventsResult> {
  const now = new Date();
  const weekStart = getWeekDates(now)[0];
  weekStart.setHours(0, 0, 0, 0);

  const endRange = new Date(weekStart);
  endRange.setDate(endRange.getDate() + 60);

  const params = new URLSearchParams({
    timeMin: range?.timeMin ?? weekStart.toISOString(),
    timeMax: range?.timeMax ?? endRange.toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '2500',
  });

  const { calendars, warning: listWarning } = await fetchSelectedGoogleCalendars(
    accessToken,
    Boolean(options?.forceRefreshCalendars)
  );

  const settled = await Promise.allSettled(
    calendars.map(async (cal) => {
      const targetId = cal.primary ? 'primary' : cal.id;
      const res = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
          targetId
        )}/events?${params.toString()}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );

      if (res.status === 401) {
        throw new GoogleApiAuthError();
      }
      if (!res.ok) {
        throw new Error(`Google Calendar "${cal.summary ?? targetId}" returned ${res.status}.`);
      }

      const data = (await res.json()) as { items?: GoogleCalendarEventRaw[] };
      const items = (data.items ?? []).filter((ev) => ev.status !== 'cancelled');
      const isReadOnlyCalendar =
        cal.accessRole === 'reader' || cal.accessRole === 'freeBusyReader';
      const calendarName = cal.summaryOverride || cal.summary || undefined;

      return items.map((ev): CalendarEventItem => {
        const isAllDay = Boolean(ev.start?.date && !ev.start?.dateTime);
        const start = ev.start?.dateTime ?? ev.start?.date ?? '';
        const end = ev.end?.dateTime ?? ev.end?.date ?? start;
        const priv = ev.extendedProperties?.private;
        const isReminder =
          priv?.cadenceKind === 'daily_reminder' ||
          (!isAllDay && Boolean(start) && start === end);
        const workType = parseWorkTypeProp(priv?.cadenceWorkType);
        const linkedTaskId = priv?.cadenceLinkedTaskId;
        const subjectId = priv?.cadenceSubjectId || undefined;
        const subjectLabel = priv?.cadenceSubjectLabel || undefined;
        const rrule = ev.recurrence?.[0];
        return {
          id: ev.id,
          title: ev.summary || '(Untitled event)',
          start,
          end,
          isAllDay,
          isReminder,
          location: ev.location,
          description: ev.description,
          colorId: ev.colorId,
          subjectId,
          subjectLabel,
          workType,
          linkedTaskId,
          recurrenceRule: rrule,
          recurrenceSummary: rrule
            ? formatRRuleHuman(rrule, start.slice(0, 10))
            : ev.recurringEventId
            ? 'Recurring event'
            : undefined,
          isRecurringInstance: Boolean(ev.recurringEventId),
          source: 'google',
          calendarId: targetId,
          calendarName,
          isReadOnlyCalendar,
          htmlLink: ev.htmlLink,
          hangoutLink: ev.hangoutLink,
        };
      });
    })
  );

  const authFailure = settled.find(
    (r): r is PromiseRejectedResult =>
      r.status === 'rejected' && r.reason instanceof GoogleApiAuthError
  );
  if (authFailure) {
    throw authFailure.reason;
  }

  const allEvents: CalendarEventItem[] = [];
  const seenKeys = new Set<string>();
  const failedWarnings: string[] = [];
  if (listWarning) failedWarnings.push(listWarning);
  let anySuccess = false;

  for (const res of settled) {
    if (res.status === 'fulfilled') {
      anySuccess = true;
      for (const ev of res.value) {
        const dedupeKey = `${ev.calendarId ?? 'primary'}:${ev.id}:${ev.start}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);
        allEvents.push(ev);
      }
    } else if (res.reason instanceof Error) {
      failedWarnings.push(res.reason.message);
    }
  }

  if (!anySuccess && settled.length > 0) {
    const firstErr = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    throw firstErr?.reason instanceof Error
      ? firstErr.reason
      : new Error('Unable to fetch Google Calendar events.');
  }

  allEvents.sort((a, b) => a.start.localeCompare(b.start));
  return {
    events: allEvents,
    warning: failedWarnings.length > 0 ? failedWarnings.join(' ') : undefined,
  };
}

export async function createGoogleCalendarEvent(
  accessToken: string,
  draft: {
    title: string;
    date: string;
    startTime: string;
    endTime: string;
    isAllDay: boolean;
    isReminder?: boolean;
    location?: string;
    description?: string;
    recurrenceRule?: string;
    colorId?: string;
    workType?: StudyWorkType;
    subjectId?: string;
    subjectLabel?: string;
    linkedTaskId?: string;
  }
): Promise<CalendarEventItem> {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  let startObj: { date?: string; dateTime?: string; timeZone?: string };
  let endObj: { date?: string; dateTime?: string; timeZone?: string };

  if (draft.isReminder) {
    const reminderIso = new Date(`${draft.date}T09:00:00`).toISOString();
    startObj = { dateTime: reminderIso, timeZone };
    endObj = { dateTime: reminderIso, timeZone };
  } else if (draft.isAllDay) {
    startObj = { date: draft.date };
    endObj = { date: draft.date };
  } else {
    startObj = {
      dateTime: new Date(`${draft.date}T${draft.startTime}:00`).toISOString(),
      timeZone,
    };
    const endDateObj = new Date(`${draft.date}T${draft.endTime}:00`);
    const startDateObj = new Date(`${draft.date}T${draft.startTime}:00`);
    if (endDateObj <= startDateObj) {
      endDateObj.setHours(endDateObj.getHours() + 1);
    }
    endObj = {
      dateTime: endDateObj.toISOString(),
      timeZone,
    };
  }

  const payload: Record<string, unknown> = {
    summary: draft.title,
    start: startObj,
    end: endObj,
  };

  const privateProps: Record<string, string> = {};
  if (draft.isReminder) {
    payload.transparency = 'transparent';
    payload.reminders = {
      useDefault: false,
      overrides: [{ method: 'popup', minutes: 0 }],
    };
    privateProps.cadenceKind = 'daily_reminder';
  }
  if (draft.workType) {
    privateProps.cadenceWorkType = draft.workType;
  }
  if (draft.subjectId) {
    privateProps.cadenceSubjectId = draft.subjectId;
  }
  if (draft.subjectLabel) {
    privateProps.cadenceSubjectLabel = draft.subjectLabel;
  }
  if (draft.linkedTaskId) {
    privateProps.cadenceLinkedTaskId = draft.linkedTaskId;
  }
  if (Object.keys(privateProps).length > 0) {
    payload.extendedProperties = { private: privateProps };
  }

  if (draft.location?.trim()) payload.location = draft.location.trim();
  if (draft.description?.trim()) payload.description = draft.description.trim();
  if (draft.recurrenceRule) payload.recurrence = [draft.recurrenceRule];
  if (draft.colorId) payload.colorId = draft.colorId;

  const res = await fetch(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }
  );

  if (res.status === 401) {
    throw new GoogleApiAuthError();
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Could not create calendar event (${res.status}): ${errText}`);
  }

  const created = (await res.json()) as GoogleCalendarEventRaw;
  const start = created.start?.dateTime ?? created.start?.date ?? '';
  const end = created.end?.dateTime ?? created.end?.date ?? start;
  const createdPriv = created.extendedProperties?.private;
  const isReminder =
    Boolean(draft.isReminder) ||
    createdPriv?.cadenceKind === 'daily_reminder' ||
    (!Boolean(created.start?.date) && Boolean(start) && start === end);

  return {
    id: created.id,
    title: created.summary || draft.title,
    start,
    end,
    isAllDay: Boolean(created.start?.date && !created.start?.dateTime),
    isReminder,
    location: created.location,
    description: created.description,
    colorId: created.colorId ?? draft.colorId,
    subjectId: createdPriv?.cadenceSubjectId || draft.subjectId,
    subjectLabel: createdPriv?.cadenceSubjectLabel || draft.subjectLabel,
    workType: parseWorkTypeProp(createdPriv?.cadenceWorkType) ?? draft.workType,
    linkedTaskId: createdPriv?.cadenceLinkedTaskId ?? draft.linkedTaskId,
    recurrenceRule: created.recurrence?.[0] ?? draft.recurrenceRule,
    recurrenceSummary: draft.recurrenceRule
      ? formatRRuleHuman(draft.recurrenceRule, draft.date)
      : undefined,
    source: 'google',
    htmlLink: created.htmlLink,
    hangoutLink: created.hangoutLink,
  };
}

export async function deleteGoogleCalendarEvent(
  accessToken: string,
  eventId: string,
  calendarId = 'primary'
): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      calendarId
    )}/events/${encodeURIComponent(eventId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (res.status === 401) {
    throw new GoogleApiAuthError();
  }
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    throw new Error(`Could not delete calendar event (${res.status}).`);
  }
}

function shiftIsoTimeToDateKey(rawIso: string, newDateKey: string): string {
  const dt = new Date(rawIso);
  if (Number.isNaN(dt.getTime())) {
    return `${newDateKey}T09:00:00`;
  }
  const [y, m, d] = newDateKey.split('-').map(Number);
  const shifted = new Date(
    y,
    (m || 1) - 1,
    d || 1,
    dt.getHours(),
    dt.getMinutes(),
    dt.getSeconds(),
    0
  );
  return shifted.toISOString();
}

export async function updateGoogleCalendarEventSchedule(
  accessToken: string,
  event: CalendarEventItem,
  schedule: {
    date: string;
    startTime?: string;
    endTime?: string;
    isAllDay?: boolean;
    isReminder?: boolean;
  }
): Promise<CalendarEventItem> {
  const newDateKey = schedule.date.trim();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  let startObj: { date?: string; dateTime?: string; timeZone?: string };
  let endObj: { date?: string; dateTime?: string; timeZone?: string };

  if (schedule.isAllDay) {
    const startKey = event.start.slice(0, 10);
    const endKey = (event.end || event.start).slice(0, 10);
    const startMs = Date.parse(`${startKey}T00:00:00Z`);
    const endMs = Date.parse(`${endKey}T00:00:00Z`);
    const spanDays =
      event.isAllDay &&
      Number.isFinite(startMs) &&
      Number.isFinite(endMs) &&
      endMs > startMs
        ? Math.max(1, Math.round((endMs - startMs) / 86_400_000))
        : 1;
    const [sy, sm, sd] = newDateKey.split('-').map(Number);
    const nextEndDate = new Date(Date.UTC(sy, (sm || 1) - 1, (sd || 1) + spanDays))
      .toISOString()
      .slice(0, 10);
    startObj = { date: newDateKey };
    endObj = { date: nextEndDate };
  } else if (schedule.isReminder) {
    const reminderIso = new Date(`${newDateKey}T09:00:00`).toISOString();
    startObj = { dateTime: reminderIso, timeZone };
    endObj = { dateTime: reminderIso, timeZone };
  } else if (schedule.startTime && /^\d{1,2}:\d{2}$/.test(schedule.startTime.trim())) {
    const [y, m, d] = newDateKey.split('-').map(Number);
    const [sh, sm] = schedule.startTime.trim().split(':').map(Number);
    const nextStart = new Date(y, (m || 1) - 1, d || 1, sh, sm, 0, 0);
    let nextEnd: Date;
    if (schedule.endTime && /^\d{1,2}:\d{2}$/.test(schedule.endTime.trim())) {
      const [eh, em] = schedule.endTime.trim().split(':').map(Number);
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
    startObj = { dateTime: nextStart.toISOString(), timeZone };
    endObj = { dateTime: nextEnd.toISOString(), timeZone };
  } else {
    return updateGoogleCalendarEventDate(accessToken, event, newDateKey);
  }

  const calendarId = event.calendarId || 'primary';
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      calendarId
    )}/events/${encodeURIComponent(event.id)}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        start: startObj,
        end: endObj,
      }),
    }
  );

  if (res.status === 401) {
    throw new GoogleApiAuthError();
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Could not reschedule calendar event (${res.status}): ${errText}`);
  }

  const updated = (await res.json()) as GoogleCalendarEventRaw;
  return {
    ...event,
    isAllDay: Boolean(schedule.isAllDay),
    isReminder: Boolean(schedule.isReminder),
    start: updated.start?.dateTime ?? updated.start?.date ?? startObj.dateTime ?? newDateKey,
    end: updated.end?.dateTime ?? updated.end?.date ?? endObj.dateTime ?? newDateKey,
  };
}

export async function updateGoogleCalendarEventDate(
  accessToken: string,
  event: CalendarEventItem,
  newDateKey: string
): Promise<CalendarEventItem> {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  let startObj: { date?: string; dateTime?: string; timeZone?: string };
  let endObj: { date?: string; dateTime?: string; timeZone?: string };

  if (event.isAllDay) {
    const startKey = event.start.slice(0, 10);
    const endKey = (event.end || event.start).slice(0, 10);
    const startMs = Date.parse(`${startKey}T00:00:00Z`);
    const endMs = Date.parse(`${endKey}T00:00:00Z`);
    const spanDays =
      Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
        ? Math.max(1, Math.round((endMs - startMs) / 86_400_000))
        : 1;
    const [sy, sm, sd] = newDateKey.split('-').map(Number);
    const nextEndDate = new Date(Date.UTC(sy, (sm || 1) - 1, (sd || 1) + spanDays))
      .toISOString()
      .slice(0, 10);
    startObj = { date: newDateKey };
    endObj = { date: nextEndDate };
  } else if (event.isReminder) {
    const reminderIso = new Date(`${newDateKey}T09:00:00`).toISOString();
    startObj = { dateTime: reminderIso, timeZone };
    endObj = { dateTime: reminderIso, timeZone };
  } else {
    const origStartMs = new Date(event.start).getTime();
    const origEndMs = new Date(event.end).getTime();
    const durationMs =
      Number.isFinite(origStartMs) &&
      Number.isFinite(origEndMs) &&
      origEndMs > origStartMs
        ? origEndMs - origStartMs
        : 60 * 60 * 1000;
    const nextStartIso = shiftIsoTimeToDateKey(event.start, newDateKey);
    const nextEndIso = new Date(
      new Date(nextStartIso).getTime() + durationMs
    ).toISOString();
    startObj = { dateTime: nextStartIso, timeZone };
    endObj = { dateTime: nextEndIso, timeZone };
  }

  const calendarId = event.calendarId || 'primary';
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      calendarId
    )}/events/${encodeURIComponent(event.id)}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        start: startObj,
        end: endObj,
      }),
    }
  );

  if (res.status === 401) {
    throw new GoogleApiAuthError();
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Could not reschedule calendar event (${res.status}): ${errText}`);
  }

  const updated = (await res.json()) as GoogleCalendarEventRaw;
  return {
    ...event,
    start: updated.start?.dateTime ?? updated.start?.date ?? startObj.dateTime ?? newDateKey,
    end: updated.end?.dateTime ?? updated.end?.date ?? endObj.dateTime ?? newDateKey,
  };
}

export async function ensureDualGoogleTaskLists(
  accessToken: string
): Promise<Record<ChecklistCategory, string>> {
  const res = await fetch(
    'https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=50',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (res.status === 401) {
    throw new GoogleApiAuthError();
  }
  if (!res.ok) {
    throw new Error(`Google Tasks returned ${res.status}.`);
  }

  const data = (await res.json()) as { items?: GoogleTaskListRaw[] };
  const lists = data.items ?? [];

  let dailyList = lists.find(
    (l) => l.title.toLowerCase() === 'daily uni life'
  );
  let studyList = lists.find((l) => {
    const lower = l.title.toLowerCase();
    return lower === 'study & work' || lower === 'studying & uni';
  });

  if (!dailyList) {
    dailyList =
      lists.find((l) => classifyChecklistCategory(l.title) === 'daily_life') ??
      undefined;
  }
  if (!studyList) {
    studyList =
      lists.find((l) => classifyChecklistCategory(l.title) === 'study_uni') ??
      undefined;
  }

  if (!dailyList) {
    const createRes = await fetch(
      'https://tasks.googleapis.com/tasks/v1/users/@me/lists',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Daily Uni Life' }),
      }
    );
    if (createRes.status === 401) throw new GoogleApiAuthError();
    if (createRes.ok) {
      dailyList = (await createRes.json()) as GoogleTaskListRaw;
    }
  }

  if (!studyList) {
    const createRes = await fetch(
      'https://tasks.googleapis.com/tasks/v1/users/@me/lists',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Study & Work' }),
      }
    );
    if (createRes.status === 401) throw new GoogleApiAuthError();
    if (createRes.ok) {
      studyList = (await createRes.json()) as GoogleTaskListRaw;
    }
  }

  return {
    daily_life: dailyList?.id ?? '@default',
    study_uni: studyList?.id ?? '@default',
  };
}

export async function fetchGoogleTasks(
  accessToken: string,
  listIds: Record<ChecklistCategory, string>
): Promise<TodoTaskItem[]> {
  const categories: ChecklistCategory[] = ['daily_life', 'study_uni'];
  const uniqueEntries: Array<{ category: ChecklistCategory; listId: string }> = [];
  const seen = new Set<string>();

  for (const category of categories) {
    const listId = listIds[category];
    if (!seen.has(`${category}:${listId}`)) {
      seen.add(`${category}:${listId}`);
      uniqueEntries.push({ category, listId });
    }
  }

  const results = await Promise.all(
    uniqueEntries.map(async ({ category, listId }) => {
      const res = await fetch(
        `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
          listId
        )}/tasks?showCompleted=true&showHidden=true&maxResults=100`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );
      if (res.status === 401) {
        throw new GoogleApiAuthError();
      }
      if (!res.ok) {
        throw new Error(`Google Tasks returned ${res.status}.`);
      }
      const data = (await res.json()) as { items?: GoogleTaskRaw[] };
      return (data.items ?? [])
        .filter((t) => Boolean(t.title?.trim()))
        .map((t) => {
          const isCompleted = t.status === 'completed';
          return {
            id: t.id,
            title: t.title || 'Untitled task',
            notes: t.notes,
            due: t.due,
            completed: isCompleted,
            completedAt: isCompleted
              ? t.completed ?? t.updated ?? new Date().toISOString()
              : undefined,
            category,
            taskListId: listId,
            source: 'google' as const,
            updatedAt: t.updated ?? new Date().toISOString(),
          };
        });
    })
  );

  return results.flat();
}

export async function createGoogleTask(
  accessToken: string,
  listId: string,
  category: ChecklistCategory,
  draft: { title: string; notes?: string; dueDate?: string }
): Promise<TodoTaskItem> {
  const payload: Record<string, string> = {
    title: draft.title,
  };
  if (draft.notes?.trim()) payload.notes = draft.notes.trim();
  if (draft.dueDate?.trim()) {
    payload.due = `${draft.dueDate.trim()}T00:00:00.000Z`;
  }

  const res = await fetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
      listId
    )}/tasks`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }
  );

  if (res.status === 401) {
    throw new GoogleApiAuthError();
  }
  if (!res.ok) {
    throw new Error(`Could not create Google Task (${res.status}).`);
  }

  const created = (await res.json()) as GoogleTaskRaw;
  return {
    id: created.id,
    title: created.title || draft.title,
    notes: created.notes,
    due: created.due,
    completed: created.status === 'completed',
    category,
    taskListId: listId,
    source: 'google',
    updatedAt: created.updated ?? new Date().toISOString(),
  };
}

export async function toggleGoogleTask(
  accessToken: string,
  listId: string,
  taskId: string,
  completed: boolean
): Promise<void> {
  const res = await fetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
      listId
    )}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        status: completed ? 'completed' : 'needsAction',
      }),
    }
  );

  if (res.status === 401) {
    throw new GoogleApiAuthError();
  }
  if (!res.ok) {
    throw new Error(`Could not update task (${res.status}).`);
  }
}

export async function updateGoogleTaskDue(
  accessToken: string,
  listId: string,
  taskId: string,
  dueDate: string
): Promise<void> {
  const dueIso = dueDate.trim() ? `${dueDate.trim()}T00:00:00.000Z` : null;
  const res = await fetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
      listId
    )}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ due: dueIso }),
    }
  );

  if (res.status === 401) {
    throw new GoogleApiAuthError();
  }
  if (!res.ok) {
    throw new Error(`Could not update task due date (${res.status}).`);
  }
}

export async function deleteGoogleTask(
  accessToken: string,
  listId: string,
  taskId: string
): Promise<void> {
  const res = await fetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
      listId
    )}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (res.status === 401) {
    throw new GoogleApiAuthError();
  }
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    throw new Error(`Could not delete task (${res.status}).`);
  }
}
