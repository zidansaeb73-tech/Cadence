import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMinutesToTimeString,
  autoColorizeCalendarEvents,
  buildAutonomousPlan,
  buildHistoryReschedulePlacementDraft,
  buildQuickBarSubjectPlacementDraft,
  buildRRule,
  classifyChecklistCategory,
  computeDayEventLayout,
  mergeRemoteEventsWithLocalMeta,
  mergeRemoteTasksWithLocalMeta,
  extractExamsFromCalendarEvents,
  formatDueStatus,
  formatRRuleHuman,
  getModuleConnectedEcs,
  getWeekDates,
  hasMeaningfulDescription,
  inferFrequencyFromRRule,
  inferWorkTypeFromText,
  isExamPassed,
  matchSubjectInModules,
  mergeCalendarAndStoredExams,
  normalizeParsedAcademicModules,
  normalizeParsedCanvasAssignment,
  normalizeParsedCanvasExam,
  resolveStudyBlockColorId,
  sortExamsByDate,
  stripHtmlToText,
  toLocalDateKey,
} from './schedule';

test('stripHtmlToText extracts clean prose and ignores empty tags', () => {
  assert.equal(stripHtmlToText('<p><br></p>'), '');
  assert.equal(stripHtmlToText(null), '');
  assert.equal(
    stripHtmlToText('<p>Submit <strong>3-page PDF</strong> &amp; cite sources.</p><ul><li>Test A</li></ul>'),
    'Submit 3-page PDF & cite sources.\n• Test A'
  );
});

test('hasMeaningfulDescription detects empty vs real assignment descriptions', () => {
  assert.equal(hasMeaningfulDescription(''), false);
  assert.equal(hasMeaningfulDescription('<p>&nbsp;</p>'), false);
  assert.equal(hasMeaningfulDescription('<p>Read Ch. 4 and upload notes.</p>'), true);
});

test('buildRRule and formatRRuleHuman generate valid Google Calendar recurrence strings', () => {
  assert.equal(buildRRule('none', '2026-12-08'), undefined);
  assert.equal(buildRRule('daily', '2026-12-08'), 'RRULE:FREQ=DAILY');
  assert.equal(buildRRule('weekly', '2026-12-08'), 'RRULE:FREQ=WEEKLY;BYDAY=TU');
  assert.equal(buildRRule('biweekly', '2026-12-08'), 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU');
  assert.equal(buildRRule('monthly', '2026-12-08'), 'RRULE:FREQ=MONTHLY');

  assert.equal(formatRRuleHuman('RRULE:FREQ=WEEKLY;BYDAY=TU'), 'Repeats weekly · Tue');
  assert.equal(formatRRuleHuman('RRULE:FREQ=MONTHLY'), 'Repeats monthly');
  assert.equal(inferFrequencyFromRRule('RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU'), 'biweekly');
});

test('classifyChecklistCategory distinguishes Daily Uni Life vs Study & Work', () => {
  assert.equal(classifyChecklistCategory('Daily Uni Life'), 'daily_life');
  assert.equal(classifyChecklistCategory('Study & Work'), 'study_uni');
  assert.equal(classifyChecklistCategory('Studying & Uni'), 'study_uni');
  assert.equal(classifyChecklistCategory('School Assignments'), 'study_uni');
  assert.equal(classifyChecklistCategory('Personal Projects'), 'study_uni');
  assert.equal(classifyChecklistCategory('Personal Errands'), 'daily_life');
  assert.equal(classifyChecklistCategory('Workout Routine'), 'daily_life');
});

test('formatDueStatus classifies overdue, soon, and normal deadlines', () => {
  const now = new Date('2026-12-07T12:00:00Z');
  assert.equal(formatDueStatus('2026-12-06T12:00:00Z', now).urgency, 'overdue');
  assert.equal(formatDueStatus('2026-12-08T12:00:00Z', now).urgency, 'soon');
  assert.equal(formatDueStatus('2026-12-15T12:00:00Z', now).urgency, 'normal');
  assert.equal(formatDueStatus(null, now).urgency, 'none');
});

test('addMinutesToTimeString advances local time cleanly', () => {
  assert.deepEqual(addMinutesToTimeString('2026-12-07', '15:30', 60), {
    date: '2026-12-07',
    time: '16:30',
  });
});

test('normalizeParsedCanvasAssignment normalizes pasted assignments without summaries', () => {
  const noDesc = normalizeParsedCanvasAssignment(
    {
      courseCode: 'MATH 240',
      title: 'Quiz 8',
      dueAt: '',
      pointsPossible: -1,
      description: '',
    },
    0
  );
  assert.equal(noDesc.dueAt, null);
  assert.equal(noDesc.pointsPossible, null);
  assert.equal(noDesc.hasDescription, false);
  assert.equal(noDesc.plainDescription, '');

  const withDesc = normalizeParsedCanvasAssignment(
    {
      courseCode: 'CS 301',
      title: 'Lab 4',
      dueAt: '2026-12-10T23:59:00',
      pointsPossible: 100,
      description: 'Submit 3-page PDF comparing heap variants.',
    },
    1
  );
  assert.equal(withDesc.hasDescription, true);
  assert.equal(withDesc.plainDescription, 'Submit 3-page PDF comparing heap variants.');
  assert.equal(withDesc.pointsPossible, 100);
});

test('getWeekDates returns Sun-Sat for any anchor date and computeDayEventLayout handles overlaps', () => {
  const week = getWeekDates(new Date(2026, 11, 9)); // Wed Dec 9, 2026
  assert.equal(week.length, 7);
  assert.equal(toLocalDateKey(week[0]), '2026-12-06');
  assert.equal(toLocalDateKey(week[6]), '2026-12-12');

  const layout = computeDayEventLayout(
    [
      {
        id: '1',
        title: 'Lecture',
        start: new Date(2026, 11, 7, 10, 0).toISOString(),
        end: new Date(2026, 11, 7, 11, 30).toISOString(),
        isAllDay: false,
        source: 'preview',
      },
      {
        id: '2',
        title: 'Overlap Office Hours',
        start: new Date(2026, 11, 7, 10, 30).toISOString(),
        end: new Date(2026, 11, 7, 11, 30).toISOString(),
        isAllDay: false,
        source: 'preview',
      },
      {
        id: '3',
        title: 'Afternoon Lab',
        start: new Date(2026, 11, 7, 14, 0).toISOString(),
        end: new Date(2026, 11, 7, 16, 0).toISOString(),
        isAllDay: false,
        source: 'preview',
      },
    ],
    7,
    22
  );

  assert.equal(layout.length, 3);
  assert.equal(layout[0].colCount, 2);
  assert.equal(layout[1].colCount, 2);
  assert.notEqual(layout[0].colIndex, layout[1].colIndex);
  assert.equal(layout[2].colCount, 1);
  assert.equal(layout[2].colIndex, 0);
});

test('module EC calculation, work-type inference, subject matching, and color coding work reliably', () => {
  const modules = [
    {
      id: 'mod-1',
      name: 'Module 1: Computing & Math',
      targetEcs: 15,
      colorId: '9',
      subjects: [
        { id: 'sub-cs', code: 'CS 301', name: 'Algorithms', ecs: 5, colorId: '9' },
        { id: 'sub-math', code: 'MATH 240', name: 'Linear Algebra', ecs: 5, colorId: '7' },
      ],
    },
  ];

  assert.equal(getModuleConnectedEcs(modules[0]), 10);
  assert.equal(inferWorkTypeFromText('MATH 240 Midterm Exam'), 'test');
  assert.equal(inferWorkTypeFromText('CS 301 Lab 4 Report'), 'assignment');
  assert.equal(inferWorkTypeFromText('Review Lecture 7 slides'), 'study');

  const matched = matchSubjectInModules('Complete Linear Algebra Problem Set 6', modules);
  assert.equal(matched?.subject.code, 'MATH 240');
  assert.equal(matched?.module.name, 'Module 1: Computing & Math');

  assert.equal(
    resolveStudyBlockColorId('test', matched?.subject, matched?.module),
    '11'
  );
  assert.equal(
    resolveStudyBlockColorId('assignment', matched?.subject, matched?.module),
    '7'
  );
});

test('exam helpers detect passed exams, retake flags, sorting, and module manual parsing', () => {
  const now = new Date('2026-12-07T12:00:00Z');
  assert.equal(isExamPassed('2026-12-06T09:00:00Z', now), true);
  assert.equal(isExamPassed('2026-12-09T09:00:00Z', now), false);

  const retakeExam = normalizeParsedCanvasExam(
    {
      courseCode: 'CHEM 112',
      title: 'Organic Chemistry Resit Exam',
      dateTime: '2026-12-15T14:00:00',
      location: 'Hall A',
      isRetake: false,
    },
    0
  );
  assert.equal(retakeExam.isRetake, true);
  assert.equal(retakeExam.location, 'Hall A');

  const normalExam = normalizeParsedCanvasExam(
    {
      courseCode: 'MATH 240',
      title: 'Linear Algebra Midterm',
      dateTime: '2026-12-08T10:00:00',
      location: '',
      isRetake: false,
    },
    1
  );
  assert.equal(normalExam.isRetake, false);
  assert.equal(normalExam.location, undefined);

  const sorted = sortExamsByDate([retakeExam, normalExam]);
  assert.equal(sorted[0].courseCode, 'MATH 240');
  assert.equal(sorted[1].courseCode, 'CHEM 112');

  const parsedModules = normalizeParsedAcademicModules([
    {
      name: 'Module 3: Data Systems',
      targetEcs: 15,
      subjects: [
        { code: 'cs 210', name: 'Databases', ecs: 5 },
        { code: 'cs 220', name: 'Distributed Systems', ecs: 10 },
      ],
    },
  ]);
  assert.equal(parsedModules.length, 1);
  assert.equal(parsedModules[0].subjects[0].code, 'CS 210');
  assert.equal(getModuleConnectedEcs(parsedModules[0]), 15);
});

test('buildAutonomousPlan merges modules, assignments, and exams without auto-creating tasks or calendar blocks', () => {
  const plan = buildAutonomousPlan({
    incomingModules: [
      {
        id: 'mod-ai',
        name: 'Module 4: AI Systems',
        targetEcs: 15,
        colorId: '9',
        subjects: [
          { id: 'sub-ml', code: 'CS 410', name: 'Machine Learning', ecs: 5, colorId: '3' },
        ],
      },
    ],
    incomingAssignments: [
      {
        id: 'a-1',
        courseId: 'CS 410',
        courseCode: 'CS 410',
        courseName: 'Machine Learning',
        title: 'Lab 2: Gradient Descent Report',
        dueAt: '2026-12-10T23:59:00',
        pointsPossible: 50,
        rawDescription: 'Compare SGD and Adam on 3 datasets.',
        plainDescription: 'Compare SGD and Adam on 3 datasets.',
        hasDescription: true,
        source: 'canvas',
      },
    ],
    incomingExams: [
      {
        id: 'e-passed',
        courseCode: 'CS 410',
        courseName: 'Machine Learning',
        title: 'Diagnostic Quiz',
        dateTime: '2026-12-05T09:00:00',
        isRetake: false,
        source: 'canvas',
      },
      {
        id: 'e-future',
        courseCode: 'CS 410',
        courseName: 'Machine Learning',
        title: 'Final Exam',
        dateTime: '2026-12-14T13:00:00',
        location: 'Hall B',
        isRetake: false,
        source: 'canvas',
      },
    ],
    existingModules: [],
    existingAssignments: [],
    existingExams: [],
    hadCustomImport: false,
  });

  assert.equal(plan.modules.length, 1);
  assert.equal(plan.assignments.length, 1);
  assert.equal(plan.exams.length, 2);
  assert.equal('newStudyTasks' in plan, false);
  assert.equal('newCalendarDrafts' in plan, false);
});

test('filterOutModuleCalendarEvents removes module blocks while keeping personal events', async () => {
  const { filterOutModuleCalendarEvents } = await import('./schedule');
  const events = [
    { id: 'preview-ev-1', title: 'CS 301 Lecture' },
    { id: 'preview-ev-3', title: 'Campus Gym Conditioning' },
    { id: 'auto-ev-123', title: 'CS 410: Lab 2' },
    { id: 'google-tracked-99', title: 'Exam Prep · CS 410' },
    { id: 'google-personal-5', title: 'Dentist Appointment' },
  ];
  const remaining = filterOutModuleCalendarEvents(
    events,
    new Set(['google-tracked-99'])
  );
  assert.deepEqual(
    remaining.map((e) => e.id),
    ['preview-ev-3', 'google-personal-5']
  );
});

test('inferEventContext uses a matching lighter shade of subject color for both study and assignment, and crimson for exams', async () => {
  const {
    GENERAL_EVENT_COLOR_ID,
    getGoogleColorHex,
    getSubjectWorkHex,
    inferEventContext,
  } = await import('./schedule');
  const modules = [
    {
      id: 'mod-1',
      name: 'Module 1: Core Computing',
      targetEcs: 10,
      colorId: '9',
      subjects: [
        { id: 'sub-cs301', code: 'CS 301', name: 'Algorithms', ecs: 5, colorId: '9' },
        { id: 'sub-math', code: 'MATH 240', name: 'Linear Algebra', ecs: 5, colorId: '9' },
      ],
    },
  ];

  const studyCtx = inferEventContext('Study math eigenvalues', modules);
  assert.equal(studyCtx.category, 'study_uni');
  assert.equal(studyCtx.workType, 'study');
  assert.equal(studyCtx.matchedSubject?.id, 'sub-math');
  assert.equal(studyCtx.colorId, '9'); // Same subject colorId for study
  const studyHex = getSubjectWorkHex('study', modules[0].subjects[1], modules[0]);
  const workHex = getSubjectWorkHex('assignment', modules[0].subjects[1], modules[0]);
  assert.equal(studyHex, workHex); // Study and Work match each other
  assert.notEqual(studyHex, getGoogleColorHex('9')); // Lighter shade distinct from classes
  assert.equal(
    getSubjectWorkHex('submission', modules[0].subjects[1], modules[0]),
    getGoogleColorHex('9')
  );

  const assignCtx = inferEventContext('CS 301 Lab 4 assignment', modules);
  assert.equal(assignCtx.category, 'study_uni');
  assert.equal(assignCtx.workType, 'assignment');
  assert.equal(assignCtx.colorId, '9'); // Same subject colorId for assignment

  const examCtx = inferEventContext('MATH 240 Midterm Exam', modules);
  assert.equal(examCtx.category, 'study_uni');
  assert.equal(examCtx.workType, 'test');
  assert.equal(examCtx.colorId, '11');

  const generalCtx = inferEventContext('Dentist appointment downtown', modules);
  assert.equal(generalCtx.category, 'daily_life');
  assert.equal(generalCtx.workType, undefined);
  assert.equal(generalCtx.colorId, GENERAL_EVENT_COLOR_ID);

  // Even with no modules (e.g., right after a module reset), Study and Work still match each other
  const unmatchedStudy = inferEventContext('Study session', []);
  const unmatchedWork = inferEventContext('Homework', []);
  assert.equal(unmatchedStudy.colorId, unmatchedWork.colorId);
  assert.equal(unmatchedStudy.shadeHex, unmatchedWork.shadeHex);
  assert.notEqual(unmatchedStudy.shadeHex, getGoogleColorHex(unmatchedStudy.colorId));
});

test('parseManualCanvasJson parses generic templates and markdown-fenced JSON locally with zero hardcoded module bias', async () => {
  const {
    BLANK_MODULE_TEMPLATE,
    EXTERNAL_AI_IMPORT_PROMPT,
    parseManualCanvasJson,
  } = await import('./manualImport');

  // Ensure the reusable prompt is completely adaptable to any future module
  assert.doesNotMatch(
    EXTERNAL_AI_IMPORT_PROMPT,
    /Smart Environments|MATH2|Math2|se-core|Interactive Visualisation/i
  );
  assert.match(EXTERNAL_AI_IMPORT_PROMPT, /module manual/i);

  const fromTemplate = parseManualCanvasJson(BLANK_MODULE_TEMPLATE);
  assert.equal(fromTemplate.modules.length, 1);
  assert.equal(fromTemplate.assignments.length, 0);
  assert.equal(fromTemplate.exams.length, 0);

  const fenced = `\`\`\`json
  {
    "modules": [],
    "assignments": [
      {
        "courseCode": "BIO101",
        "courseName": "Intro Biology",
        "title": "Lab Report 1",
        "dueAt": "2027-02-18T23:59:00",
        "description": "Submit PDF on Canvas.",
        "personalNote": "Double-check chart labels"
      }
    ],
    "exams": []
  }
  \`\`\``;
  const fromFenced = parseManualCanvasJson(fenced);
  assert.equal(fromFenced.assignments.length, 1);
  assert.equal(fromFenced.assignments[0].personalNote, 'Double-check chart labels');
  assert.equal('newStudyTasks' in fromFenced, false);

  assert.throws(() => parseManualCanvasJson('not valid json'), /Could not read JSON/i);
  assert.throws(() => parseManualCanvasJson('{}'), /No modules found in the JSON/i);

  // Real-world messy AI output: intro/outro prose + code fence + comment + trailing comma + smart quotes
  const messyAiReply = `Sure! Here is your module JSON [v1]:

\`\`\`json
{
  // extracted module
  “modules”: [
    {
      “name”: “Module 2: Networks”,
      “targetEcs”: 15,
      “subjects”: [
        { “code”: “NET”, “name”: “Networking”, “ecs”: 5, “linkGroup”: “”, },
      ],
    },
  ],
}
\`\`\`

Let me know if you need anything else!`;
  const fromMessy = parseManualCanvasJson(messyAiReply);
  assert.equal(fromMessy.modules.length, 1);
  assert.equal(fromMessy.modules[0].name, 'Module 2: Networks');
  assert.equal(fromMessy.modules[0].subjects[0].code, 'NET');

  // Unfenced prose with stray [brackets] before JSON object
  const proseWithBrackets = `Here [draft] is the output:\n{"modules":[{"name":"Term A","targetEcs":10,"subjects":[{"code":"CS1","name":"CS","ecs":10}]}]}\nDone!`;
  const fromProse = parseManualCanvasJson(proseWithBrackets);
  assert.equal(fromProse.modules.length, 1);
  assert.equal(fromProse.modules[0].name, 'Term A');

  // Single module object without { "modules": [...] } wrapper
  const singleMod = `{"name":"Term B","targetEcs":5,"subjects":[{"code":"BIO","name":"Biology","ecs":5}]}`;
  const fromSingle = parseManualCanvasJson(singleMod);
  assert.equal(fromSingle.modules.length, 1);
  assert.equal(fromSingle.modules[0].name, 'Term B');

  // Bare array of modules
  const bareArray = `[{"name":"Term C","targetEcs":5,"subjects":[{"code":"PHY","name":"Physics","ecs":5}]}]`;
  const fromBare = parseManualCanvasJson(bareArray);
  assert.equal(fromBare.modules.length, 1);
  assert.equal(fromBare.modules[0].name, 'Term C');
});

test('daily reminder events format as Day reminder and stay off the hourly timed grid', async () => {
  const { formatEventTimeRange } = await import('./schedule');
  const reminder = {
    id: 'rem-1',
    title: 'Buy oat milk',
    start: new Date(2026, 11, 10, 9, 0).toISOString(),
    end: new Date(2026, 11, 10, 9, 0).toISOString(),
    isAllDay: false,
    isReminder: true,
    source: 'preview' as const,
  };
  const timedStudy = {
    id: 'study-1',
    title: 'CS 301: Algorithms',
    start: new Date(2026, 11, 10, 14, 0).toISOString(),
    end: new Date(2026, 11, 10, 15, 30).toISOString(),
    isAllDay: false,
    source: 'preview' as const,
  };

  assert.equal(formatEventTimeRange(reminder), 'Day reminder');
  const layout = computeDayEventLayout([reminder, timedStudy], 7, 22);
  assert.equal(layout.length, 1);
  assert.equal(layout[0].event.id, 'study-1');
});

test('formatExamDaysLeft shows remaining days for upcoming exams and null once done', async () => {
  const { formatExamDaysLeft } = await import('./schedule');
  const now = new Date('2026-12-10T11:00:00');

  assert.equal(formatExamDaysLeft('2026-12-08T09:30:00', now), null);
  assert.equal(formatExamDaysLeft('2026-12-10T09:00:00', now), null);
  assert.equal(formatExamDaysLeft('2026-12-10T16:00:00', now), 'Today');
  assert.equal(formatExamDaysLeft('2026-12-11T10:00:00', now), '1 day left');
  assert.equal(formatExamDaysLeft('2026-12-13T10:00:00', now), '3 days left');
  assert.equal(formatExamDaysLeft('', now), null);
});

test('calendar layout covers 6 AM to 12 AM midnight and short date formatting stays consistent', async () => {
  const { formatShortDueDate } = await import('./schedule');
  const layout = computeDayEventLayout(
    [
      {
        id: 'early',
        title: 'Early Study',
        start: new Date(2026, 11, 10, 6, 0).toISOString(),
        end: new Date(2026, 11, 10, 7, 0).toISOString(),
        isAllDay: false,
        source: 'preview',
      },
      {
        id: 'late',
        title: 'Late Review',
        start: new Date(2026, 11, 10, 22, 30).toISOString(),
        end: new Date(2026, 11, 10, 23, 30).toISOString(),
        isAllDay: false,
        source: 'preview',
      },
    ],
    6,
    24
  );

  assert.equal(layout.length, 2);
  assert.equal(layout[0].topPct, 0);
  assert.ok(layout[1].topPct > 90);
  assert.match(formatShortDueDate('2026-12-11'), /Dec\s+11/);
});

test('completed tasks stay crossed out for 24 hours since completion, then clear, and sync into history', async () => {
  const {
    isTaskVisibleInActiveList,
    syncCompletedTasksToHistory,
  } = await import('./schedule');
  const now = new Date('2026-12-10T15:00:00');
  const completedToday = {
    id: 't-today',
    title: 'Review CS 301 slides',
    completed: true,
    completedAt: '2026-12-10T09:15:00',
    category: 'study_uni' as const,
    source: 'preview' as const,
    updatedAt: '2026-12-10T09:15:00',
  };
  const completedWithin24hYesterday = {
    id: 't-yest-recent',
    title: 'Late night task',
    completed: true,
    completedAt: '2026-12-09T18:00:00', // 21h ago -> still visible
    category: 'daily_life' as const,
    source: 'preview' as const,
    updatedAt: '2026-12-09T18:00:00',
  };
  const completedYesterday = {
    id: 't-yest',
    title: 'Pay dorm bill',
    completed: true,
    completedAt: '2026-12-09T14:59:00', // >24h ago -> hidden
    category: 'daily_life' as const,
    source: 'preview' as const,
    updatedAt: '2026-12-09T14:59:00',
  };
  const stillOpen = {
    id: 't-open',
    title: 'Buy oats',
    completed: false,
    category: 'daily_life' as const,
    source: 'preview' as const,
    updatedAt: '2026-12-08T10:00:00',
  };

  assert.equal(isTaskVisibleInActiveList(completedToday, now), true);
  assert.equal(isTaskVisibleInActiveList(completedWithin24hYesterday, now), true);
  assert.equal(isTaskVisibleInActiveList(completedYesterday, now), false);
  assert.equal(isTaskVisibleInActiveList(stillOpen, now), true);

  const history = syncCompletedTasksToHistory(
    [completedToday, completedYesterday, stillOpen],
    []
  );
  assert.equal(history.length, 2);
  assert.equal(history[0].id, 't-today');
  assert.equal(history[1].id, 't-yest');

  // Uncompleting removes the item from history while retaining past entries
  const updatedHistory = syncCompletedTasksToHistory(
    [{ ...completedToday, completed: false, completedAt: undefined }, completedYesterday],
    history
  );
  assert.deepEqual(
    updatedHistory.map((h) => h.id),
    ['t-yest']
  );
});

test('autoColorizeCalendarEvents assigns system subject/study/exam colors to uniform Google classes', async () => {
  const { autoColorizeCalendarEvents, GENERAL_EVENT_COLOR_ID } = await import('./schedule');
  const modules = [
    {
      id: 'mod-1',
      name: 'Core Computing',
      targetEcs: 10,
      colorId: '9',
      subjects: [
        { id: 'sub-cs', code: 'CS 301', name: 'Algorithms', ecs: 5, colorId: '9' },
        { id: 'sub-chem', code: 'CHEM 112', name: 'Organic Chemistry', ecs: 5, colorId: '2' },
      ],
    },
  ];

  const googleEvents = [
    {
      id: 'g-1',
      title: 'CS 301: Algorithms Lecture',
      start: '2026-12-10T10:00:00',
      end: '2026-12-10T11:15:00',
      isAllDay: false,
      colorId: '9',
      source: 'google' as const,
    },
    {
      id: 'g-2',
      title: 'CHEM 112 Organic Chemistry Lecture',
      start: '2026-12-10T14:00:00',
      end: '2026-12-10T15:30:00',
      isAllDay: false,
      colorId: '9', // Uniform color from Google Calendar
      source: 'google' as const,
    },
    {
      id: 'g-3',
      title: 'CHEM 112 Study Review',
      start: '2026-12-10T17:00:00',
      end: '2026-12-10T18:00:00',
      isAllDay: false,
      colorId: '9',
      source: 'google' as const,
    },
    {
      id: 'g-4',
      title: 'PHYS 210: Mechanics Lecture', // Unknown subject with course code
      start: '2026-12-11T09:00:00',
      end: '2026-12-11T10:00:00',
      isAllDay: false,
      colorId: '9',
      source: 'google' as const,
    },
    {
      id: 'g-5',
      title: 'Dentist Visit',
      start: '2026-12-11T16:00:00',
      end: '2026-12-11T17:00:00',
      isAllDay: false,
      source: 'google' as const,
    },
  ];

  const colorized = autoColorizeCalendarEvents(googleEvents, modules);
  assert.equal(colorized[0].colorId, '9');
  assert.equal(colorized[0].workType, 'assignment');
  assert.equal(colorized[1].colorId, '2'); // Subject Sage instead of uniform Google '9'
  assert.equal(colorized[1].workType, 'assignment');
  assert.equal(colorized[2].workType, 'study');
  assert.ok(colorized[3].colorId); // Deterministic course color assigned
  assert.equal(colorized[3].workType, 'assignment');
  assert.equal(colorized[4].colorId, GENERAL_EVENT_COLOR_ID);
});

test('inferWorkTypeFromText and isAssignmentSubmissionOnCalendar separate submissions from assignment work without redundancy', async () => {
  const {
    formatWorkTypeLabel,
    isAssignmentSubmissionOnCalendar,
  } = await import('./schedule');

  assert.equal(inferWorkTypeFromText('Submit Lab 4 report PDF'), 'submission');
  assert.equal(inferWorkTypeFromText('Peer Review Draft Upload'), 'submission');
  assert.equal(inferWorkTypeFromText('Work on Linear Algebra Problem Set 6'), 'assignment');
  assert.equal(inferWorkTypeFromText('CS 301: Review Lecture 7 slides'), 'study');

  assert.equal(formatWorkTypeLabel('submission'), 'Submit');
  assert.equal(formatWorkTypeLabel('assignment'), 'Work');
  assert.equal(formatWorkTypeLabel('study'), 'Study');
  assert.equal(formatWorkTypeLabel('test'), 'Exam');

  const assignment = {
    id: 'a-1',
    courseId: 'CS 301',
    courseName: 'Algorithms',
    courseCode: 'CS 301',
    title: 'Lab 4: Shortest-Path Heap Benchmarks',
    dueAt: '2026-12-11T23:59:00',
    pointsPossible: 100,
    rawDescription: '',
    plainDescription: '',
    hasDescription: false,
    source: 'preview' as const,
  };

  // A work session on Dec 10 does NOT hide the Dec 11 submission deadline flag
  const workEvent = {
    id: 'ev-work',
    title: 'Work: CS 301: Lab 4: Shortest-Path Heap Benchmarks',
    start: '2026-12-10T14:00:00',
    end: '2026-12-10T15:30:00',
    isAllDay: false,
    workType: 'assignment' as const,
    source: 'preview' as const,
  };
  assert.equal(isAssignmentSubmissionOnCalendar(assignment, [workEvent], []), false);

  // An explicit submission event on Dec 11 deduplicates the deadline chip
  const subEvent = {
    id: 'ev-sub',
    title: 'Submit: Lab 4: Shortest-Path Heap Benchmarks',
    start: '2026-12-11T23:00:00',
    end: '2026-12-11T23:59:00',
    isAllDay: false,
    workType: 'submission' as const,
    source: 'preview' as const,
  };
  assert.equal(isAssignmentSubmissionOnCalendar(assignment, [subEvent], []), true);
});

test('buildSubmissionCalendarEvents places submission deadlines on timed schedule grid with Due time label', async () => {
  const { buildSubmissionCalendarEvents, formatEventTimeRange } = await import('./schedule');

  const assignment = {
    id: 'a-due-1',
    courseId: 'CS 301',
    courseName: 'Algorithms',
    courseCode: 'CS 301',
    title: 'Lab 4: Shortest-Path Heap Benchmarks',
    dueAt: '2026-12-11T23:59:00',
    pointsPossible: 100,
    rawDescription: '',
    plainDescription: '',
    hasDescription: false,
    source: 'preview' as const,
  };

  const modules = [
    {
      id: 'mod-1',
      name: 'Module 1',
      targetEcs: 5,
      colorId: '9',
      subjects: [
        { id: 'sub-cs301', code: 'CS 301', name: 'Algorithms', ecs: 5, colorId: '9' },
      ],
    },
  ];

  const blocks = buildSubmissionCalendarEvents([assignment], [], [], modules);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].title, 'Lab 4: Shortest-Path Heap Benchmarks');
  assert.equal(blocks[0].subjectLabel, 'Algorithms');
  assert.equal(blocks[0].description, undefined);
  assert.equal(blocks[0].isReminder, false);
  assert.equal(blocks[0].workType, 'submission');
  assert.equal(blocks[0].colorId, '9');
  assert.ok(formatEventTimeRange(blocks[0]).startsWith('Due '));
});

test('buildAutonomousPlan reconciles per-module pastes into Module 1 header with distinct subject subheaders', () => {
  // Case 1: Parser returned Module 1 with a single catch-all "Module 1" subject while assignments span Calculus & Linear Algebra
  const planFromPlaceholder = buildAutonomousPlan({
    incomingModules: [
      {
        id: 'mod-p1',
        name: 'Module 1: Mathematics Foundations',
        targetEcs: 15,
        colorId: '9',
        subjects: [
          { id: 'sub-catchall', code: 'MOD 1', name: 'Module 1: Mathematics Foundations', ecs: 15, colorId: '9' },
        ],
      },
    ],
    incomingAssignments: [
      {
        id: 'a-calc',
        courseId: 'CALC',
        courseCode: 'CALC',
        courseName: 'Calculus I',
        title: 'Homework 1: Limits',
        dueAt: '2026-12-10T23:59:00',
        pointsPossible: null,
        rawDescription: '',
        plainDescription: '',
        hasDescription: false,
        source: 'canvas',
      },
      {
        id: 'a-alg',
        courseId: 'ALG',
        courseCode: 'ALG',
        courseName: 'Linear Algebra',
        title: 'Matrix Proofs',
        dueAt: '2026-12-12T23:59:00',
        pointsPossible: null,
        rawDescription: '',
        plainDescription: '',
        hasDescription: false,
        source: 'canvas',
      },
    ],
    incomingExams: [],
    existingModules: [],
    existingAssignments: [],
    existingExams: [],
    hadCustomImport: false,
  });

  assert.equal(planFromPlaceholder.modules.length, 1);
  assert.equal(planFromPlaceholder.modules[0].name, 'Module 1: Mathematics Foundations');
  assert.deepEqual(
    planFromPlaceholder.modules[0].subjects.map((s) => s.code),
    ['CALC', 'ALG']
  );
  assert.notEqual(
    planFromPlaceholder.modules[0].subjects[0].colorId,
    planFromPlaceholder.modules[0].subjects[1].colorId
  );

  // Case 2: Pasting module assignments without an explicit EC table creates Module 1 with those subjects instead of leaking preview modules
  const planWithoutEcTable = buildAutonomousPlan({
    incomingModules: [],
    incomingAssignments: [
      {
        id: 'a-sys',
        courseId: 'SYS 101',
        courseCode: 'SYS 101',
        courseName: 'Computer Systems',
        title: 'Lab 1: Assembly',
        dueAt: '2026-12-11T23:59:00',
        pointsPossible: null,
        rawDescription: '',
        plainDescription: '',
        hasDescription: false,
        source: 'canvas',
      },
    ],
    incomingExams: [],
    existingModules: [
      {
        id: 'preview-old',
        name: 'Preview Old Module',
        targetEcs: 15,
        colorId: '9',
        subjects: [{ id: 's-old', code: 'OLD 1', name: 'Old', ecs: 5, colorId: '9' }],
      },
    ],
    existingAssignments: [],
    existingExams: [],
    hadCustomImport: false,
  });

  assert.equal(planWithoutEcTable.modules.length, 1);
  assert.equal(planWithoutEcTable.modules[0].name, 'Module 1');
  assert.deepEqual(
    planWithoutEcTable.modules[0].subjects.map((s) => s.code),
    ['SYS 101']
  );
});

test('buildAutonomousPlan binds exams to module subjects without inventing fake subjects from exams', () => {
  const plan = buildAutonomousPlan({
    incomingModules: [],
    incomingAssignments: [
      {
        id: 'a-regular',
        courseId: 'STAT',
        courseCode: 'STAT 201',
        courseName: 'Probability & Statistics',
        title: 'Problem Set 3',
        dueAt: '2026-12-11T23:59:00',
        pointsPossible: null,
        rawDescription: '',
        plainDescription: '',
        hasDescription: false,
        source: 'canvas',
      },
      {
        id: 'a-misplaced-exam',
        courseId: 'COURSE',
        courseCode: 'COURSE',
        courseName: 'Course',
        title: 'Probability & Statistics Midterm Exam',
        dueAt: '2026-12-15T10:00:00',
        pointsPossible: null,
        rawDescription: '',
        plainDescription: '',
        hasDescription: false,
        source: 'canvas',
      },
    ],
    incomingExams: [
      {
        id: 'ex-inferred',
        courseCode: 'EXAM',
        courseName: 'Exam',
        title: 'Organic Chemistry Resit Exam',
        dateTime: '2026-12-18T14:00:00',
        isRetake: true,
        source: 'canvas',
      },
    ],
    existingModules: [],
    existingAssignments: [],
    existingExams: [],
    hadCustomImport: false,
  });

  // Misplaced midterm moves out of assignments into exams
  assert.equal(plan.assignments.length, 1);
  assert.equal(plan.assignments[0].title, 'Problem Set 3');
  assert.equal(plan.exams.length, 2);

  // Only real course subjects belong in Module 1 — standalone exams must NOT become fake subjects
  assert.equal(plan.modules.length, 1);
  assert.deepEqual(
    plan.modules[0].subjects.map((s) => s.code),
    ['STAT 201']
  );

  // Matching exam binds to its module subject, while unmatched exam infers a clean label without polluting modules
  const statExam = plan.exams.find((e) => /Midterm/i.test(e.title));
  const chemExam = plan.exams.find((e) => /Organic Chemistry/i.test(e.title));
  assert.equal(statExam?.courseCode, 'STAT 201');
  assert.ok(statExam?.subjectId);
  assert.notEqual(chemExam?.courseCode, 'EXAM');
  assert.equal(chemExam?.subjectId, undefined);
});

test('extractExamsFromCalendarEvents and mergeCalendarAndStoredExams read TimeEdit calendar exam blocks and deduplicate', () => {
  const modules = [
    {
      id: 'mod-1',
      name: 'Module 1',
      targetEcs: 15,
      colorId: '9',
      subjects: [
        { id: 'sub-math', code: 'MATH 240', name: 'Linear Algebra', ecs: 5, colorId: '9' },
        { id: 'sub-cs', code: 'CS 301', name: 'Algorithms', ecs: 5, colorId: '7' },
      ],
    },
  ];

  const calendarEvents = [
    {
      id: 'te-1',
      title: 'Exam of Linear Algebra',
      start: '2026-12-16T09:00:00',
      end: '2026-12-16T11:30:00',
      location: 'Therm 1',
      isAllDay: false,
      source: 'google' as const,
    },
    {
      id: 'te-2',
      title: 'Algorithms Tentamen Herkansing',
      start: '2026-12-20T13:30:00',
      end: '2026-12-20T16:00:00',
      location: 'Sports Hall 2',
      isAllDay: false,
      source: 'google' as const,
    },
    {
      id: 'te-3',
      title: 'CHEM 112: Reaction Mechanisms Retake Exam',
      start: '2026-12-22T10:00:00',
      end: '2026-12-22T12:00:00',
      isAllDay: false,
      source: 'google' as const,
    },
    {
      id: 'prep-1',
      title: 'Exam Prep · MATH 240: Linear Algebra Final',
      start: '2026-12-15T14:00:00',
      end: '2026-12-15T15:30:00',
      isAllDay: false,
      workType: 'test' as const,
      source: 'preview' as const,
    },
    {
      id: 'lec-1',
      title: 'Linear Algebra Lecture 8',
      start: '2026-12-10T10:00:00',
      end: '2026-12-10T11:30:00',
      isAllDay: false,
      source: 'google' as const,
    },
  ];

  const extracted = extractExamsFromCalendarEvents(calendarEvents, modules);
  assert.equal(extracted.length, 3);
  assert.equal(extracted[0].subjectId, 'sub-math');
  assert.equal(extracted[0].courseCode, 'MATH 240');
  assert.equal(extracted[0].isRetake, false);
  assert.equal(extracted[0].location, 'Therm 1');
  assert.equal(extracted[0].source, 'calendar');

  assert.equal(extracted[1].subjectId, 'sub-cs');
  assert.equal(extracted[1].courseCode, 'CS 301');
  assert.equal(extracted[1].isRetake, true);

  assert.equal(extracted[2].courseCode, 'CHEM 112');
  assert.equal(extracted[2].isRetake, true);

  // Deduplicates against stored Canvas/manual exam on the same date/subject while preserving location
  const storedExams = [
    {
      id: 'canvas-math-final',
      courseCode: 'MATH 240',
      courseName: 'Linear Algebra',
      title: 'Linear Algebra Written Exam',
      dateTime: '2026-12-16T09:00:00',
      isRetake: false,
      source: 'canvas' as const,
    },
  ];

  const merged = mergeCalendarAndStoredExams(
    storedExams,
    calendarEvents,
    modules,
    new Set(['cal-exam-te-3'])
  );
  assert.equal(merged.length, 2);
  const mathMerged = merged.find((e) => e.subjectId === 'sub-math');
  assert.equal(mathMerged?.location, 'Therm 1');
  assert.equal(merged.some((e) => e.id === 'cal-exam-te-3'), false);
});

test('normalizeParsedAcademicModules and groupModuleSubjects group linked pass/fail EC subjects cleanly', async () => {
  const { groupModuleSubjects } = await import('./schedule');
  const parsed = normalizeParsedAcademicModules([
    {
      name: 'Module 2: Smart Environments',
      targetEcs: 15,
      subjects: [
        { code: 'SE 101', name: 'Sensors & Interfacing', ecs: 4, linkGroup: 'linked-1' },
        { code: 'SE 102', name: 'Academic Skills', ecs: 2, linkGroup: 'orphan-solo' },
        { code: 'SE 103', name: 'Embedded Systems Project', ecs: 6, linkGroup: 'linked-1' },
        { code: 'SE 104', name: 'Signal Processing', ecs: 3 },
      ],
    },
  ]);

  assert.equal(parsed.length, 1);
  // Linked subjects are ordered contiguously and orphan singleton linkGroup is cleared
  assert.deepEqual(
    parsed[0].subjects.map((s) => s.code),
    ['SE 101', 'SE 103', 'SE 102', 'SE 104']
  );
  assert.equal(parsed[0].subjects[2].linkGroup, undefined);

  const clusters = groupModuleSubjects(parsed[0].subjects);
  assert.equal(clusters.length, 3);
  assert.equal(clusters[0].isLinked, true);
  assert.equal(clusters[0].combinedEcs, 10);
  assert.deepEqual(
    clusters[0].subjects.map((s) => s.code),
    ['SE 101', 'SE 103']
  );
  assert.equal(clusters[1].isLinked, false);
  assert.equal(clusters[2].isLinked, false);
});

test('resolveAssignmentCompletion classifies completed assignments as Submitted or Submitted late instead of Overdue', async () => {
  const { resolveAssignmentCompletion } = await import('./schedule');

  const assignmentOnTime = {
    id: 'a-1',
    courseId: 'CS 301',
    courseName: 'Algorithms',
    courseCode: 'CS 301',
    title: 'Lab 4: Shortest-Path Heap Benchmarks',
    dueAt: '2026-12-10T23:59:00',
    pointsPossible: 100,
    rawDescription: '',
    plainDescription: '',
    hasDescription: false,
    source: 'canvas' as const,
  };

  const assignmentLate = {
    ...assignmentOnTime,
    id: 'a-2',
    courseCode: 'MATH 240',
    courseName: 'Linear Algebra',
    title: 'Problem Set 6',
    dueAt: '2026-12-09T17:00:00',
  };

  const assignmentOpen = {
    ...assignmentOnTime,
    id: 'a-3',
    title: 'Unfinished Lab 5',
    dueAt: '2026-12-08T17:00:00',
  };

  const tasks = [
    {
      id: 't-1',
      title: 'CS 301: Lab 4: Shortest-Path Heap Benchmarks',
      completed: true,
      completedAt: '2026-12-10T20:15:00',
      category: 'study_uni' as const,
      workType: 'assignment' as const,
      source: 'preview' as const,
      updatedAt: '2026-12-10T20:15:00',
    },
  ];

  // Even after daily To-Do clears yesterday's task, History retains completion status
  const history = [
    {
      id: 't-hist-late',
      title: 'Work · MATH 240: Problem Set 6',
      category: 'study_uni' as const,
      workType: 'assignment' as const,
      completedAt: '2026-12-10T09:00:00',
    },
  ];

  const onTimeStatus = resolveAssignmentCompletion(assignmentOnTime, tasks, history);
  assert.equal(onTimeStatus.isCompleted, true);
  assert.equal(onTimeStatus.statusLabel, 'Submitted');

  const lateStatus = resolveAssignmentCompletion(assignmentLate, tasks, history);
  assert.equal(lateStatus.isCompleted, true);
  assert.equal(lateStatus.statusLabel, 'Submitted late');

  const openStatus = resolveAssignmentCompletion(assignmentOpen, tasks, history);
  assert.equal(openStatus.isCompleted, false);

  const directOnTime = resolveAssignmentCompletion(
    {
      ...assignmentOnTime,
      submitted: true,
      submittedAt: '2026-12-10T18:00:00',
    },
    [],
    []
  );
  assert.equal(directOnTime.isCompleted, true);
  assert.equal(directOnTime.statusLabel, 'Submitted');

  const directLate = resolveAssignmentCompletion(
    {
      ...assignmentLate,
      submitted: true,
      submittedAt: '2026-12-11T08:00:00',
    },
    [],
    []
  );
  assert.equal(directLate.isCompleted, true);
  assert.equal(directLate.statusLabel, 'Submitted late');
});

test('createPreviewCalendarEvents does not auto-plot study, work, or exam prep blocks onto the schedule', async () => {
  const { createPreviewCalendarEvents } = await import('../data/previewData');
  const events = createPreviewCalendarEvents();
  const autoPlanned = events.filter((ev) => Boolean(ev.workType));
  assert.equal(autoPlanned.length, 0);
});

test('completed assignments stay visible in Upcoming for at least a day and sync to History', async () => {
  const {
    isAssignmentVisibleInUpcoming,
    syncCompletedAssignmentsToHistory,
  } = await import('./schedule');

  const now = new Date('2026-12-21T12:00:00');

  assert.equal(
    isAssignmentVisibleInUpcoming(
      { isCompleted: false },
      now
    ),
    true
  );

  // Completed 20 hours ago on previous calendar day -> still within 24h, stays visible
  assert.equal(
    isAssignmentVisibleInUpcoming(
      {
        isCompleted: true,
        statusLabel: 'Submitted',
        completedAt: '2026-12-20T16:00:00',
      },
      now
    ),
    true
  );

  // Completed 30 hours ago on previous calendar day -> hidden from Upcoming
  assert.equal(
    isAssignmentVisibleInUpcoming(
      {
        isCompleted: true,
        statusLabel: 'Submitted',
        completedAt: '2026-12-20T06:00:00',
      },
      now
    ),
    false
  );

  const assignment = {
    id: 'a-sync-1',
    courseId: 'CS 301',
    courseCode: 'CS 301',
    courseName: 'Algorithms',
    title: 'Lab 4 Benchmarks',
    dueAt: '2026-12-22T23:59:00',
    pointsPossible: 100,
    rawDescription: '',
    plainDescription: '',
    hasDescription: false,
    submitted: true,
    submittedAt: '2026-12-21T10:30:00',
    source: 'canvas' as const,
  };

  const added = syncCompletedAssignmentsToHistory([assignment], []);
  assert.equal(added.length, 1);
  assert.equal(added[0].id, 'assign-hist-a-sync-1');
  assert.equal(added[0].workType, 'submission');
  assert.equal(added[0].notes, 'CS 301');

  // Calling again with no change returns identical array reference
  assert.equal(syncCompletedAssignmentsToHistory([assignment], added), added);

  // Unchecking removes it from History
  const removed = syncCompletedAssignmentsToHistory(
    [{ ...assignment, submitted: false, submittedAt: undefined }],
    added
  );
  assert.equal(removed.length, 0);
});

test('ensureDistinctSubjectColors and formatSubjectDisplayLabel keep colors unique and labels non-repeating', async () => {
  const {
    ensureDistinctSubjectColors,
    formatSubjectDisplayLabel,
    getGoogleColorHex,
  } = await import('./schedule');

  const rebalanced = ensureDistinctSubjectColors([
    {
      id: 'mod-smart',
      name: 'Module 2: Smart Environments',
      targetEcs: 15,
      colorId: '9',
      subjects: [
        { id: 's1', code: 'SE LEC', name: 'SE Lectures', ecs: 1.5, colorId: '2' },
        { id: 's2', code: 'PPC', name: 'Programming', ecs: 2.5, colorId: '2' },
        { id: 's3', code: 'PROF DEV', name: 'Professional Development', ecs: 1, colorId: '11' },
      ],
    },
  ]);

  const colors = rebalanced[0].subjects.map((s) => s.colorId);
  assert.equal(new Set(colors).size, 3);
  assert.equal(colors.includes('11'), false); // Exam crimson never used for subjects
  assert.notEqual(getGoogleColorHex('2'), getGoogleColorHex('10'));

  const same = formatSubjectDisplayLabel({
    code: 'SMART ENVIRONMENTS LECTURES',
    name: 'Smart Environments Lectures',
  });
  assert.equal(same.isSame, true);
  assert.equal(same.primary, 'Smart Environments Lectures');
  assert.equal(same.secondary, undefined);

  const distinct = formatSubjectDisplayLabel({
    code: 'CS 301',
    name: 'Algorithms',
  });
  assert.equal(distinct.isSame, false);
  assert.equal(distinct.primary, 'CS 301');
  assert.equal(distinct.secondary, 'Algorithms');
});

test('computeWeeklyProgress aggregates tasks, history, and assignments without double counting', async () => {
  const { computeWeeklyProgress } = await import('./schedule');
  const now = new Date('2026-12-22T12:00:00');
  const week = getWeekDates(now); // Sun Dec 20 – Sat Dec 26

  const tasks = [
    {
      id: 't-done',
      title: 'Finish reading',
      completed: true,
      completedAt: '2026-12-21T15:00:00',
      due: '2026-12-21T15:00:00',
      category: 'daily_life' as const,
      source: 'preview' as const,
      updatedAt: '2026-12-21T15:00:00',
    },
    {
      id: 't-open',
      title: 'Buy oats',
      completed: false,
      due: '2026-12-22T09:00:00',
      category: 'daily_life' as const,
      source: 'preview' as const,
      updatedAt: '2026-12-22T09:00:00',
    },
  ];

  const assignments = [
    {
      id: 'a-done',
      courseId: 'CS 301',
      courseCode: 'CS 301',
      courseName: 'Algorithms',
      title: 'Lab 4',
      dueAt: '2026-12-23T23:59:00',
      pointsPossible: 100,
      rawDescription: '',
      plainDescription: '',
      hasDescription: false,
      submitted: true,
      submittedAt: '2026-12-22T10:00:00',
      source: 'canvas' as const,
    },
    {
      id: 'a-open',
      courseId: 'MATH 240',
      courseCode: 'MATH 240',
      courseName: 'Linear Algebra',
      title: 'Quiz 8',
      dueAt: '2026-12-24T17:00:00',
      pointsPossible: 25,
      rawDescription: '',
      plainDescription: '',
      hasDescription: false,
      source: 'canvas' as const,
    },
  ];

  // Duplicate history entries for t-done and a-done plus one older archived task
  const history = [
    {
      id: 't-done',
      title: 'Finish reading',
      category: 'daily_life' as const,
      completedAt: '2026-12-21T15:00:00',
    },
    {
      id: 'assign-hist-a-done',
      title: 'Lab 4',
      category: 'study_uni' as const,
      workType: 'submission' as const,
      completedAt: '2026-12-22T10:00:00',
    },
    {
      id: 't-archived',
      title: 'Pay rent',
      category: 'daily_life' as const,
      completedAt: '2026-12-20T18:00:00',
    },
  ];

  const summary = computeWeeklyProgress(week, tasks, history, assignments, now);
  assert.equal(summary.days.length, 7);
  assert.equal(summary.totalCompleted, 3); // t-archived (Sun) + t-done (Mon) + a-done (Tue)
  assert.equal(summary.totalItems, 5); // + t-open (Tue) + a-open (Thu)
  assert.equal(summary.percentage, 60);

  // Sun Dec 20
  assert.equal(summary.days[0].completed, 1);
  // Mon Dec 21
  assert.equal(summary.days[1].completed, 1);
  // Tue Dec 22
  assert.equal(summary.days[2].completed, 1);
  assert.equal(summary.days[2].remaining, 1);
  // Thu Dec 24
  assert.equal(summary.days[4].remaining, 1);
});

test('computeWeeklyProgress excludes unscheduled tasks without a due date', async () => {
  const { computeWeeklyProgress, getWeekDates } = await import('./schedule');
  const now = new Date('2026-12-22T12:00:00');
  const week = getWeekDates(now);

  const tasks = [
    {
      id: 't-unscheduled-open',
      title: 'General task without date or time',
      completed: false,
      category: 'daily_life' as const,
      source: 'preview' as const,
      updatedAt: '2026-12-22T09:00:00',
    },
    {
      id: 't-unscheduled-done',
      title: 'General task completed without due date',
      completed: true,
      completedAt: '2026-12-22T11:00:00',
      category: 'daily_life' as const,
      source: 'preview' as const,
      updatedAt: '2026-12-22T09:00:00',
    },
    {
      id: 't-empty-due',
      title: 'Task with blank whitespace due',
      completed: false,
      due: '   ',
      category: 'daily_life' as const,
      source: 'preview' as const,
      updatedAt: '2026-12-22T09:00:00',
    },
    {
      id: 't-scheduled',
      title: 'Scheduled workout',
      completed: false,
      due: '2026-12-22T18:00:00',
      category: 'daily_life' as const,
      source: 'preview' as const,
      updatedAt: '2026-12-22T09:00:00',
    },
  ];

  const summary = computeWeeklyProgress(week, tasks, [], [], now);
  // Only the scheduled task should count towards the weekly progress bar
  assert.equal(summary.totalItems, 1);
  assert.equal(summary.totalCompleted, 0);
  assert.equal(summary.percentage, 0);
  assert.equal(summary.days[2].remaining, 1);
  assert.equal(summary.days[2].total, 1);

  // Every other day of the week must remain at 0 items
  for (let i = 0; i < 7; i++) {
    if (i !== 2) {
      assert.equal(summary.days[i].total, 0);
      assert.equal(summary.days[i].remaining, 0);
      assert.equal(summary.days[i].completed, 0);
    }
  }
});

test('deleting a completed task removes it from history and weekly progress, and unscheduled archived tasks stay excluded', async () => {
  const {
    computeWeeklyProgress,
    getWeekDates,
    removeTaskIdsFromHistory,
    syncCompletedTasksToHistory,
  } = await import('./schedule');
  const now = new Date('2026-12-22T12:00:00');
  const week = getWeekDates(now);

  const scheduledDone = {
    id: 't-sched-done',
    title: 'Submit reflection',
    completed: true,
    completedAt: '2026-12-22T10:00:00',
    due: '2026-12-22T23:59:00',
    category: 'study_uni' as const,
    source: 'preview' as const,
    updatedAt: '2026-12-22T10:00:00',
  };
  const unscheduledDone = {
    id: 't-unsched-done',
    title: 'Tidy desk',
    completed: true,
    completedAt: '2026-12-22T11:00:00',
    category: 'daily_life' as const,
    source: 'preview' as const,
    updatedAt: '2026-12-22T11:00:00',
  };

  const history = syncCompletedTasksToHistory([scheduledDone, unscheduledDone], []);
  assert.equal(history.find((h) => h.id === 't-sched-done')?.due, '2026-12-22T23:59:00');
  assert.equal(history.find((h) => h.id === 't-unsched-done')?.due, '');

  // Even when active tasks array is empty (e.g. archived/other device), unscheduled entry is excluded
  const archivedSummary = computeWeeklyProgress(week, [], history, [], now);
  assert.equal(archivedSummary.totalCompleted, 1);
  assert.equal(archivedSummary.totalItems, 1);

  // Deleting the completed scheduled task removes it from history and progress bar
  const afterDelete = removeTaskIdsFromHistory(history, ['t-sched-done']);
  assert.equal(afterDelete.some((h) => h.id === 't-sched-done'), false);

  const postDeleteSummary = computeWeeklyProgress(week, [], afterDelete, [], now);
  assert.equal(postDeleteSummary.totalCompleted, 0);
  assert.equal(postDeleteSummary.totalItems, 0);
  assert.equal(postDeleteSummary.percentage, 0);

  // Excluded IDs prevent re-adding a deleted task if a stale task list sync arrives
  const excluded = new Set(['t-sched-done']);
  const syncedWithExcluded = syncCompletedTasksToHistory([scheduledDone, unscheduledDone], afterDelete, excluded);
  assert.equal(syncedWithExcluded.some((h) => h.id === 't-sched-done'), false);
});

test('toLocalDateKey preserves UTC-midnight Google Tasks due dates so scheduled tasks link accurately to Progress', async () => {
  const { computeWeeklyProgress, getWeekDates, toLocalDateKey } = await import('./schedule');
  assert.equal(toLocalDateKey('2026-12-20T00:00:00.000Z'), '2026-12-20');
  assert.equal(toLocalDateKey('2026-12-29T00:00:00Z'), '2026-12-29');

  const now = new Date('2026-12-22T12:00:00');
  const week = getWeekDates(now); // Sun Dec 20 – Sat Dec 26

  const googleTasks = [
    {
      id: 'gt-sun',
      title: 'Sunday study block',
      due: '2026-12-20T00:00:00.000Z',
      completed: false,
      category: 'study_uni' as const,
      source: 'google' as const,
      updatedAt: '2026-12-20T09:00:00.000Z',
    },
    {
      id: 'gt-tue',
      title: 'Tuesday problem set',
      due: '2026-12-22T00:00:00.000Z',
      completed: false,
      category: 'study_uni' as const,
      source: 'google' as const,
      updatedAt: '2026-12-22T09:00:00.000Z',
    },
  ];

  const summary = computeWeeklyProgress(week, googleTasks, [], [], now);
  assert.equal(summary.totalItems, 2);
  assert.equal(summary.days[0].dateKey, '2026-12-20');
  assert.equal(summary.days[0].remaining, 1);
  assert.equal(summary.days[2].dateKey, '2026-12-22');
  assert.equal(summary.days[2].remaining, 1);
});

test('computeWeeklyProgress resetAt clears pre-reset completions while keeping active open tasks and post-reset completions', async () => {
  const { computeWeeklyProgress, getWeekDates } = await import('./schedule');
  const now = new Date('2026-12-22T12:00:00');
  const week = getWeekDates(now); // Sun Dec 20 – Sat Dec 26
  const resetAt = '2026-12-22T10:00:00.000Z';

  const tasks = [
    {
      id: 't-old-done',
      title: 'Old completed task',
      due: '2026-12-21T15:00:00.000Z',
      completed: true,
      completedAt: '2026-12-21T16:00:00.000Z',
      category: 'study_uni' as const,
      source: 'google' as const,
      updatedAt: '2026-12-21T16:00:00.000Z',
    },
    {
      id: 't-new-done',
      title: 'New completed task',
      due: '2026-12-22T12:00:00.000Z',
      completed: true,
      completedAt: '2026-12-22T11:00:00.000Z',
      category: 'daily_life' as const,
      source: 'google' as const,
      updatedAt: '2026-12-22T11:00:00.000Z',
    },
    {
      id: 't-open',
      title: 'Still open scheduled task',
      due: '2026-12-23T00:00:00.000Z',
      completed: false,
      category: 'study_uni' as const,
      source: 'google' as const,
      updatedAt: '2026-12-21T09:00:00.000Z',
    },
  ];

  const history = [
    {
      id: 'h-stale',
      title: 'Stale history item',
      category: 'study_uni' as const,
      completedAt: '2026-12-21T12:00:00.000Z',
    },
    {
      id: 'h-after-reset',
      title: 'Completed after reset',
      category: 'study_uni' as const,
      due: '2026-12-22T10:30:00.000Z',
      completedAt: '2026-12-22T10:45:00.000Z',
    },
  ];

  const assignments = [
    {
      id: 'a-old-sub',
      courseId: 'c1',
      courseName: 'Course',
      courseCode: 'CS1',
      title: 'Old submission',
      dueAt: '2026-12-21T20:00:00.000Z',
      pointsPossible: 10,
      htmlUrl: '',
      rawDescription: '',
      plainDescription: '',
      hasDescription: false,
      submitted: true,
      submittedAt: '2026-12-21T18:00:00.000Z',
      personalNote: '',
      source: 'canvas' as const,
    },
  ];

  const summary = computeWeeklyProgress(week, tasks, history, assignments, now, resetAt);
  assert.equal(summary.totalCompleted, 2);
  assert.equal(summary.totalItems, 3);
  assert.equal(summary.percentage, 67);
});

test('computeProgressHistoryStats tracks completion rate, missed counts, and miss averages excluding today/future and unscheduled items', async () => {
  const { computeProgressHistoryStats } = await import('./schedule');
  const now = new Date('2026-12-23T12:00:00'); // Wed Dec 23

  const tasks = [
    {
      id: 't-mon-done',
      title: 'Mon done',
      due: '2026-12-21T10:00:00.000Z',
      completed: true,
      completedAt: '2026-12-21T12:00:00.000Z',
      category: 'study_uni' as const,
      source: 'google' as const,
      updatedAt: '2026-12-21T12:00:00.000Z',
    },
    {
      id: 't-mon-miss',
      title: 'Mon missed',
      due: '2026-12-21T00:00:00.000Z',
      completed: false,
      category: 'daily_life' as const,
      source: 'google' as const,
      updatedAt: '2026-12-21T08:00:00.000Z',
    },
    {
      id: 't-today-open',
      title: 'Today open (not missed yet)',
      due: '2026-12-23T00:00:00.000Z',
      completed: false,
      category: 'study_uni' as const,
      source: 'google' as const,
      updatedAt: '2026-12-23T08:00:00.000Z',
    },
    {
      id: 't-unsched',
      title: 'Unscheduled open',
      completed: false,
      category: 'daily_life' as const,
      source: 'google' as const,
      updatedAt: '2026-12-20T08:00:00.000Z',
    },
  ];

  const history = [
    {
      id: 'h-prev-wk-done',
      title: 'Last week done',
      category: 'study_uni' as const,
      due: '2026-12-15T10:00:00.000Z',
      completedAt: '2026-12-15T11:00:00.000Z',
    },
  ];

  const stats = computeProgressHistoryStats(tasks, history, [], now);
  assert.equal(stats.totalCompleted, 2);
  assert.equal(stats.totalMissed, 1);
  assert.equal(stats.totalEvaluated, 3);
  assert.equal(stats.completionRate, 67);
  assert.equal(stats.avgMissedPerDay, 0.5);
  assert.equal(stats.avgMissedPerWeek, 0.5);
  assert.equal(stats.weekdays[1].completed, 1);
  assert.equal(stats.weekdays[1].missed, 1);
  assert.equal(stats.weekdays[1].completionRate, 50);
  assert.equal(stats.weekdays[2].completed, 1);
  assert.equal(stats.weekdays[2].completionRate, 100);
});

test('computeProgressHistoryStats resetAt clears pre-reset missed tasks and assignments', async () => {
  const { computeProgressHistoryStats } = await import('./schedule');
  const now = new Date('2026-12-29T12:00:00');
  const resetAt = '2026-12-29T10:00:00.000Z';

  const tasks = [
    {
      id: 't-mon-miss',
      title: 'Past missed Mon',
      due: '2026-12-21T00:00:00.000Z',
      completed: false,
      category: 'study_uni' as const,
      source: 'google' as const,
      updatedAt: '2026-12-21T08:00:00.000Z',
    },
    {
      id: 't-wed-miss',
      title: 'Past missed Wed',
      due: '2026-12-23T00:00:00.000Z',
      completed: false,
      category: 'daily_life' as const,
      source: 'google' as const,
      updatedAt: '2026-12-23T08:00:00.000Z',
    },
    {
      id: 't-fri-done-before',
      title: 'Done before reset',
      due: '2026-12-25T10:00:00.000Z',
      completed: true,
      completedAt: '2026-12-25T12:00:00.000Z',
      category: 'study_uni' as const,
      source: 'google' as const,
      updatedAt: '2026-12-25T12:00:00.000Z',
    },
  ];

  const assignments = [
    {
      id: 'a-past-miss',
      courseId: 'c1',
      courseName: 'Course',
      courseCode: 'CS1',
      title: 'Overdue pre-reset assignment',
      dueAt: '2026-12-26T20:00:00.000Z',
      pointsPossible: 10,
      htmlUrl: '',
      rawDescription: '',
      plainDescription: '',
      hasDescription: false,
      submitted: false,
      personalNote: '',
      source: 'canvas' as const,
    },
  ];

  const resetStats = computeProgressHistoryStats(tasks, [], assignments, now, resetAt);
  assert.equal(resetStats.totalCompleted, 0);
  assert.equal(resetStats.totalMissed, 0);
  assert.equal(resetStats.totalEvaluated, 0);
  assert.equal(resetStats.completionRate, null);
  assert.equal(resetStats.avgMissedPerDay, null);
  assert.equal(resetStats.avgMissedPerWeek, null);

  // On the following day, a task due on the reset date itself counts if missed
  const tomorrow = new Date('2026-12-30T12:00:00');
  const nextStats = computeProgressHistoryStats(
    [
      ...tasks,
      {
        id: 't-on-reset-day',
        title: 'Due on reset day',
        due: '2026-12-29T00:00:00.000Z',
        completed: false,
        category: 'study_uni' as const,
        source: 'google' as const,
        updatedAt: '2026-12-29T11:00:00.000Z',
      },
    ],
    [],
    assignments,
    tomorrow,
    resetAt
  );
  assert.equal(nextStats.totalMissed, 1);
  assert.equal(nextStats.totalEvaluated, 1);
  assert.equal(nextStats.completionRate, 0);
});

test('getHabitMonthWeeks, buildHabitWeekdayToggleUpdate, and copyHabitMonthPatternToNextMonth handle unequal Week 5 cleanly', async () => {
  const {
    getHabitMonthWeeks,
    buildHabitWeekdayToggleUpdate,
    copyHabitMonthPatternToNextMonth,
    isHabitScheduledOnDate,
  } = await import('./schedule');

  // Dec 2026 (31 days -> 5 weeks, Week 5 = 29, 30, 31)
  const dec = getHabitMonthWeeks(2026, 11);
  assert.equal(dec.length, 5);
  assert.deepEqual(dec[4].dates.map((d) => d.getDate()), [29, 30, 31]);

  // Feb 2027 (28 days -> 4 weeks, no Week 5)
  const feb27 = getHabitMonthWeeks(2027, 1);
  assert.equal(feb27.length, 4);

  // Feb 2028 (29 days -> 5 weeks, Week 5 = [29])
  const feb28 = getHabitMonthWeeks(2028, 1);
  assert.equal(feb28.length, 5);
  assert.deepEqual(feb28[4].dates.map((d) => d.getDate()), [29]);

  // Weekday toggle clears same-weekday overrides from the edited month onward, keeps past & other days
  const habit = { id: 'h-gym', name: 'Gym', days: [] };
  const initialOverrides = {
    'h-gym|2026-11-28': false, // past month Saturday (keep)
    'h-gym|2026-12-05': false, // current month Saturday (clear)
    'h-gym|2027-01-02': false, // future month Saturday (clear)
    'h-gym|2026-12-07': true,  // current month Monday (keep)
  };
  const updated = buildHabitWeekdayToggleUpdate(habit, 6, true, initialOverrides, 2026, 11);
  assert.deepEqual(updated.days, [6]);
  assert.equal(updated.overrides['h-gym|2026-11-28'], false);
  assert.equal(updated.overrides['h-gym|2026-12-05'], undefined);
  assert.equal(updated.overrides['h-gym|2027-01-02'], undefined);
  assert.equal(updated.overrides['h-gym|2026-12-07'], true);

  // Copy Feb 2027 (no Week 5) -> Mar 2027 (Week 5 = Mon 29, Tue 30, Wed 31):
  // habit-a scheduled Mon on 3 of 4 Feb weeks -> carries to Mar Mon 29!
  // habit-b scheduled Tue only in Week 2 -> does NOT carry to Mar Tue 30!
  const customHabits = [
    { id: 'h-a', name: 'Habit A', days: [] },
    { id: 'h-b', name: 'Habit B', days: [] },
  ];
  const febOverrides = {
    'h-a|2027-02-01': true, // W1 Mon
    'h-a|2027-02-08': true, // W2 Mon
    'h-a|2027-02-15': true, // W3 Mon
    'h-b|2027-02-09': true, // W2 Tue (one-off)
  };
  const copied = copyHabitMonthPatternToNextMonth(customHabits, febOverrides, 2027, 1);
  assert.equal(copied.targetYear, 2027);
  assert.equal(copied.targetMonthIndex, 2);
  // Mar 2027 W1 Mon = Mar 1 (checked), W2 Tue = Mar 9 (checked), W5 Mon = Mar 29 (checked), W5 Tue = Mar 30 (off)
  assert.equal(isHabitScheduledOnDate(customHabits[0], new Date(2027, 2, 1, 12), copied.overrides), true);
  assert.equal(isHabitScheduledOnDate(customHabits[0], new Date(2027, 2, 22, 12), copied.overrides), false);
  assert.equal(isHabitScheduledOnDate(customHabits[0], new Date(2027, 2, 29, 12), copied.overrides), true);
  assert.equal(isHabitScheduledOnDate(customHabits[1], new Date(2027, 2, 9, 12), copied.overrides), true);
  assert.equal(isHabitScheduledOnDate(customHabits[1], new Date(2027, 2, 30, 12), copied.overrides), false);
});

test('buildMonotoneCubicPath handles 0, 1, 2, and multi-point curves cleanly', async () => {
  const { buildMonotoneCubicPath } = await import('./schedule');
  assert.equal(buildMonotoneCubicPath([]), '');
  assert.equal(buildMonotoneCubicPath([{ x: 10, y: 20 }]), '');
  assert.equal(
    buildMonotoneCubicPath([
      { x: 0, y: 10 },
      { x: 50, y: 40 },
    ]),
    'M 0.00 10.00 L 50.00 40.00'
  );
  const cubic = buildMonotoneCubicPath([
    { x: 0, y: 100 },
    { x: 50, y: 40 },
    { x: 100, y: 80 },
    { x: 150, y: 20 },
  ]);
  assert.ok(cubic.startsWith('M 0.00 100.00 C '));
  assert.equal((cubic.match(/ C /g) ?? []).length, 3);
});

test('computeDailyHabitProgress calculates scheduled vs completed percentage per weekday', async () => {
  const { computeDailyHabitProgress } = await import('./schedule');
  const habits = [
    { id: 'h-daily', name: 'Routine', days: [0, 1, 2, 3, 4, 5, 6] },
    { id: 'h-tue-fri', name: 'Trash', days: [2, 5] },
    { id: 'h-sat', name: 'Gym', days: [6] },
  ];

  // Tuesday Dec 22, 2026 -> 2 scheduled (h-daily, h-tue-fri)
  const tue = new Date('2026-12-22T12:00:00');
  const wed = new Date('2026-12-23T12:00:00');
  const sat = new Date('2026-12-26T12:00:00');

  const logs = {
    '2026-12-22': ['h-daily'],
    '2026-12-23': ['h-daily', 'h-tue-fri'], // off-schedule item shouldn't inflate denominator
    '2026-12-26': ['h-daily', 'h-sat'],
  };

  assert.deepEqual(computeDailyHabitProgress(tue, habits, logs), {
    scheduled: 2,
    completed: 1,
    percentage: 50,
  });
  assert.deepEqual(computeDailyHabitProgress(wed, habits, logs), {
    scheduled: 1,
    completed: 1,
    percentage: 100,
  });
  assert.deepEqual(computeDailyHabitProgress(sat, habits, logs), {
    scheduled: 2,
    completed: 2,
    percentage: 100,
  });
});

test('computeDailyHabitProgress and computeWeeklyHabitProgress exclude paused days off', async () => {
  const { computeDailyHabitProgress, computeWeeklyHabitProgress } = await import('./schedule');
  const habits = [
    { id: 'h-daily', name: 'Routine', days: [0, 1, 2, 3, 4, 5, 6] },
    { id: 'h-tue', name: 'Trash', days: [2] },
  ];
  const mon = new Date('2026-12-21T12:00:00');
  const tue = new Date('2026-12-22T12:00:00');
  const wed = new Date('2026-12-23T12:00:00');
  const logs = {
    '2026-12-21': ['h-daily'],
  };
  const pausedDates = ['2026-12-22'];

  assert.deepEqual(computeDailyHabitProgress(tue, habits, logs, pausedDates), {
    scheduled: 0,
    completed: 0,
    percentage: 0,
    isPaused: true,
  });
  assert.deepEqual(computeWeeklyHabitProgress([mon, tue, wed], habits, logs, pausedDates), {
    scheduled: 2, // mon (1) + wed (1); tue (2) excluded
    completed: 1,
    percentage: 50,
    pausedDaysCount: 1,
  });

  // Open-ended pause starting Tuesday automatically excludes Tue & Wed while keeping Mon
  assert.deepEqual(computeWeeklyHabitProgress([mon, tue, wed], habits, logs, [], '2026-12-22'), {
    scheduled: 1,
    completed: 1,
    percentage: 100,
    pausedDaysCount: 2,
  });
});

test('computeMindsetWeekdayAverages computes per-weekday averages from all-time logs', async () => {
  const { computeMindsetWeekdayAverages } = await import('./schedule');
  const logs = [
    { date: '2026-12-14', energy: 8, focus: 6, motivation: 7 }, // Mon
    { date: '2026-12-21', energy: 6, focus: 8, motivation: 5 }, // Mon
    { date: '2026-12-22', energy: 9, focus: 9, motivation: 10 }, // Tue
  ];

  const avgs = computeMindsetWeekdayAverages(logs);
  assert.equal(avgs.length, 7);
  assert.deepEqual(avgs[0], {
    weekday: 0,
    label: 'Sun',
    count: 0,
    energy: null,
    focus: null,
    motivation: null,
  });
  assert.deepEqual(avgs[1], {
    weekday: 1,
    label: 'Mon',
    count: 2,
    energy: 7,
    focus: 7,
    motivation: 6,
  });
  assert.deepEqual(avgs[2], {
    weekday: 2,
    label: 'Tue',
    count: 1,
    energy: 9,
    focus: 9,
    motivation: 10,
  });
});

test('per-date habit schedule overrides adjust individual dates without altering default weekdays', async () => {
  const {
    computeDailyHabitProgress,
    getFourWeekDates,
    getHabitScheduleOverrideKey,
    isHabitScheduledOnDate,
  } = await import('./schedule');

  const habits = [
    { id: 'h-trash', name: 'Trash', days: [2, 5] }, // Default Tue/Fri
  ];
  const wed = new Date('2026-12-23T12:00:00');
  const fri = new Date('2026-12-25T12:00:00');
  const overrides = {
    [getHabitScheduleOverrideKey('h-trash', '2026-12-23')]: true,  // Add Wed this week only
    [getHabitScheduleOverrideKey('h-trash', '2026-12-25')]: false, // Skip Fri this week only
  };

  assert.equal(isHabitScheduledOnDate(habits[0], wed, overrides), true);
  assert.equal(isHabitScheduledOnDate(habits[0], fri, overrides), false);
  assert.deepEqual(
    computeDailyHabitProgress(wed, habits, { '2026-12-23': ['h-trash'] }, [], null, overrides),
    { scheduled: 1, completed: 1, percentage: 100 }
  );
  assert.deepEqual(
    computeDailyHabitProgress(fri, habits, {}, [], null, overrides),
    { scheduled: 0, completed: 0, percentage: 0 }
  );

  const weeks = getFourWeekDates(wed);
  assert.equal(weeks.length, 4);
  assert.equal(weeks.every((w) => w.length === 7), true);
});

test('computeMindsetWeekdayPercentages returns a simple percentage per day of week', async () => {
  const { computeMindsetWeekdayPercentages } = await import('./schedule');
  const logs = [
    { date: '2026-12-20', energy: 6, focus: 5, motivation: 5 }, // Sun -> 16/30 = 53.3% -> 53%
    { date: '2026-12-21', energy: 4, focus: 6, motivation: 7 }, // Mon -> 17/30 = 56.7% -> 57%
    { date: '2026-12-28', energy: 10, focus: 10, motivation: 10 }, // Mon -> 100%, avg Mon = 78%
  ];
  const rows = computeMindsetWeekdayPercentages(logs);
  assert.equal(rows.length, 7);
  assert.equal(rows[0].fullLabel, 'Sunday');
  assert.equal(rows[0].percentage, 53);
  assert.equal(rows[1].fullLabel, 'Monday');
  assert.equal(rows[1].percentage, 78);
  assert.equal(rows[2].percentage, null);
});

test('stripAcademicTitlePrefix and stripAutoModuleSummary keep assignment names first and remove EC clutter', async () => {
  const { stripAcademicTitlePrefix, stripAutoModuleSummary } = await import('./schedule');

  assert.equal(
    stripAcademicTitlePrefix(
      'Work · MATHEMATICS 2: czxc',
      { code: 'MATHEMATICS 2', name: 'Mathematics 2' },
      { stripSubject: true }
    ),
    'czxc'
  );
  assert.equal(
    stripAcademicTitlePrefix(
      'Work · INTERACTIVE VISUALISATION: ouo',
      null,
      { stripSubject: true }
    ),
    'ouo'
  );
  assert.equal(
    stripAcademicTitlePrefix(
      'Study · CS 301: Midterm Prep',
      { code: 'CS 301', name: 'Algorithms' },
      { stripSubject: true }
    ),
    'Midterm Prep'
  );
  assert.equal(
    stripAcademicTitlePrefix(
      'CS 301: Review Lecture 7 slides',
      { code: 'CS 301', name: 'Algorithms' },
      { stripSubject: true }
    ),
    'Review Lecture 7 slides'
  );
  assert.equal(
    stripAcademicTitlePrefix(
      'CS 301: Algorithms Lecture',
      { code: 'CS 301', name: 'Algorithms' },
      { stripSubject: false }
    ),
    'CS 301: Algorithms Lecture'
  );
  assert.equal(
    stripAcademicTitlePrefix('Prep: Final Exam', null, { stripSubject: true }),
    'Prep: Final Exam'
  );
  assert.equal(
    stripAcademicTitlePrefix('czxc', { code: 'MATHEMATICS 2' }, { stripSubject: true }),
    'czxc'
  );
  assert.equal(
    stripAcademicTitlePrefix('Work · ', null, { stripSubject: true }),
    'Work ·'
  );

  assert.equal(
    stripAutoModuleSummary('Module 2: Smart Environments (15 EC) · MATHEMATICS 2 (2.5 EC)'),
    undefined
  );
  assert.equal(
    stripAutoModuleSummary(
      'Module 2: Smart Environments (15 EC) · MATHEMATICS 2 (2.5 EC)\nFinish exercises 1-4'
    ),
    'Finish exercises 1-4'
  );
  assert.equal(stripAutoModuleSummary(undefined), undefined);
});

test('inferEventContext keeps fitness and hobby classes as General daily_life events', async () => {
  const { inferEventContext, GENERAL_EVENT_COLOR_ID } = await import('./schedule');
  for (const label of ['Yoga class', 'Spin class at gym', 'Cooking class', 'Dentist Visit']) {
    const ctx = inferEventContext(label, []);
    assert.equal(ctx.category, 'daily_life', `Expected ${label} to stay daily_life`);
    assert.equal(ctx.colorId, GENERAL_EVENT_COLOR_ID);
    assert.equal(ctx.workType, undefined);
  }
  const uniCtx = inferEventContext('Algorithms class review', []);
  assert.equal(uniCtx.category, 'study_uni');
});

test('resolveDraftClassification honors forced category, workType, and subject matching', async () => {
  const { resolveDraftClassification, GENERAL_EVENT_COLOR_ID } = await import('./schedule');
  const modules = [
    {
      id: 'mod-1',
      name: 'Module 1',
      targetEcs: 15,
      colorId: '9',
      subjects: [
        { id: 'sub-cs', code: 'CS 301', name: 'Algorithms', ecs: 5, colorId: '7' },
      ],
    },
  ];

  // Auto-detects study/assignment + subject color
  const autoWork = resolveDraftClassification('CS 301 Lab 4 assignment', modules);
  assert.equal(autoWork.category, 'study_uni');
  assert.equal(autoWork.isStudy, true);
  assert.equal(autoWork.workType, 'assignment');
  assert.equal(autoWork.subjectId, 'sub-cs');
  assert.equal(autoWork.colorId, '7');

  // Explicit Daily Uni Life override wins even with academic words
  const forcedDaily = resolveDraftClassification('Study group dinner', modules, {
    forcedCategory: 'daily_life',
  });
  assert.equal(forcedDaily.category, 'daily_life');
  assert.equal(forcedDaily.isStudy, false);
  assert.equal(forcedDaily.workType, undefined);
  assert.equal(forcedDaily.subjectId, undefined);
  assert.equal(forcedDaily.colorId, GENERAL_EVENT_COLOR_ID);

  // Explicit Study & Work override wins even for generic title + forced symbol
  const forcedStudy = resolveDraftClassification('Focus block', modules, {
    forcedCategory: 'study_uni',
    forcedWorkType: 'assignment',
  });
  assert.equal(forcedStudy.category, 'study_uni');
  assert.equal(forcedStudy.isStudy, true);
  assert.equal(forcedStudy.workType, 'assignment');

  // Exam/submission work types normalize cleanly to study/assignment
  const normalizedExam = resolveDraftClassification('CS 301 midterm exam prep', modules);
  assert.equal(normalizedExam.workType, 'study');
  assert.equal(normalizedExam.colorId, '7');
});

test('TimeEdit timetable events and recurring classes map accurately to legend symbols without false Exam/Work/Study tags', async () => {
  const {
    autoColorizeCalendarEvents,
    getCalendarEventSymbolKind,
    GENERAL_EVENT_COLOR_ID,
  } = await import('./schedule');

  const timeEditEvents = [
    {
      id: 'te-se-proj',
      title: 'Smart Environments Core. 202100240, SE Project',
      description: 'Prepare for final demo and run user test on prototype.',
      start: '2027-01-04T13:45:00',
      end: '2027-01-04T15:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'te-eng-1',
      title: 'Introduction to Engineering. 202000956, Lecture',
      start: '2027-01-04T08:45:00',
      end: '2027-01-04T10:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'te-eng-2',
      title: 'Introduction to Engineering. 202000956, Tutorial',
      start: '2027-01-05T08:45:00',
      end: '2027-01-05T10:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'te-iv',
      title: 'Interactive Visualisation. 202300041',
      start: '2027-01-05T13:45:00',
      end: '2027-01-05T17:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'te-pd-pres',
      title: 'Professional Development M2. Final Presentation',
      start: '2027-01-05T10:45:00',
      end: '2027-01-05T12:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'te-exam',
      title: 'Introduction to Engineering. 202000956',
      description: 'Activity: Written Exam\nRoom: Therm 1',
      start: '2027-01-08T08:45:00',
      end: '2027-01-08T10:15:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'te-selfstudy',
      title: 'Smart Environments Self-study',
      start: '2027-01-06T10:45:00',
      end: '2027-01-06T12:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'holiday',
      title: 'Epiphany',
      start: '2027-01-06',
      end: '2027-01-07',
      isAllDay: true,
      calendarName: 'Holidays in Poland',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'rec-class',
      title: 'Algorithms Seminar',
      start: '2027-01-06T14:00:00',
      end: '2027-01-06T15:30:00',
      isAllDay: false,
      isRecurringInstance: true,
      source: 'google' as const,
    },
    {
      id: 'personal-work',
      title: 'Work on Problem Set 6',
      start: '2027-01-06T18:00:00',
      end: '2027-01-06T19:30:00',
      isAllDay: false,
      linkedTaskId: 'task-123',
      workType: 'assignment' as const,
      source: 'google' as const,
    },
  ];

  const colorized = autoColorizeCalendarEvents(timeEditEvents, []);

  assert.equal(getCalendarEventSymbolKind(colorized[0]), 'tutorial');
  assert.equal(getCalendarEventSymbolKind(colorized[1]), 'lecture');
  assert.equal(getCalendarEventSymbolKind(colorized[2]), 'tutorial');
  // Same course keeps identical color across Lecture and Tutorial while symbols differentiate type
  assert.equal(colorized[1].colorId, colorized[2].colorId);
  assert.notEqual(colorized[0].colorId, GENERAL_EVENT_COLOR_ID);

  // No keyword in title on TimeEdit feed still maps to Class (not Study)
  assert.equal(getCalendarEventSymbolKind(colorized[3]), 'class');
  // "Final Presentation" is NOT a crimson Exam
  assert.equal(getCalendarEventSymbolKind(colorized[4]), 'lecture');
  assert.notEqual(colorized[4].colorId, '11');
  // Structured "Activity: Written Exam" IS detected as Exam
  assert.equal(getCalendarEventSymbolKind(colorized[5]), 'exam');
  assert.equal(colorized[5].colorId, '11');
  // Explicit self-study maps to Study
  assert.equal(getCalendarEventSymbolKind(colorized[6]), 'study');
  // All-day holiday stays neutral General
  assert.equal(colorized[7].colorId, GENERAL_EVENT_COLOR_ID);
  assert.equal(getCalendarEventSymbolKind(colorized[7]), 'general');
  // Recurring Google Calendar instance (without recurrenceRule) maps to Class
  assert.equal(getCalendarEventSymbolKind(colorized[8]), 'class');
  // Personal task-linked Work block stays Work
  assert.equal(getCalendarEventSymbolKind(colorized[9]), 'work');
});

test('stripTimetableCourseId removes numeric course IDs and TimeEdit exams parse into Normal vs Retakes without IDs', async () => {
  const { stripTimetableCourseId, extractExamsFromCalendarEvents } = await import('./schedule');

  assert.equal(
    stripTimetableCourseId('Smart Environments Core. 202100240, SE Project'),
    'Smart Environments Core, SE Project'
  );
  assert.equal(
    stripTimetableCourseId('Interactive Visualisation. 202300041'),
    'Interactive Visualisation'
  );
  assert.equal(
    stripTimetableCourseId('M2 Smart Environments. 202000960'),
    'M2 Smart Environments'
  );
  assert.equal(
    stripTimetableCourseId('Introduction to Engineering (202000956) - Resit Exam'),
    'Introduction to Engineering - Resit Exam'
  );
  // Short course numbers and 4-digit years remain untouched
  assert.equal(stripTimetableCourseId('CHEM 112: Exam 2026'), 'CHEM 112: Exam 2026');

  const events = [
    {
      id: 'te-normal',
      title: 'Introduction to Engineering. 202000956',
      description: 'Activity: Written Exam\nNote: retake is scheduled next quarter',
      start: '2027-01-08T08:45:00',
      end: '2027-01-08T10:15:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      location: 'Therm 1',
      source: 'google' as const,
    },
    {
      id: 'te-retake',
      title: 'Smart Environments Core. 202100240, Hertentamen',
      start: '2027-01-15T13:45:00',
      end: '2027-01-15T16:45:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      location: 'Sports Hall',
      source: 'google' as const,
    },
    {
      id: 'te-final-pres',
      title: 'Professional Development M2. 202000961, Final Presentation',
      start: '2027-01-05T10:45:00',
      end: '2027-01-05T12:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'te-test',
      title: 'Interactive Visualisation. 202300041, Test 1',
      start: '2027-01-12T09:00:00',
      end: '2027-01-12T10:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
  ];

  const extracted = extractExamsFromCalendarEvents(events, []);
  assert.equal(extracted.length, 3);

  const normalExam = extracted.find((e) => e.id === 'cal-exam-te-normal');
  assert.ok(normalExam);
  assert.equal(normalExam.isRetake, false); // Prose "retake" note must not flip Normal -> Retake
  assert.equal(normalExam.title, 'Introduction to Engineering');
  assert.equal(/\d{6,}/.test(normalExam.courseCode), false);
  assert.equal(/\d{6,}/.test(normalExam.courseName), false);

  const retakeExam = extracted.find((e) => e.id === 'cal-exam-te-retake');
  assert.ok(retakeExam);
  assert.equal(retakeExam.isRetake, true);
  assert.equal(retakeExam.title, 'Smart Environments Core, Hertentamen');
  assert.equal(/\d{6,}/.test(retakeExam.courseCode), false);

  const testExam = extracted.find((e) => e.id === 'cal-exam-te-test');
  assert.ok(testExam);
  assert.equal(testExam.isRetake, false);
  assert.equal(testExam.title, 'Interactive Visualisation, Test 1');
});

test('TimeEdit "Activity type:" detects Exam Chromebook and Exam Written while excluding Exam review', async () => {
  const {
    autoColorizeCalendarEvents,
    extractExamsFromCalendarEvents,
    getCalendarEventSymbolKind,
    extractStructuredCalendarActivity,
  } = await import('./schedule');

  assert.equal(
    extractStructuredCalendarActivity('Activity type: Exam Chromebook\nLocation: Therm'),
    'Exam Chromebook'
  );
  assert.equal(
    extractStructuredCalendarActivity('Activity type: Exam Written<br>Staff: Dr. Smith'),
    'Exam Written'
  );
  assert.equal(
    extractStructuredCalendarActivity('Course: 202100240; Activity type: Exam review; Room: NH'),
    'Exam review'
  );
  assert.equal(
    extractStructuredCalendarActivity('Course: 202100240, Activity type: Exam Chromebook, Room: Therm 1'),
    'Exam Chromebook'
  );
  assert.equal(
    extractStructuredCalendarActivity('Course: 202000956\\n**Activity type:** Exam Written\\nRoom: NH'),
    'Exam Written'
  );

  const feed = [
    {
      id: 'at-chrome',
      title: 'Smart Environments Core. 202100240',
      description: 'Activity type: Exam Chromebook\nRoom: Therm 1',
      start: '2027-01-06T08:45:00',
      end: '2027-01-06T10:45:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'at-written',
      title: 'Introduction to Engineering. 202000956',
      description: 'Activity type: Exam Written<br>Room: NH 209',
      start: '2027-01-08T08:45:00',
      end: '2027-01-08T10:15:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'at-review',
      title: 'Smart Environments Core. 202100240, Exam',
      description: 'Activity type: Exam review\nRoom: Ravelijn',
      start: '2027-01-11T10:45:00',
      end: '2027-01-11T12:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'at-resit',
      title: 'Professional Development M2. 202000961',
      description: 'Activity type: Exam Chromebook (Resit)\nRoom: Sports Hall',
      start: '2027-01-20T13:45:00',
      end: '2027-01-20T15:45:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'at-self',
      title: 'Interactive Visualisation. 202300041',
      description: 'Activity type: Self-study',
      start: '2027-01-05T13:45:00',
      end: '2027-01-05T17:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'at-lecture',
      title: 'Software Test Lecture. 202000999',
      description: 'Activity type: Lecture',
      start: '2027-01-07T08:45:00',
      end: '2027-01-07T10:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'at-session',
      title: 'M2 Smart Environments. 202000960',
      description: 'Activity type: Exam session',
      start: '2027-01-09T09:00:00',
      end: '2027-01-09T11:00:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
  ];

  const colorized = autoColorizeCalendarEvents(feed, []);
  assert.equal(getCalendarEventSymbolKind(colorized[0]), 'exam');
  assert.equal(colorized[0].colorId, '11');
  assert.equal(getCalendarEventSymbolKind(colorized[1]), 'exam');
  assert.equal(colorized[1].colorId, '11');
  assert.equal(getCalendarEventSymbolKind(colorized[2]), 'exam_review');
  assert.notEqual(colorized[2].colorId, '11');
  assert.equal(getCalendarEventSymbolKind(colorized[3]), 'exam');
  assert.equal(getCalendarEventSymbolKind(colorized[4]), 'study');
  assert.equal(getCalendarEventSymbolKind(colorized[5]), 'lecture');
  assert.notEqual(colorized[5].colorId, '11');
  assert.equal(getCalendarEventSymbolKind(colorized[6]), 'exam');

  const exams = extractExamsFromCalendarEvents(colorized, []);
  assert.deepEqual(
    exams.map((e) => ({ id: e.id, title: e.title, isRetake: e.isRetake })),
    [
      { id: 'cal-exam-at-chrome', title: 'Smart Environments Core', isRetake: false },
      { id: 'cal-exam-at-written', title: 'Introduction to Engineering', isRetake: false },
      { id: 'cal-exam-at-resit', title: 'Professional Development M2', isRetake: true },
      { id: 'cal-exam-at-session', title: 'M2 Smart Environments', isRetake: false },
    ]
  );
});

test('Real UT TimeEdit plain-line descriptions match exact module subject colors and prioritize distinct symbols', async () => {
  const {
    autoColorizeCalendarEvents,
    classifyTimetableActivity,
    extractExamsFromCalendarEvents,
    extractStructuredCalendarActivity,
    getCalendarEventSymbolKind,
    stripTimetableBookingIdLines,
  } = await import('./schedule');

  assert.equal(
    extractStructuredCalendarActivity('Zwaag\nExam Chromebook\nID 372009'),
    'Exam Chromebook'
  );
  assert.equal(
    extractStructuredCalendarActivity('Dr. Jansen\nQ&A, Other Non-Educational\nID 401222'),
    'Q&A, Other Non-Educational'
  );
  assert.equal(
    stripTimetableBookingIdLines('Zwaag\nExam Chromebook\nID 372009'),
    'Zwaag\nExam Chromebook'
  );

  const smartEnvModules = [
    {
      id: 'mod-2',
      name: 'Module 2: Smart Environments',
      targetEcs: 15,
      colorId: '1',
      subjects: [
        { id: 's-lec', code: 'Smart Environments Lectures', name: 'Smart Environments Lectures', ecs: 1.5, colorId: '1' },
        { id: 's-proj', code: 'Smart Environments Project', name: 'Smart Environments Project', ecs: 3, colorId: '6' },
        { id: 's-ppc', code: 'P&PC', name: 'Programming & Physical Computing', ecs: 2.5, colorId: '2' },
        { id: 's-sc', code: 'S&C', name: 'Sounds & Circuits', ecs: 1.5, colorId: '3' },
        { id: 's-math2', code: 'MATH2', name: 'Mathematics 2', ecs: 2.5, colorId: '5' },
        { id: 's-iv', code: 'IV', name: 'Interactive Visualisation', ecs: 3, colorId: '7' },
        { id: 's-prof', code: 'PROFDEV', name: 'Professional Development', ecs: 1, colorId: '4' },
      ],
    },
  ];

  const realFeed = [
    {
      id: 'ut-exam-chrome',
      title: 'Smart Environments Core. 202100240, Smart Environments Lectures',
      description: 'Zwaag\nExam Chromebook\nID 372009',
      location: 'Hall: NH 207, Hall: NH 209',
      start: '2027-01-06T08:45:00',
      end: '2027-01-06T10:45:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology MOD02 202000960 Smar...-20261201',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'ut-exam-written',
      title: 'Introduction to Engineering. 202000956, Maths 2',
      description: 'Bakker\nExam Written\nID 372010',
      start: '2027-01-08T08:45:00',
      end: '2027-01-08T10:15:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology MOD02 202000960 Smar...-20261201',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'ut-exam-resit',
      title: 'Introduction to Engineering. 202000956, Maths 2',
      description: 'Bakker\nExam Written (Resit)\nID 372011',
      start: '2027-01-22T08:45:00',
      end: '2027-01-22T10:15:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology MOD02 202000960 Smar...-20261201',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'ut-exam-review',
      title: 'Smart Environments Core. 202100240, Smart Environments Lectures',
      description: 'Zwaag\nExam Review\nID 372012',
      start: '2027-01-13T10:45:00',
      end: '2027-01-13T12:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology MOD02 202000960 Smar...-20261201',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'ut-tutorial-ppc',
      title: 'Smart Environments Core. 202100240, Programming',
      description: 'De Vries\nTutorial\nID 372013',
      start: '2027-01-04T13:45:00',
      end: '2027-01-04T15:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology MOD02 202000960 Smar...-20261201',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'ut-lectorial-iv',
      title: 'Interactive Visualisation. 202300041',
      description: 'Koster\nLectorial\nID 372014',
      start: '2027-01-05T13:45:00',
      end: '2027-01-05T15:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology MOD02 202000960 Smar...-20261201',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'ut-lecture-math2',
      title: 'Introduction to Engineering. 202000956, Maths 2',
      description: 'Bakker\nLecture\nID 372015',
      start: '2027-01-04T08:45:00',
      end: '2027-01-04T10:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology MOD02 202000960 Smar...-20261201',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'ut-qa-proj',
      title: 'Smart Environments Core. 202100240, SE Project',
      description: 'Zwaag\nQ&A, Other Non-Educational\nID 372016',
      start: '2027-01-08T13:45:00',
      end: '2027-01-08T15:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology MOD02 202000960 Smar...-20261201',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'ut-profdev-lec',
      title: 'Professional Development M2',
      description: 'Smit\nLecture\nID 372017',
      start: '2027-01-05T10:45:00',
      end: '2027-01-05T12:30:00',
      isAllDay: false,
      calendarName: 'TimeEdit-Creative Technology MOD02 202000960 Smar...-20261201',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
  ];

  const colorized = autoColorizeCalendarEvents(realFeed, smartEnvModules);

  // Exams stay Crimson ('11') regardless of subject color
  assert.equal(getCalendarEventSymbolKind(colorized[0]), 'exam');
  assert.equal(colorized[0].colorId, '11');
  assert.equal(classifyTimetableActivity(colorized[0]).label, 'Exam Chromebook');

  assert.equal(getCalendarEventSymbolKind(colorized[1]), 'exam');
  assert.equal(colorized[1].colorId, '11');

  assert.equal(getCalendarEventSymbolKind(colorized[2]), 'exam');
  assert.equal(colorized[2].colorId, '11');

  // Exam Review uses its Subject color ('1' Smart Environments Lectures) + exam_review Eye symbol
  assert.equal(getCalendarEventSymbolKind(colorized[3]), 'exam_review');
  assert.equal(colorized[3].colorId, '1');

  // Shared "Smart Environments Core" prefix must NOT mask P&PC ("Programming") -> green '2'
  assert.equal(getCalendarEventSymbolKind(colorized[4]), 'tutorial');
  assert.equal(colorized[4].colorId, '2');

  // IV Lectorial -> cyan '7'
  assert.equal(getCalendarEventSymbolKind(colorized[5]), 'lectorial');
  assert.equal(colorized[5].colorId, '7');

  // Maths 2 Lecture -> MATH2 gold '5'
  assert.equal(getCalendarEventSymbolKind(colorized[6]), 'lecture');
  assert.equal(colorized[6].colorId, '5');

  // SE Project Q&A -> Smart Environments Project orange '6'
  assert.equal(getCalendarEventSymbolKind(colorized[7]), 'qa_other');
  assert.equal(colorized[7].colorId, '6');

  // Professional Development Lecture -> PROFDEV rose '4'
  assert.equal(getCalendarEventSymbolKind(colorized[8]), 'lecture');
  assert.equal(colorized[8].colorId, '4');

  // Punctuated 2-char uppercase code (S&C) & shared M2 Smart Environments lectures
  const extraColorized = autoColorizeCalendarEvents(
    [
      {
        id: 'ut-sc-tut',
        title: 'Smart Environments Core. 202100240, S&C',
        description: 'Veld\nTutorial\nID 372018',
        start: '2027-01-07T08:45:00',
        end: '2027-01-07T12:30:00',
        isAllDay: false,
        calendarName: 'TimeEdit-Creative Technology MOD02 202000960 Smar...-20261201',
        isReadOnlyCalendar: true,
        source: 'google' as const,
      },
      {
        id: 'ut-m2-se',
        title: 'M2 Smart Environments',
        description: 'Zwaag\nLecture\nID 372019',
        start: '2027-01-08T13:45:00',
        end: '2027-01-08T17:30:00',
        isAllDay: false,
        calendarName: 'TimeEdit-Creative Technology MOD02 202000960 Smar...-20261201',
        isReadOnlyCalendar: true,
        source: 'google' as const,
      },
    ],
    smartEnvModules
  );
  assert.equal(getCalendarEventSymbolKind(extraColorized[0]), 'tutorial');
  assert.equal(extraColorized[0].colorId, '3');
  assert.equal(getCalendarEventSymbolKind(extraColorized[1]), 'lecture');
  assert.equal(extraColorized[1].colorId, '1');

  // Upcoming -> Exams gets Normal vs Retake cleanly with no course IDs and excludes Exam Review
  const exams = extractExamsFromCalendarEvents(colorized, smartEnvModules);
  assert.deepEqual(
    exams.map((e) => ({ id: e.id, title: e.title, isRetake: e.isRetake })),
    [
      {
        id: 'cal-exam-ut-exam-chrome',
        title: 'Smart Environments Core, Smart Environments Lectures',
        isRetake: false,
      },
      {
        id: 'cal-exam-ut-exam-written',
        title: 'Introduction to Engineering, Maths 2',
        isRetake: false,
      },
      {
        id: 'cal-exam-ut-exam-resit',
        title: 'Introduction to Engineering, Maths 2',
        isRetake: true,
      },
    ]
  );
});

test('isTodayInCalendarView and parseLocalDateKey detect when user navigates ahead or back', async () => {
  const { isTodayInCalendarView, parseLocalDateKey, toLocalDateKey } = await import('./schedule');

  const todayKey = '2026-12-27';
  const todayAnchor = parseLocalDateKey(todayKey);
  assert.equal(toLocalDateKey(todayAnchor), todayKey);

  // Same week (Dec 27 - Jan 2) -> week mode includes today; same day -> day mode includes today
  assert.equal(isTodayInCalendarView(todayAnchor, 'week', todayKey), true);
  assert.equal(isTodayInCalendarView(todayAnchor, 'day', todayKey), true);

  // Looking ahead 1 day (Dec 28 is still in Dec 27-Jan 2 week, but not Dec 27 in Day mode)
  const tomorrow = parseLocalDateKey('2026-12-28');
  assert.equal(isTodayInCalendarView(tomorrow, 'week', todayKey), true);
  assert.equal(isTodayInCalendarView(tomorrow, 'day', todayKey), false);

  // Looking ahead 1 week (Jan 3 - Jan 9) -> false in both Week and Day modes
  const nextWeek = parseLocalDateKey('2027-01-03');
  assert.equal(isTodayInCalendarView(nextWeek, 'week', todayKey), false);
  assert.equal(isTodayInCalendarView(nextWeek, 'day', todayKey), false);
});

test('getHabitMonthWeekNumber and getHabitWeekSegments align Weeks 1-5 to real calendar months and leap years', async () => {
  const { getHabitMonthWeekNumber, getHabitWeekSegments, getWeekDates, parseLocalDateKey } =
    await import('./schedule');

  // Dec 27, 2026 - Jan 2, 2027: Dec 27-28 (Week 4), Dec 29-31 (Week 5), Jan 1-2 (Week 1)
  const decBridge = getWeekDates(parseLocalDateKey('2026-12-27'));
  assert.deepEqual(
    getHabitWeekSegments(decBridge).map((s) => ({ week: s.weekNumber, span: s.colSpan })),
    [
      { week: 4, span: 2 },
      { week: 5, span: 3 },
      { week: 1, span: 2 },
    ]
  );

  // Non-leap Feb 2027 (28 days): no Week 5 — Feb 28 (Week 4) goes straight to Mar 1 (Week 1)
  const nonLeapFebBridge = getWeekDates(parseLocalDateKey('2027-02-28'));
  assert.deepEqual(
    getHabitWeekSegments(nonLeapFebBridge).map((s) => ({ week: s.weekNumber, span: s.colSpan })),
    [
      { week: 4, span: 1 },
      { week: 1, span: 6 },
    ]
  );

  // Leap Feb 2028 (29 days): Feb 27-28 (Week 4), Feb 29 (Week 5), Mar 1-4 (Week 1)
  const leapFebBridge = getWeekDates(parseLocalDateKey('2028-02-27'));
  assert.equal(getHabitMonthWeekNumber(parseLocalDateKey('2028-02-29')), 5);
  assert.deepEqual(
    getHabitWeekSegments(leapFebBridge).map((s) => ({ week: s.weekNumber, span: s.colSpan })),
    [
      { week: 4, span: 2 },
      { week: 5, span: 1 },
      { week: 1, span: 4 },
    ]
  );
});

test('getHabitMonthWeekWindow stretches Weeks 1-4 to 7 days and sizes Week 5 (29-31) cleanly across months and leap years', async () => {
  const { getHabitMonthWeekWindow } = await import('./schedule');

  // Dec 27, 2026: Week 4 spans Dec 22-28 (7 days)
  const decW4 = getHabitMonthWeekWindow('2026-12-27', 0);
  assert.equal(decW4.year, 2026);
  assert.equal(decW4.monthIndex, 11);
  assert.equal(decW4.weekNumber, 4);
  assert.deepEqual(
    decW4.dates.map((d) => toLocalDateKey(d)),
    [
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
    ]
  );

  // +1 -> Dec Week 5: Dec 29-31 (3 days)
  const decW5 = getHabitMonthWeekWindow('2026-12-27', 1);
  assert.equal(decW5.weekNumber, 5);
  assert.deepEqual(
    decW5.dates.map((d) => toLocalDateKey(d)),
    ['2026-12-29', '2026-12-30', '2026-12-31']
  );

  // +2 -> Jan 2027 Week 1: Jan 1-7 (7 days)
  const janW1 = getHabitMonthWeekWindow('2026-12-27', 2);
  assert.equal(janW1.year, 2027);
  assert.equal(janW1.monthIndex, 0);
  assert.equal(janW1.weekNumber, 1);
  assert.deepEqual(
    janW1.dates.map((d) => toLocalDateKey(d)),
    [
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
      '2027-01-04',
      '2027-01-05',
      '2027-01-06',
      '2027-01-07',
    ]
  );

  // Non-leap Feb 2027 (28 days): Week 4 (Feb 22-28) jumps directly to Mar Week 1 (no Week 5)
  const nonLeapFebW4 = getHabitMonthWeekWindow('2027-02-25', 0);
  assert.equal(nonLeapFebW4.weekNumber, 4);
  assert.equal(nonLeapFebW4.dates.length, 7);
  const marW1FromFeb = getHabitMonthWeekWindow('2027-02-25', 1);
  assert.equal(marW1FromFeb.monthIndex, 2);
  assert.equal(marW1FromFeb.weekNumber, 1);
  assert.equal(toLocalDateKey(marW1FromFeb.dates[0]), '2027-03-01');
  assert.equal(toLocalDateKey(marW1FromFeb.dates[6]), '2027-03-07');
  // Stepping backward from Mar 1-7 returns directly to non-leap Feb Week 4
  const backToFebW4 = getHabitMonthWeekWindow('2027-03-03', -1);
  assert.equal(backToFebW4.monthIndex, 1);
  assert.equal(backToFebW4.weekNumber, 4);
  assert.equal(toLocalDateKey(backToFebW4.dates[6]), '2027-02-28');

  // Leap Feb 2028 (29 days): includes 1-day Week 5 on Feb 29
  const leapFebW5 = getHabitMonthWeekWindow('2028-02-25', 1);
  assert.equal(leapFebW5.year, 2028);
  assert.equal(leapFebW5.monthIndex, 1);
  assert.equal(leapFebW5.weekNumber, 5);
  assert.deepEqual(
    leapFebW5.dates.map((d) => toLocalDateKey(d)),
    ['2028-02-29']
  );
  const leapMarW1 = getHabitMonthWeekWindow('2028-02-25', 2);
  assert.equal(leapMarW1.monthIndex, 2);
  assert.equal(leapMarW1.weekNumber, 1);

  // Backward across Nov 2026 (30 days): Dec Week 1 -> Nov Week 5 (Nov 29-30) -> Nov Week 4 (Nov 22-28)
  const novW5 = getHabitMonthWeekWindow('2026-12-03', -1);
  assert.equal(novW5.monthIndex, 10);
  assert.equal(novW5.weekNumber, 5);
  assert.deepEqual(
    novW5.dates.map((d) => toLocalDateKey(d)),
    ['2026-11-29', '2026-11-30']
  );
  const novW4 = getHabitMonthWeekWindow('2026-12-03', -2);
  assert.equal(novW4.monthIndex, 10);
  assert.equal(novW4.weekNumber, 4);
  assert.equal(novW4.dates.length, 7);
});

test('findPairedTasksForCalendarEvent and findPairedEventsForTask cascade study blocks accurately without touching timetable classes', async () => {
  const { findPairedEventsForTask, findPairedTasksForCalendarEvent } = await import('./schedule');

  const tasks = [
    {
      id: 't-linked',
      title: 'Prep: Algorithms Midterm',
      completed: false,
      category: 'study_uni' as const,
      workType: 'study' as const,
      calendarEventId: 'ev-linked',
      source: 'preview' as const,
      updatedAt: '2026-12-10T09:00:00',
    },
    {
      id: 't-title',
      title: 'Lab 4 Benchmarks',
      completed: false,
      category: 'study_uni' as const,
      workType: 'assignment' as const,
      source: 'preview' as const,
      updatedAt: '2026-12-10T09:00:00',
    },
    {
      id: 't-daily',
      title: 'Lab 4 Benchmarks',
      completed: false,
      category: 'daily_life' as const,
      source: 'preview' as const,
      updatedAt: '2026-12-10T09:00:00',
    },
  ];

  const events = [
    {
      id: 'ev-linked',
      title: 'Study · Prep: Algorithms Midterm',
      start: '2026-12-10T10:00:00',
      end: '2026-12-10T11:30:00',
      isAllDay: false,
      workType: 'study' as const,
      linkedTaskId: 't-linked',
      source: 'preview' as const,
    },
    {
      id: 'ev-title',
      title: 'Work: Lab 4 Benchmarks',
      start: '2026-12-11T14:00:00',
      end: '2026-12-11T15:30:00',
      isAllDay: false,
      workType: 'assignment' as const,
      source: 'preview' as const,
    },
    {
      id: 'ev-timetable',
      title: 'Prep: Algorithms Midterm',
      start: '2026-12-12T09:00:00',
      end: '2026-12-12T10:30:00',
      isAllDay: false,
      calendarName: 'MyTimetable',
      isReadOnlyCalendar: true,
      source: 'google' as const,
    },
    {
      id: 'submission-ev-1',
      title: 'Lab 4 Benchmarks',
      start: '2026-12-12T23:59:00',
      end: '2026-12-12T23:59:00',
      isAllDay: false,
      workType: 'submission' as const,
      source: 'preview' as const,
    },
  ];

  assert.deepEqual(
    findPairedTasksForCalendarEvent(events[0], tasks).map((t) => t.id),
    ['t-linked']
  );
  // Title fallback pairs editable Work event with Study & Work task, ignoring daily_life task
  assert.deepEqual(
    findPairedTasksForCalendarEvent(events[1], tasks).map((t) => t.id),
    ['t-title']
  );
  // Timetable / read-only calendar events never cascade-delete To-Do tasks
  assert.deepEqual(findPairedTasksForCalendarEvent(events[2], tasks), []);

  assert.deepEqual(
    findPairedEventsForTask(tasks[0], events).map((ev) => ev.id),
    ['ev-linked']
  );
  assert.deepEqual(
    findPairedEventsForTask(tasks[1], events).map((ev) => ev.id),
    ['ev-title']
  );
  assert.deepEqual(findPairedEventsForTask(tasks[2], events), []);

  // Explicitly linked Daily Uni Life task + reminder event pair symmetrically
  const dailyTask = {
    id: 't-daily-linked',
    title: 'Dentist appointment',
    completed: false,
    category: 'daily_life' as const,
    calendarEventId: 'ev-daily-linked',
    source: 'preview' as const,
    updatedAt: '2026-12-10T09:00:00',
  };
  const dailyReminder = {
    id: 'ev-daily-linked',
    title: 'Dentist appointment',
    start: '2026-12-13T09:00:00',
    end: '2026-12-13T09:00:00',
    isAllDay: false,
    isReminder: true,
    linkedTaskId: 't-daily-linked',
    source: 'preview' as const,
  };
  const dailyTimetable = {
    id: 'ev-daily-timetable',
    title: 'Dentist appointment',
    start: '2026-12-13T09:00:00',
    end: '2026-12-13T10:00:00',
    isAllDay: false,
    calendarName: 'MyTimetable',
    isReadOnlyCalendar: true,
    linkedTaskId: 't-daily-linked',
    source: 'google' as const,
  };
  assert.deepEqual(
    findPairedTasksForCalendarEvent(dailyReminder, [dailyTask, ...tasks]).map(
      (t) => t.id
    ),
    ['t-daily-linked']
  );
  assert.deepEqual(
    findPairedEventsForTask(dailyTask, [dailyReminder, dailyTimetable, ...events]).map(
      (ev) => ev.id
    ),
    ['ev-daily-linked']
  );
  assert.deepEqual(
    findPairedTasksForCalendarEvent(dailyTimetable, [dailyTask]),
    []
  );
});

test('Upcoming placement drafts classify Assignments as work, Exams as study, and strip exam room locations', async () => {
  const {
    buildUpcomingAssignmentScheduleDraft,
    buildUpcomingExamScheduleDraft,
  } = await import('./schedule');

  const modules = [
    {
      id: 'mod-2',
      name: 'Module 2: Smart Environments',
      targetEcs: 15,
      colorId: '9',
      subjects: [
        { id: 'sub-se', code: 'SE', name: 'Smart Environments', ecs: 5, colorId: '9' },
        { id: 'sub-math', code: 'MATH2', name: 'Mathematics 2', ecs: 5, colorId: '5' },
      ],
    },
  ];

  const assignDraft = buildUpcomingAssignmentScheduleDraft(
    {
      id: 'a-se',
      courseId: 'SE',
      courseCode: 'SE',
      courseName: 'Smart Environments',
      title: 'Sensor Pipeline Prototype',
      dueAt: '2027-01-12T23:59:00',
      pointsPossible: 100,
      rawDescription: '<p>Build serial parser</p>',
      plainDescription: 'Build serial parser',
      hasDescription: true,
      source: 'canvas',
    },
    modules
  );
  assert.equal(assignDraft.workType, 'assignment');
  assert.equal(assignDraft.category, 'study_uni');
  assert.equal(assignDraft.lockedContext, 'assignment');
  assert.equal(assignDraft.location, '');
  assert.equal(assignDraft.title, 'Work on Sensor Pipeline Prototype');
  assert.equal(assignDraft.subjectId, 'sub-se');

  const examDraft = buildUpcomingExamScheduleDraft(
    {
      id: 'ex-math',
      subjectId: 'sub-math',
      courseCode: 'MATH2',
      courseName: 'Mathematics 2',
      title: 'Linear Algebra Final',
      dateTime: '2027-01-15T08:45:00',
      location: 'Hall: NH 207, Hall: NH 209',
      isRetake: false,
      source: 'calendar',
    },
    modules
  );
  assert.equal(examDraft.workType, 'study');
  assert.equal(examDraft.category, 'study_uni');
  assert.equal(examDraft.lockedContext, 'exam_prep');
  assert.equal(examDraft.location, '');
  assert.equal(examDraft.notes, '');
  assert.equal(examDraft.description, 'Exam study session');
  assert.equal(examDraft.title, 'Study for Linear Algebra Final');
  assert.equal(examDraft.subjectId, 'sub-math');
});

test('computeDayEventLayout preserves exact grid proportions down to 15 minutes and aligns 8:45-10:30 blocks', () => {
  const layout = computeDayEventLayout(
    [
      {
        id: 'ev-15m',
        title: 'Quick Sync',
        start: new Date(2027, 0, 4, 9, 0).toISOString(),
        end: new Date(2027, 0, 4, 9, 15).toISOString(),
        isAllDay: false,
        source: 'preview',
      },
      {
        id: 'ev-lecture',
        title: 'Introduction to Engineering, Maths 2',
        start: new Date(2027, 0, 4, 8, 45).toISOString(),
        end: new Date(2027, 0, 4, 10, 30).toISOString(),
        isAllDay: false,
        source: 'google',
      },
    ],
    6,
    24
  );

  const quickSync = layout.find((l) => l.event.id === 'ev-15m')!;
  const lecture = layout.find((l) => l.event.id === 'ev-lecture')!;

  // Total grid height = 18h = 1080 min
  // 09:00-09:15 (offset = 180 min -> 16.6667%, duration = 15 min -> 1.3889%)
  assert.ok(Math.abs(quickSync.topPct - (180 / 1080) * 100) < 0.001);
  assert.ok(Math.abs(quickSync.heightPct - (15 / 1080) * 100) < 0.001);

  // 08:45-10:30 (offset = 165 min -> 15.2778%, duration = 105 min -> 9.7222%)
  assert.ok(Math.abs(lecture.topPct - (165 / 1080) * 100) < 0.001);
  assert.ok(Math.abs(lecture.heightPct - (105 / 1080) * 100) < 0.001);
});

test('Study for / Work on prefixes classify correctly, avoid Exam false positives, and pair for cascade delete', async () => {
  const {
    buildUpcomingAssignmentScheduleDraft,
    buildUpcomingExamScheduleDraft,
    classifyCalendarEventExam,
    findPairedEventsForTask,
    findPairedTasksForCalendarEvent,
    isStudyBlockEvent,
  } = await import('./schedule');

  assert.equal(inferWorkTypeFromText('Study for Linear Algebra Written Exam'), 'study');
  assert.equal(inferWorkTypeFromText('Work on Sensor Calibration Report'), 'assignment');

  const studyEvent = {
    id: 'ev-study-for',
    title: 'Study for Linear Algebra Written Exam',
    start: '2027-01-10T10:00:00',
    end: '2027-01-10T11:30:00',
    isAllDay: false,
    workType: 'study' as const,
    source: 'preview' as const,
  };
  const workEvent = {
    id: 'ev-work-on',
    title: 'Work on Sensor Calibration Report',
    start: '2027-01-11T14:00:00',
    end: '2027-01-11T15:30:00',
    isAllDay: false,
    workType: 'assignment' as const,
    source: 'preview' as const,
  };

  assert.equal(classifyCalendarEventExam(studyEvent).isExam, false);
  assert.equal(classifyCalendarEventExam(workEvent).isExam, false);
  assert.equal(isStudyBlockEvent(studyEvent), true);
  assert.equal(isStudyBlockEvent(workEvent), true);

  const tasks = [
    {
      id: 't-study-for',
      title: 'Study for Linear Algebra Written Exam',
      category: 'study_uni' as const,
      completed: false,
      updatedAt: '2027-01-10T10:00:00Z',
      source: 'preview' as const,
    },
    {
      id: 't-base-title',
      title: 'Sensor Calibration Report',
      category: 'study_uni' as const,
      completed: false,
      updatedAt: '2027-01-11T14:00:00Z',
      source: 'preview' as const,
    },
  ];
  assert.deepEqual(
    findPairedTasksForCalendarEvent(studyEvent, tasks).map((t) => t.id),
    ['t-study-for']
  );
  assert.deepEqual(
    findPairedTasksForCalendarEvent(workEvent, tasks).map((t) => t.id),
    ['t-base-title']
  );
  assert.deepEqual(
    findPairedEventsForTask(tasks[0], [studyEvent, workEvent]).map((e) => e.id),
    ['ev-study-for']
  );
  assert.deepEqual(
    findPairedEventsForTask(tasks[1], [studyEvent, workEvent]).map((e) => e.id),
    ['ev-work-on']
  );

  // Prefixing is idempotent when title already starts with "Work on" or "Study for"
  const alreadyWork = buildUpcomingAssignmentScheduleDraft(
    {
      id: 'a-dup',
      courseId: 'SE',
      courseCode: 'SE',
      courseName: 'Smart Environments',
      title: 'Work on Lab 3',
      dueAt: '2027-01-12T23:59:00',
      pointsPossible: null,
      rawDescription: '',
      plainDescription: '',
      hasDescription: false,
      source: 'canvas',
    },
    []
  );
  const alreadyStudy = buildUpcomingExamScheduleDraft(
    {
      id: 'e-dup',
      courseCode: 'MATH2',
      courseName: 'Mathematics 2',
      title: 'Study for Linear Algebra Final',
      dateTime: '2027-01-15T08:45:00',
      isRetake: false,
      source: 'manual',
    },
    []
  );
  assert.equal(alreadyWork.title, 'Work on Lab 3');
  assert.equal(alreadyStudy.title, 'Study for Linear Algebra Final');
});

test('Retake detection recognizes compound, multi-line, Dutch, and labeled TimeEdit/Canvas formats without prose false positives', async () => {
  const { classifyTimetableActivity } = await import('./schedule');

  const modules = [
    {
      id: 'mod-2',
      name: 'Module 2: Smart Environments',
      targetEcs: 15,
      colorId: '9',
      subjects: [
        { id: 'sub-math', code: 'MATH2', name: 'Mathematics 2', ecs: 2.5, colorId: '5' },
        { id: 'sub-se', code: 'SE', name: 'Smart Environments', ecs: 5, colorId: '9' },
      ],
    },
  ];

  const retakeEvents = [
    {
      id: 'ev-r1',
      title: 'Mathematics 2',
      description: 'Teacher\nExam Written Resit\nID 101',
      start: '2027-02-01T08:45:00',
      end: '2027-02-01T10:45:00',
      isAllDay: false,
      source: 'google' as const,
    },
    {
      id: 'ev-r2',
      title: 'Smart Environments',
      description: 'Teacher\nExam Chromebook Retake\nID 102',
      start: '2027-02-02T08:45:00',
      end: '2027-02-02T10:45:00',
      isAllDay: false,
      source: 'google' as const,
    },
    {
      id: 'ev-r3',
      title: 'Mathematics 2',
      description: 'Teacher\nResit\nExam Written\nID 103',
      start: '2027-02-03T08:45:00',
      end: '2027-02-03T10:45:00',
      isAllDay: false,
      source: 'google' as const,
    },
    {
      id: 'ev-r4',
      title: 'Mathematics 2',
      description: 'Exam Written\nExam type: Retake',
      start: '2027-02-04T08:45:00',
      end: '2027-02-04T10:45:00',
      isAllDay: false,
      source: 'google' as const,
    },
    {
      id: 'ev-r5',
      title: 'Mathematics 2',
      description: 'Exam Written\nOccasion: 2nd opportunity',
      start: '2027-02-05T08:45:00',
      end: '2027-02-05T10:45:00',
      isAllDay: false,
      source: 'google' as const,
    },
    {
      id: 'ev-r6',
      title: 'Mathematics 2 - 2nd chance',
      description: 'Exam Written',
      start: '2027-02-06T08:45:00',
      end: '2027-02-06T10:45:00',
      isAllDay: false,
      source: 'google' as const,
    },
    {
      id: 'ev-r7',
      title: 'Mathematics 2 Re-take',
      description: 'Exam Written',
      start: '2027-02-07T08:45:00',
      end: '2027-02-07T10:45:00',
      isAllDay: false,
      source: 'google' as const,
    },
    {
      id: 'ev-r8',
      title: 'Herexamen Mathematics 2',
      description: 'Exam Written',
      start: '2027-02-08T08:45:00',
      end: '2027-02-08T10:45:00',
      isAllDay: false,
      source: 'google' as const,
    },
    {
      id: 'ev-r9',
      title: 'Mathematics 2 Exam (R)',
      description: 'Exam Written',
      start: '2027-02-09T08:45:00',
      end: '2027-02-09T10:45:00',
      isAllDay: false,
      source: 'google' as const,
    },
    {
      id: 'ev-r10',
      title: 'Mathematics 2 Exam (her)',
      description: 'Exam Written',
      start: '2027-02-10T08:45:00',
      end: '2027-02-10T10:45:00',
      isAllDay: false,
      source: 'google' as const,
    },
  ];

  const extractedRetakes = extractExamsFromCalendarEvents(retakeEvents, modules);
  assert.equal(extractedRetakes.length, retakeEvents.length);
  for (const ex of extractedRetakes) {
    assert.equal(ex.isRetake, true, `Expected ${ex.title} (${ex.id}) to be detected as retake`);
  }

  // Prose mentioning retake should NOT turn a normal exam into a retake
  const normalWithNote = extractExamsFromCalendarEvents(
    [
      {
        id: 'ev-normal-note',
        title: 'Mathematics 2',
        description: 'Exam Written\nNote: retake is scheduled next quarter',
        start: '2027-01-12T08:45:00',
        end: '2027-01-12T10:45:00',
        isAllDay: false,
        source: 'google' as const,
      },
    ],
    modules
  );
  assert.equal(normalWithNote.length, 1);
  assert.equal(normalWithNote[0].isRetake, false);

  // Exam review (resit) must remain exam_review, NOT an exam
  const reviewEvent = {
    id: 'ev-review-resit',
    title: 'Mathematics 2',
    description: 'Exam review (resit)',
    start: '2027-02-12T10:45:00',
    end: '2027-02-12T12:00:00',
    isAllDay: false,
    source: 'google' as const,
  };
  assert.equal(classifyTimetableActivity(reviewEvent).kind, 'exam_review');
  assert.equal(extractExamsFromCalendarEvents([reviewEvent], modules).length, 0);

  // Canvas JSON exam normalization recognizes 2nd chance / Herexamen / (R)
  const parsedCanvasRetake = normalizeParsedCanvasExam(
    {
      courseCode: 'MATH2',
      title: 'Calculus Exam (her)',
      dateTime: '2027-02-15T09:00:00',
    },
    0
  );
  assert.equal(parsedCanvasRetake.isRetake, true);
});

test('mergeCalendarAndStoredExams and buildAutonomousPlan keep Normal and Retake exams with identical course/title separate', () => {
  const modules = [
    {
      id: 'mod-2',
      name: 'Module 2: Smart Environments',
      targetEcs: 15,
      colorId: '9',
      subjects: [
        { id: 'sub-math', code: 'MATH2', name: 'Mathematics 2', ecs: 2.5, colorId: '5' },
      ],
    },
  ];

  const storedNormal = {
    id: 'exam-math-normal',
    subjectId: 'sub-math',
    courseCode: 'MATH2',
    courseName: 'Mathematics 2',
    title: 'Mathematics 2',
    dateTime: '2027-01-12T08:45:00',
    location: 'NH 207',
    isRetake: false,
    source: 'manual' as const,
  };

  const calRetakeEvent = {
    id: 'ev-math-retake',
    title: 'Mathematics 2',
    description: 'Exam Written Resit',
    location: 'NH 209',
    start: '2027-02-09T08:45:00',
    end: '2027-02-09T10:45:00',
    isAllDay: false,
    source: 'google' as const,
  };

  const merged = mergeCalendarAndStoredExams([storedNormal], [calRetakeEvent], modules);
  assert.equal(merged.length, 2);
  assert.equal(merged.filter((e) => !e.isRetake).length, 1);
  assert.equal(merged.filter((e) => e.isRetake).length, 1);

  const plan = buildAutonomousPlan({
    incomingModules: [],
    incomingAssignments: [],
    incomingExams: [
      {
        ...storedNormal,
        id: 'incoming-retake',
        dateTime: '2027-02-09T08:45:00',
        isRetake: true,
        source: 'canvas',
      },
    ],
    existingModules: modules,
    existingAssignments: [],
    existingExams: [storedNormal],
    hadCustomImport: true,
  });
  assert.equal(plan.exams.length, 2);
  assert.equal(plan.exams.filter((e) => !e.isRetake).length, 1);
  assert.equal(plan.exams.filter((e) => e.isRetake).length, 1);
});

test('buildQuickBarSubjectPlacementDraft classifies study/work subjects and honors explicit overrides', () => {
  const modules = [
    {
      id: 'mod-2',
      name: 'Module 2: Smart Environments',
      targetEcs: 15,
      colorId: '9',
      subjects: [
        { id: 'sub-math2', code: 'MATH2', name: 'Mathematics 2', ecs: 2.5, colorId: '5' },
        { id: 'sub-se', code: 'SE', name: 'Smart Environments', ecs: 3, colorId: '6' },
      ],
    },
  ];

  const studyDraft = buildQuickBarSubjectPlacementDraft('MATH2 practice integrals', modules);
  assert.equal(studyDraft.title, 'MATH2 practice integrals');
  assert.equal(studyDraft.category, 'study_uni');
  assert.equal(studyDraft.workType, 'study');
  assert.equal(studyDraft.subjectId, 'sub-math2');
  assert.equal(studyDraft.colorId, resolveStudyBlockColorId('study', modules[0].subjects[0], modules[0]));
  assert.equal(studyDraft.lockedContext, 'general');

  const workDraft = buildQuickBarSubjectPlacementDraft('Work on SE report', modules);
  assert.equal(workDraft.title, 'Work on SE report');
  assert.equal(workDraft.category, 'study_uni');
  assert.equal(workDraft.workType, 'assignment');
  assert.equal(workDraft.subjectId, 'sub-se');
  assert.equal(workDraft.colorId, resolveStudyBlockColorId('assignment', modules[0].subjects[1], modules[0]));
  assert.equal(workDraft.lockedContext, 'general');

  // Explicit override preserves selected subject & workType even when title omits course code
  const overrideDraft = buildQuickBarSubjectPlacementDraft('Group meeting', modules, {
    subjectId: 'sub-math2',
    workType: 'study',
    description: 'Review chapter 4',
    notes: 'Bring notes',
    dueDate: '2026-12-30',
    location: 'Library',
  });
  assert.equal(overrideDraft.subjectId, 'sub-math2');
  assert.equal(overrideDraft.workType, 'study');
  assert.equal(overrideDraft.colorId, resolveStudyBlockColorId('study', modules[0].subjects[0], modules[0]));
  assert.equal(overrideDraft.description, 'Review chapter 4');
  assert.equal(overrideDraft.notes, 'Bring notes');
  assert.equal(overrideDraft.dueDate, '2026-12-30');
  assert.equal(overrideDraft.location, 'Library');
  assert.equal(overrideDraft.includeTask, true);
  assert.equal(overrideDraft.lockedContext, 'general');

  // Linking an existing Study & Work checklist task must NOT duplicate the task
  const linkedTaskDraft = buildQuickBarSubjectPlacementDraft('Read Ch 3', modules, {
    subjectId: 'sub-math2',
    workType: 'study',
    includeTask: false,
    lockedContext: 'study_task',
  });
  assert.equal(linkedTaskDraft.includeTask, false);
  assert.equal(linkedTaskDraft.lockedContext, 'study_task');

  const dailyDragDraft = buildQuickBarSubjectPlacementDraft(
    'Dentist appointment',
    modules,
    {
      category: 'daily_life',
      lockedContext: 'daily_task',
      includeTask: false,
    }
  );
  assert.equal(dailyDragDraft.category, 'daily_life');
  assert.equal(dailyDragDraft.workType, undefined);
  assert.equal(dailyDragDraft.subjectId, undefined);
  assert.equal(dailyDragDraft.includeTask, false);
  assert.equal(dailyDragDraft.lockedContext, 'daily_task');
});

test('getCalendarBlockTextClamp expands cleanly with height while bounding overly long text', async () => {
  const { getCalendarBlockTextClamp } = await import('./schedule');

  // Short 30m Week block stays single-line
  assert.deepEqual(getCalendarBlockTextClamp(20), {
    titleClampClass: 'line-clamp-1',
    subtitleClampClass: 'truncate',
  });

  // 1.5h Week block (~60px) wraps title to 2 lines and allows wrapped subtitle
  assert.deepEqual(getCalendarBlockTextClamp(60), {
    titleClampClass: 'line-clamp-2',
    subtitleClampClass: 'line-clamp-2',
  });

  // Tall 3h+ Week pinned draft (~130px with resize handle) wraps neatly up to 4 lines
  assert.deepEqual(
    getCalendarBlockTextClamp(130, { hasResizeHandle: true }),
    {
      titleClampClass: 'line-clamp-4',
      subtitleClampClass: 'line-clamp-2',
    }
  );

  // 1h Day view block (~54px) keeps title 1-line so larger typography does not clip subtitle
  assert.deepEqual(
    getCalendarBlockTextClamp(54, { isDayView: true }),
    {
      titleClampClass: 'line-clamp-1',
      subtitleClampClass: 'truncate',
    }
  );

  // Tall Day view / Expanded block (~135px) caps at 5 lines max so it never gets messy
  assert.deepEqual(
    getCalendarBlockTextClamp(200, { isDayView: true, isExpanded: true }),
    {
      titleClampClass: 'line-clamp-5',
      subtitleClampClass: 'line-clamp-2',
    }
  );
});

test('isCalendarEventCompleted detects checked-off linked, study, history, daily-same-day, and submission items while ignoring classes', async () => {
  const { isCalendarEventCompleted } = await import('./schedule');

  const baseDate = '2026-12-28';
  const dailyTask = {
    id: 'task-daily-1',
    title: 'Morning run',
    due: baseDate,
    completed: false,
    category: 'daily_life' as const,
    calendarEventId: 'ev-daily-1',
    source: 'preview' as const,
    updatedAt: `${baseDate}T08:00:00.000Z`,
  };
  const studyTask = {
    id: 'task-study-1',
    title: 'MATH2 practice integrals',
    due: baseDate,
    completed: true,
    category: 'study_uni' as const,
    workType: 'study' as const,
    subjectId: 'sub-math2',
    source: 'preview' as const,
    updatedAt: `${baseDate}T09:00:00.000Z`,
  };
  const dailyReminderTask = {
    id: 'task-daily-2',
    title: 'Pick up parcel',
    due: baseDate,
    completed: true,
    category: 'daily_life' as const,
    source: 'preview' as const,
    updatedAt: `${baseDate}T10:00:00.000Z`,
  };

  const dailyTimedEv = {
    id: 'ev-daily-1',
    title: 'Morning run',
    start: `${baseDate}T08:00:00.000Z`,
    end: `${baseDate}T09:00:00.000Z`,
    isAllDay: false,
    linkedTaskId: 'task-daily-1',
    source: 'preview' as const,
  };
  const studyEv = {
    id: 'ev-study-1',
    title: 'Study · MATH2 practice integrals',
    start: `${baseDate}T11:00:00.000Z`,
    end: `${baseDate}T12:30:00.000Z`,
    isAllDay: false,
    workType: 'study' as const,
    source: 'preview' as const,
  };
  const reminderSameDayEv = {
    id: 'ev-rem-same',
    title: 'Pick up parcel',
    start: `${baseDate}T09:00:00.000Z`,
    end: `${baseDate}T09:00:00.000Z`,
    isAllDay: false,
    isReminder: true,
    source: 'preview' as const,
  };
  const reminderDifferentDayEv = {
    id: 'ev-rem-other',
    title: 'Pick up parcel',
    start: '2026-12-30T09:00:00.000Z',
    end: '2026-12-30T09:00:00.000Z',
    isAllDay: false,
    isReminder: true,
    source: 'preview' as const,
  };
  const archivedLinkedEv = {
    id: 'ev-archived-1',
    title: 'Gym session',
    start: '2026-12-26T16:00:00.000Z',
    end: '2026-12-26T17:00:00.000Z',
    isAllDay: false,
    linkedTaskId: 'task-archived-1',
    source: 'preview' as const,
  };
  const timetableEv = {
    id: 'ev-timetable-1',
    title: 'MATH2 Lecture',
    start: `${baseDate}T13:00:00.000Z`,
    end: `${baseDate}T14:45:00.000Z`,
    isAllDay: false,
    isReadOnlyCalendar: true,
    calendarName: 'TimeEdit',
    source: 'google' as const,
  };
  const submissionAssignment = {
    id: 'assign-1',
    courseId: 'c1',
    courseCode: 'MATH2',
    courseName: 'Mathematics 2',
    title: 'Problem Set 4',
    dueAt: `${baseDate}T23:59:00.000Z`,
    pointsPossible: 100,
    rawDescription: null,
    plainDescription: '',
    hasDescription: false,
    submitted: true,
    source: 'canvas' as const,
  };
  const submissionEv = {
    id: 'submission-ev-assign-1',
    title: 'Submit · Problem Set 4',
    start: `${baseDate}T23:00:00.000Z`,
    end: `${baseDate}T23:59:00.000Z`,
    isAllDay: false,
    workType: 'submission' as const,
    isReadOnlyCalendar: true,
    source: 'preview' as const,
  };

  const history = [
    {
      id: 'task-archived-1',
      title: 'Gym session',
      category: 'daily_life' as const,
      completedAt: '2026-12-26T18:00:00.000Z',
    },
  ];
  const tasks = [dailyTask, studyTask, dailyReminderTask];

  // Uncompleted linked task -> false, then completed -> true, then unchecked -> false
  assert.equal(isCalendarEventCompleted(dailyTimedEv, tasks, [], history), false);
  assert.equal(
    isCalendarEventCompleted(
      dailyTimedEv,
      [{ ...dailyTask, completed: true }, studyTask, dailyReminderTask],
      [],
      history
    ),
    true
  );

  // Study & Work event matched by normalized title -> true
  assert.equal(isCalendarEventCompleted(studyEv, tasks, [], history), true);

  // Unlinked daily reminder matches same-day task only (does not cross out a different day)
  assert.equal(isCalendarEventCompleted(reminderSameDayEv, tasks, [], history), true);
  assert.equal(isCalendarEventCompleted(reminderDifferentDayEv, tasks, [], history), false);

  // Archived linked task in taskHistory keeps old calendar block crossed out
  assert.equal(isCalendarEventCompleted(archivedLinkedEv, tasks, [], history), true);

  // Read-only timetable classes are never marked completed
  assert.equal(isCalendarEventCompleted(timetableEv, tasks, [], history), false);

  // Submission deadline event reflects assignment submission completion
  assert.equal(
    isCalendarEventCompleted(submissionEv, tasks, [submissionAssignment], history),
    true
  );
  assert.equal(
    isCalendarEventCompleted(
      submissionEv,
      tasks,
      [{ ...submissionAssignment, submitted: false }],
      history
    ),
    false
  );
});

test('splitExamDisplayTitle puts specific exam first and keeps grouping as subtitle without inverting modifiers', async () => {
  const { buildUpcomingExamScheduleDraft, splitExamDisplayTitle } = await import('./schedule');

  const subjects = [
    {
      id: 'sub-sel',
      code: 'SMART ENVIRONMENTS LECTURES',
      name: 'Smart Environments Lectures',
      ecs: 1.5,
      colorId: '9',
      linkGroup: 'group-a',
    },
    {
      id: 'sub-sc',
      code: 'S&C',
      name: 'Sounds & Circuits',
      ecs: 1.5,
      colorId: '3',
      linkGroup: 'group-b',
    },
    {
      id: 'sub-ppc',
      code: 'P&PC',
      name: 'Programming & Physical Computing',
      ecs: 2.5,
      colorId: '2',
      linkGroup: 'group-a',
    },
    {
      id: 'sub-math2',
      code: 'MATH2',
      name: 'Mathematics 2',
      ecs: 2.5,
      colorId: '5',
      linkGroup: 'group-b',
    },
  ];

  assert.deepEqual(
    splitExamDisplayTitle(
      'Smart Environments Core, Smart Environments Lectures',
      subjects[0]
    ),
    {
      primaryTitle: 'Smart Environments Lectures',
      groupTitle: 'Smart Environments Core',
    }
  );
  assert.deepEqual(
    splitExamDisplayTitle(
      'Introduction to Engineering, Sounds & Circuits',
      subjects[1]
    ),
    {
      primaryTitle: 'Sounds & Circuits',
      groupTitle: 'Introduction to Engineering',
    }
  );
  assert.deepEqual(
    splitExamDisplayTitle(
      'Smart Environments Core, Programming & Physical Computing',
      subjects[2]
    ),
    {
      primaryTitle: 'Programming & Physical Computing',
      groupTitle: 'Smart Environments Core',
    }
  );
  assert.deepEqual(
    splitExamDisplayTitle('Introduction to Engineering, Maths 2', subjects[3]),
    {
      primaryTitle: 'Maths 2',
      groupTitle: 'Introduction to Engineering',
    }
  );

  // Generic modifiers or subtopics after comma do NOT invert
  assert.deepEqual(splitExamDisplayTitle('Algorithms, Part 1', null), {
    primaryTitle: 'Algorithms, Part 1',
  });
  assert.deepEqual(splitExamDisplayTitle('Linear Algebra, Retake', null), {
    primaryTitle: 'Linear Algebra, Retake',
  });
  assert.deepEqual(
    splitExamDisplayTitle('Linear Algebra, Eigenvalues', {
      code: 'LA',
      name: 'Linear Algebra',
    }),
    { primaryTitle: 'Linear Algebra, Eigenvalues' }
  );

  // Exam study prep draft uses the readable primary exam name
  const draft = buildUpcomingExamScheduleDraft(
    {
      id: 'ex-sc',
      subjectId: 'sub-sc',
      courseCode: 'S&C',
      courseName: 'Sounds & Circuits',
      title: 'Introduction to Engineering, Sounds & Circuits',
      dateTime: '2027-01-08T08:45:00',
      location: 'Hall: TL 3330',
      isRetake: false,
      source: 'calendar',
    },
    [
      {
        id: 'mod-2',
        name: 'Module 2: Smart Environments',
        targetEcs: 15,
        colorId: '9',
        subjects,
      },
    ]
  );
  assert.equal(draft.title, 'Study for Sounds & Circuits');
});

test('resolveSubjectClusterTitle resolves explicit grouping names, infers from matching exams for legacy slugs, and falls back to Linked', async () => {
  const { groupModuleSubjects, normalizeParsedAcademicModules, resolveSubjectClusterTitle } =
    await import('./schedule');

  // Legacy generic slugs ('group-a', 'group-b') infer real names from exams
  const legacySubjects = [
    {
      id: 'sub-sel',
      code: 'SMART ENVIRONMENTS LECTURES',
      name: 'Smart Environments Lectures',
      ecs: 1.5,
      colorId: '9',
      linkGroup: 'group-a',
    },
    {
      id: 'sub-sep',
      code: 'SMART ENVIRONMENTS PROJECT',
      name: 'Smart Environments Project',
      ecs: 3,
      colorId: '6',
      linkGroup: 'group-a',
    },
    {
      id: 'sub-ppc',
      code: 'P&PC',
      name: 'Programming & Physical Computing',
      ecs: 2.5,
      colorId: '2',
      linkGroup: 'group-a',
    },
    {
      id: 'sub-sc',
      code: 'S&C',
      name: 'Sounds & Circuits',
      ecs: 1.5,
      colorId: '3',
      linkGroup: 'group-b',
    },
    {
      id: 'sub-math2',
      code: 'MATH2',
      name: 'Mathematics 2',
      ecs: 2.5,
      colorId: '5',
      linkGroup: 'group-b',
    },
  ];
  const exams = [
    {
      id: 'ex-1',
      subjectId: 'sub-sel',
      courseCode: 'SMART ENVIRONMENTS LECTURES',
      courseName: 'Smart Environments Lectures',
      title: 'Smart Environments Core, Smart Environments Lectures',
      dateTime: '2027-01-06T08:45:00',
      isRetake: false,
      source: 'calendar' as const,
    },
    {
      id: 'ex-2',
      subjectId: 'sub-sc',
      courseCode: 'S&C',
      courseName: 'Sounds & Circuits',
      title: 'Introduction to Engineering, Sounds & Circuits',
      dateTime: '2027-01-08T08:45:00',
      isRetake: false,
      source: 'calendar' as const,
    },
  ];

  const clusters = groupModuleSubjects(legacySubjects);
  assert.equal(resolveSubjectClusterTitle(clusters[0], exams), 'Smart Environments Core');
  assert.equal(resolveSubjectClusterTitle(clusters[1], exams), 'Introduction to Engineering');
  assert.equal(resolveSubjectClusterTitle(clusters[0], []), 'Linked');

  // Explicit named linkGroup from JSON import is preserved directly
  const imported = normalizeParsedAcademicModules([
    {
      name: 'Module 2: Smart Environments',
      targetEcs: 15,
      subjects: [
        { code: 'P&PC', name: 'Programming & Physical Computing', ecs: 2.5, linkGroup: 'Smart Environments Core' },
        { code: 'SEP', name: 'Smart Environments Project', ecs: 3, linkGroup: 'Smart Environments Core' },
      ],
    },
  ]);
  const importedClusters = groupModuleSubjects(imported[0].subjects);
  assert.equal(resolveSubjectClusterTitle(importedClusters[0], []), 'Smart Environments Core');
});

test('formatCondensedCalendarTitle keeps split-column titles readable without mid-word breaks and leaves full-width titles untouched', async () => {
  const { formatCondensedCalendarTitle, splitExamDisplayTitle } = await import('./schedule');

  // Full-width column (colCount = 1) leaves title untouched
  assert.equal(
    formatCondensedCalendarTitle(
      'Programming & Physical Computing',
      { code: 'P&PC', name: 'Programming & Physical Computing' },
      1
    ),
    'Programming & Physical Computing'
  );

  // Split column (colCount = 2) uses concise subject code when available and primary title is long
  assert.equal(
    formatCondensedCalendarTitle(
      'Programming & Physical Computing',
      { code: 'P&PC', name: 'Programming & Physical Computing' },
      2
    ),
    'P&PC'
  );
  assert.equal(
    formatCondensedCalendarTitle(
      'Sounds & Circuits',
      { code: 'S&C', name: 'Sounds & Circuits' },
      2
    ),
    'S&C'
  );

  // Split column without a concise code uses clean readable word abbreviations
  assert.equal(
    formatCondensedCalendarTitle(
      'Smart Environments Lectures',
      { code: 'SMART ENVIRONMENTS LECTURES', name: 'Smart Environments Lectures' },
      2
    ),
    'Smart Env. Lect.'
  );
  assert.equal(
    formatCondensedCalendarTitle(
      'Smart Environments Project',
      { code: 'SMART ENVIRONMENTS PROJECT', name: 'Smart Environments Project' },
      2
    ),
    'Smart Env. Project'
  );
  assert.equal(
    formatCondensedCalendarTitle('Introduction to Engineering', null, 2),
    'Intro to Eng.'
  );

  // Already concise primary title stays intact
  assert.equal(
    formatCondensedCalendarTitle(
      'Maths 2',
      { code: 'MATH2', name: 'Mathematics 2' },
      2
    ),
    'MATH2'
  );

  // Bare class activity suffixes do not invert compound timetable titles
  assert.deepEqual(splitExamDisplayTitle('Introduction to Engineering, Lecture', null), {
    primaryTitle: 'Introduction to Engineering, Lecture',
  });
});

test('General Uni Life tasks can be added without assigning a day or time and stay active in To-Do list', async () => {
  const { isTaskVisibleInActiveList } = await import('./schedule');

  const unscheduledDailyTask = {
    id: 'task-no-date-1',
    title: 'Pick up package from student center',
    completed: false,
    category: 'daily_life' as const,
    due: undefined,
    updatedAt: '2026-12-28T12:00:00.000Z',
  };

  // An unscheduled daily life task has no due date and is immediately visible in the active list
  assert.equal(isTaskVisibleInActiveList(unscheduledDailyTask), true);
  assert.equal(unscheduledDailyTask.due, undefined);

  // When completed, it stays visible for 24 hours since completion and clears afterward
  const now = new Date('2026-12-28T14:30:00.000Z');
  const completedToday = {
    ...unscheduledDailyTask,
    completed: true,
    completedAt: '2026-12-28T14:15:00.000Z',
    updatedAt: '2026-12-28T14:15:00.000Z',
  };
  const completedOver24hAgo = {
    ...unscheduledDailyTask,
    completed: true,
    completedAt: '2026-12-27T14:15:00.000Z',
    updatedAt: '2026-12-27T14:15:00.000Z',
  };

  assert.equal(isTaskVisibleInActiveList(completedToday, now), true);
  assert.equal(isTaskVisibleInActiveList(completedOver24hAgo, now), false);
});

test('buildHabitDateToggleWithAutoSync automatically duplicates single-date edits into next month and handles unequal Week 5', async () => {
  const {
    buildHabitDateToggleWithAutoSync,
    isHabitScheduledOnDate,
    parseLocalDateKey,
  } = await import('./schedule');

  // Habit scheduled Mon (1), Wed (3), Fri (5)
  const habit = { id: 'h-gym', name: 'Gym', days: [1, 3, 5] };

  // In Dec 2026: Week 1 is Dec 1–7. Mon Dec 7 (week 1, Mon) is normally ON.
  // Turn OFF just Dec 7 -> Jan 2027 Week 1 Monday (Jan 4) must automatically turn OFF.
  const afterDec7Off = buildHabitDateToggleWithAutoSync(habit, '2026-12-07', false, {});
  assert.equal(
    isHabitScheduledOnDate(habit, parseLocalDateKey('2026-12-07'), afterDec7Off),
    false
  );
  assert.equal(
    isHabitScheduledOnDate(habit, parseLocalDateKey('2027-01-04'), afterDec7Off),
    false
  );
  // Week 2 Monday (Jan 11) stays ON because Dec Week 2 Monday (Dec 14) is ON.
  assert.equal(
    isHabitScheduledOnDate(habit, parseLocalDateKey('2027-01-11'), afterDec7Off),
    true
  );

  // Turning Dec 7 back ON prunes both redundant overrides automatically.
  const afterDec7Restored = buildHabitDateToggleWithAutoSync(
    habit,
    '2026-12-07',
    true,
    afterDec7Off
  );
  assert.equal(Object.keys(afterDec7Restored).length, 0);

  // Unequal Week 5 check: Dec 2026 has Tue 29, Wed 30, Thu 31 (no Mon in W5).
  // Jan 2027 has Fri 29, Sat 30, Sun 31.
  // Turn OFF Mon in Weeks 1 and 2 (Dec 7, Dec 14) so only 2/4 Mondays are ON -> majority rule false.
  // Turn OFF Wed in Dec 2026 W1–W2 (Dec 2, Dec 9) -> Dec 30 (W5 Wed) stays ON; Jan has no W5 Wed.
  // Turn ON Tue ( normally OFF ) in Dec 2026 W1, W2, W3 (Dec 1, Dec 8, Dec 15) -> 3/4 Tuesdays ON.
  let ov = buildHabitDateToggleWithAutoSync(habit, '2026-12-01', true, {});
  ov = buildHabitDateToggleWithAutoSync(habit, '2026-12-08', true, ov);
  ov = buildHabitDateToggleWithAutoSync(habit, '2026-12-15', true, ov);
  // Jan 2027 Week 1, 2, 3 Tuesdays (Jan 5, Jan 12, Jan 19) are ON; Week 4 (Jan 26) stays OFF
  assert.equal(isHabitScheduledOnDate(habit, parseLocalDateKey('2027-01-05'), ov), true);
  assert.equal(isHabitScheduledOnDate(habit, parseLocalDateKey('2027-01-12'), ov), true);
  assert.equal(isHabitScheduledOnDate(habit, parseLocalDateKey('2027-01-19'), ov), true);
  assert.equal(isHabitScheduledOnDate(habit, parseLocalDateKey('2027-01-26'), ov), false);

  // Dec 2026 Week 5 has Tue 29 (ON), so if Jan had a W5 Tue it would follow source W5.
  // Jan 2027 Week 5 has Fri 29 (no Fri in Dec W5, repeating majority 4/4 ON) -> stays ON.
  assert.equal(isHabitScheduledOnDate(habit, parseLocalDateKey('2027-01-29'), ov), true);
});

test('overdue review excludes today tasks (even late at night), unscheduled, completed, calendar-rescheduled, and submitted-assignment tasks', async () => {
  const {
    findTasksMatchingAssignment,
    getOverdueReviewTasks,
    isTaskOverdue,
    shiftCalendarEventToDate,
    shiftDateKey,
  } = await import('./schedule');

  assert.equal(shiftDateKey('2026-12-31', 1), '2027-01-01');

  const tasks = [
    {
      id: 'past-open',
      title: 'Read chapter 3',
      due: '2026-12-27',
      completed: false,
      category: 'study_uni' as const,
      source: 'preview' as const,
      updatedAt: '2026-12-27T10:00:00',
    },
    {
      id: 'past-done',
      title: 'Completed yesterday',
      due: '2026-12-28',
      completed: true,
      category: 'daily_life' as const,
      source: 'preview' as const,
      updatedAt: '2026-12-28T10:00:00',
    },
    {
      id: 'today-open',
      title: 'Finish lab draft',
      due: '2026-12-29T00:00:00.000Z',
      completed: false,
      category: 'study_uni' as const,
      source: 'google' as const,
      updatedAt: '2026-12-29T08:00:00',
    },
    {
      id: 'no-date',
      title: 'Buy notebook',
      due: undefined,
      completed: false,
      category: 'daily_life' as const,
      source: 'preview' as const,
      updatedAt: '2026-12-29T08:00:00',
    },
    {
      id: 'future-open',
      title: 'Submit essay',
      due: '2026-12-30',
      completed: false,
      category: 'study_uni' as const,
      source: 'preview' as const,
      updatedAt: '2026-12-29T08:00:00',
    },
    {
      id: 'moved-on-calendar',
      title: 'Linear Algebra practice',
      due: '2026-12-27',
      completed: false,
      category: 'study_uni' as const,
      calendarEventId: 'ev-moved',
      source: 'google' as const,
      updatedAt: '2026-12-27T08:00:00',
    },
    {
      id: 'submitted-on-canvas',
      title: 'Work · CS101 · Lab 4 Report',
      due: '2026-12-28',
      completed: false,
      category: 'study_uni' as const,
      workType: 'assignment' as const,
      source: 'google' as const,
      updatedAt: '2026-12-28T08:00:00',
    },
  ];

  const events = [
    {
      id: 'ev-moved',
      calendarId: 'primary',
      title: 'Linear Algebra practice',
      start: '2026-12-30T10:00:00',
      end: '2026-12-30T11:00:00',
      isAllDay: false,
      linkedTaskId: 'moved-on-calendar',
      source: 'google' as const,
    },
  ];

  const assignments = [
    {
      id: 'assign-lab4',
      courseId: 'CS101',
      courseCode: 'CS101',
      courseName: 'Intro CS',
      title: 'Lab 4 Report',
      dueAt: '2026-12-28T23:59:00',
      pointsPossible: 100,
      rawDescription: '',
      plainDescription: '',
      hasDescription: false,
      submitted: true,
      source: 'canvas' as const,
    },
  ];

  // Today's task, completed task, unscheduled task, future task -> never overdue
  assert.equal(isTaskOverdue(tasks[0], '2026-12-29'), true);
  assert.equal(isTaskOverdue(tasks[1], '2026-12-29'), false);
  assert.equal(isTaskOverdue(tasks[2], '2026-12-29'), false);
  assert.equal(isTaskOverdue(tasks[3], '2026-12-29'), false);
  assert.equal(isTaskOverdue(tasks[4], '2026-12-29'), false);

  // Paired calendar event moved to today/future OR Canvas assignment submitted -> excluded
  assert.equal(isTaskOverdue(tasks[5], '2026-12-29', { events, assignments }), false);
  assert.equal(isTaskOverdue(tasks[6], '2026-12-29', { events, assignments }), false);

  const overdue = getOverdueReviewTasks(tasks, '2026-12-29', { events, assignments });
  assert.deepEqual(
    overdue.map((t) => t.id),
    ['past-open']
  );

  assert.deepEqual(
    findTasksMatchingAssignment(assignments[0], tasks).map((t) => t.id),
    ['submitted-on-canvas']
  );

  const shiftedTimed = shiftCalendarEventToDate(events[0], '2027-01-02');
  assert.equal(shiftedTimed.start.startsWith('2027-01-02') || new Date(shiftedTimed.start).getFullYear() === 2027, true);
  assert.equal(
    new Date(shiftedTimed.end).getTime() - new Date(shiftedTimed.start).getTime(),
    60 * 60 * 1000
  );

  const allDayEv = {
    id: 'ev-all',
    calendarId: 'primary',
    title: 'All day block',
    start: '2026-12-27',
    end: '2026-12-28',
    isAllDay: true,
    source: 'google' as const,
  };
  const shiftedAllDay = shiftCalendarEventToDate(allDayEv, '2026-12-30');
  assert.equal(shiftedAllDay.start, '2026-12-30');
  assert.equal(shiftedAllDay.end, '2026-12-31');
});

test('resolveClickedGridSlotRange starts right after the red bar when clicking the current hour block today', async () => {
  const { resolveClickedGridSlotRange } = await import('./schedule');

  // Mobile/tap or hour-box click at 2 PM while red bar is at 2:21 PM -> 2:22 PM to 3:22 PM
  assert.deepEqual(
    resolveClickedGridSlotRange({
      dateKey: '2026-12-29',
      todayKey: '2026-12-29',
      clickedMin: 14 * 60,
      nowMinutes: 14 * 60 + 21,
      snapIntervalMin: 60,
    }),
    { startMin: 14 * 60 + 22, endMin: 15 * 60 + 22 }
  );

  // Desktop click at 2:25 PM (floors to 2:00 PM under 30m snap) while red bar is at 2:21 PM -> 2:22 PM to 3:22 PM
  assert.deepEqual(
    resolveClickedGridSlotRange({
      dateKey: '2026-12-29',
      todayKey: '2026-12-29',
      clickedMin: 14 * 60 + 15,
      nowMinutes: 14 * 60 + 21,
      snapIntervalMin: 30,
    }),
    { startMin: 14 * 60 + 22, endMin: 15 * 60 + 22 }
  );

  // Desktop click on 2:30 PM half-block when red bar is at 2:05 PM preserves 2:30 PM (already after red bar)
  assert.deepEqual(
    resolveClickedGridSlotRange({
      dateKey: '2026-12-29',
      todayKey: '2026-12-29',
      clickedMin: 14 * 60 + 30,
      nowMinutes: 14 * 60 + 5,
      snapIntervalMin: 30,
    }),
    { startMin: 14 * 60 + 30, endMin: 15 * 60 + 30 }
  );

  // Earlier hour today (1 PM when now is 2:21 PM), future hour today (3 PM), or another day -> unchanged
  assert.deepEqual(
    resolveClickedGridSlotRange({
      dateKey: '2026-12-29',
      todayKey: '2026-12-29',
      clickedMin: 13 * 60,
      nowMinutes: 14 * 60 + 21,
      snapIntervalMin: 60,
    }),
    { startMin: 13 * 60, endMin: 14 * 60 }
  );
  assert.deepEqual(
    resolveClickedGridSlotRange({
      dateKey: '2026-12-29',
      todayKey: '2026-12-29',
      clickedMin: 15 * 60,
      nowMinutes: 14 * 60 + 21,
      snapIntervalMin: 60,
    }),
    { startMin: 15 * 60, endMin: 16 * 60 }
  );
  assert.deepEqual(
    resolveClickedGridSlotRange({
      dateKey: '2026-12-30',
      todayKey: '2026-12-29',
      clickedMin: 14 * 60,
      nowMinutes: 14 * 60 + 21,
      snapIntervalMin: 60,
    }),
    { startMin: 14 * 60, endMin: 15 * 60 }
  );

  // Near midnight (11:50 PM) stays safely clamped inside grid with valid duration
  assert.deepEqual(
    resolveClickedGridSlotRange({
      dateKey: '2026-12-29',
      todayKey: '2026-12-29',
      clickedMin: 23 * 60,
      nowMinutes: 23 * 60 + 50,
      snapIntervalMin: 60,
    }),
    { startMin: 23 * 60 + 45, endMin: 24 * 60 }
  );
});

test('rescheduleCalendarEventSchedule updates exact date/time, reminder, and all-day events safely', async () => {
  const { rescheduleCalendarEventSchedule } = await import('./schedule');
  const timedEv = {
    id: 'ev-timed-1',
    calendarId: 'primary',
    title: 'Dentist',
    start: new Date(2026, 11, 28, 9, 0, 0).toISOString(),
    end: new Date(2026, 11, 28, 10, 30, 0).toISOString(),
    isAllDay: false,
    isReminder: false,
    source: 'preview' as const,
  };

  // Timed -> timed explicit range
  const moved = rescheduleCalendarEventSchedule(timedEv, {
    date: '2026-12-30',
    startTime: '14:15',
    endTime: '15:45',
    isAllDay: false,
    isReminder: false,
  });
  const ms = new Date(moved.start);
  const me = new Date(moved.end);
  assert.equal(ms.getFullYear(), 2026);
  assert.equal(ms.getMonth(), 11);
  assert.equal(ms.getDate(), 30);
  assert.equal(ms.getHours(), 14);
  assert.equal(ms.getMinutes(), 15);
  assert.equal(me.getHours(), 15);
  assert.equal(me.getMinutes(), 45);
  assert.equal(moved.isReminder, false);
  assert.equal(moved.isAllDay, false);

  // Timed -> timed without endTime preserves original 90-minute duration
  const preserved = rescheduleCalendarEventSchedule(timedEv, {
    date: '2026-12-31',
    startTime: '16:00',
  });
  assert.equal(
    new Date(preserved.end).getTime() - new Date(preserved.start).getTime(),
    90 * 60 * 1000
  );

  // end <= start safely clamps to +15 minutes
  const clamped = rescheduleCalendarEventSchedule(timedEv, {
    date: '2026-12-31',
    startTime: '16:00',
    endTime: '15:00',
  });
  assert.equal(
    new Date(clamped.end).getTime() - new Date(clamped.start).getTime(),
    15 * 60 * 1000
  );

  // Timed -> reminder
  const asReminder = rescheduleCalendarEventSchedule(timedEv, {
    date: '2027-01-02',
    isReminder: true,
  });
  assert.equal(asReminder.isReminder, true);
  assert.equal(asReminder.isAllDay, false);
  assert.equal(asReminder.start, asReminder.end);

  // Reminder -> timed
  const backToTimed = rescheduleCalendarEventSchedule(asReminder, {
    date: '2027-01-03',
    startTime: '11:00',
    endTime: '12:00',
    isReminder: false,
  });
  assert.equal(backToTimed.isReminder, false);
  assert.equal(new Date(backToTimed.start).getHours(), 11);
  assert.equal(new Date(backToTimed.end).getHours(), 12);

  // All-day preserves multi-day span
  const allDay = {
    id: 'ev-all-2',
    calendarId: 'primary',
    title: 'Trip',
    start: '2026-12-27',
    end: '2026-12-29',
    isAllDay: true,
    source: 'google' as const,
  };
  const movedAllDay = rescheduleCalendarEventSchedule(allDay, {
    date: '2027-01-05',
    isAllDay: true,
  });
  assert.equal(movedAllDay.start, '2027-01-05');
  assert.equal(movedAllDay.end, '2027-01-07');
});

test('buildTaskReschedulePlacementDraft and buildEventReschedulePlacementDraft wire IDs and durations without duplicating tasks', async () => {
  const { buildTaskReschedulePlacementDraft, buildEventReschedulePlacementDraft } =
    await import('./schedule');
  const pairedEv = {
    id: 'ev-study-pair',
    calendarId: 'primary',
    title: 'Study linear algebra',
    start: new Date(2026, 11, 28, 10, 0, 0).toISOString(),
    end: new Date(2026, 11, 28, 11, 30, 0).toISOString(),
    isAllDay: false,
    isReminder: false,
    workType: 'study' as const,
    linkedTaskId: 'task-study-1',
    source: 'preview' as const,
  };
  const studyTask = {
    id: 'task-study-1',
    title: 'Study linear algebra',
    completed: false,
    category: 'study_uni' as const,
    workType: 'study' as const,
    due: '2026-12-28',
    calendarEventId: 'ev-study-pair',
    source: 'preview' as const,
    updatedAt: '2026-12-28T09:00:00.000Z',
  };
  const dailyTask = {
    id: 'task-daily-1',
    title: 'Buy pillow',
    completed: false,
    category: 'daily_life' as const,
    due: '2026-12-28',
    source: 'preview' as const,
    updatedAt: '2026-12-28T09:00:00.000Z',
  };

  const studyDraft = buildTaskReschedulePlacementDraft(studyTask, [pairedEv], []);
  assert.equal(studyDraft.rescheduleTaskId, 'task-study-1');
  assert.equal(studyDraft.rescheduleEventId, 'ev-study-pair');
  assert.equal(studyDraft.defaultDurationMin, 90);
  assert.equal(studyDraft.includeTask, false);
  assert.equal(studyDraft.lockedContext, 'study_task');

  const dailyDraft = buildTaskReschedulePlacementDraft(dailyTask, [pairedEv], []);
  assert.equal(dailyDraft.rescheduleTaskId, 'task-daily-1');
  assert.equal(dailyDraft.rescheduleEventId, undefined);
  assert.equal(dailyDraft.defaultDurationMin, 60);
  assert.equal(dailyDraft.includeTask, false);
  assert.equal(dailyDraft.lockedContext, 'daily_task');

  const eventDraft = buildEventReschedulePlacementDraft(pairedEv, [], [studyTask]);
  assert.equal(eventDraft.rescheduleEventId, 'ev-study-pair');
  assert.equal(eventDraft.rescheduleTaskId, 'task-study-1');
  assert.equal(eventDraft.defaultDurationMin, 90);
  assert.equal(eventDraft.includeTask, false);
});

test('autoColorizeCalendarEvents keeps explicit subjectId and color even when title is generic', () => {
  const modules = [
    {
      id: 'mod-1',
      name: 'Module 1',
      targetEcs: 15,
      colorId: '2',
      subjects: [
        {
          id: 'sub-math-2',
          code: 'MATH2',
          name: 'Mathematics 2',
          ecs: 5,
          colorId: '3',
        },
      ],
    },
  ];

  const [colored] = autoColorizeCalendarEvents(
    [
      {
        id: 'ev-math-generic',
        title: 'Chapter 4 exercises',
        start: '2027-01-04T10:00:00.000Z',
        end: '2027-01-04T11:30:00.000Z',
        isAllDay: false,
        workType: 'study',
        subjectId: 'sub-math-2',
        source: 'google',
      },
    ],
    modules
  );

  assert.equal(colored.subjectId, 'sub-math-2');
  assert.equal(colored.subjectLabel, 'Mathematics 2');
  assert.equal(colored.workType, 'study');
  assert.equal(
    colored.colorId,
    resolveStudyBlockColorId('study', modules[0].subjects[0], modules[0])
  );
});

test('mergeRemoteEventsWithLocalMeta and mergeRemoteTasksWithLocalMeta preserve subjectId across background sync and cross-device reloads', () => {
  const prevEvents = [
    {
      id: 'ev-1',
      title: 'Practice integrals',
      start: '2027-01-04T10:00:00.000Z',
      end: '2027-01-04T11:00:00.000Z',
      isAllDay: false,
      subjectId: 'sub-math-2',
      subjectLabel: 'Mathematics 2',
      workType: 'study' as const,
      linkedTaskId: 'task-1',
      colorId: '3',
      source: 'google' as const,
    },
  ];
  const remoteEventsMissingMeta = [
    {
      id: 'ev-1',
      title: 'Practice integrals',
      start: '2027-01-04T10:00:00.000Z',
      end: '2027-01-04T11:00:00.000Z',
      isAllDay: false,
      source: 'google' as const,
    },
  ];

  const mergedEvents = mergeRemoteEventsWithLocalMeta(remoteEventsMissingMeta, prevEvents);
  assert.equal(mergedEvents[0].subjectId, 'sub-math-2');
  assert.equal(mergedEvents[0].subjectLabel, 'Mathematics 2');
  assert.equal(mergedEvents[0].workType, 'study');
  assert.equal(mergedEvents[0].linkedTaskId, 'task-1');
  assert.equal(mergedEvents[0].colorId, '3');

  // Fresh mobile device: prevTasks and metaById are empty, only paired Google Calendar event carries subjectId + workType
  const remoteRawTasks = [
    {
      id: 'task-1',
      title: 'Practice integrals',
      completed: false,
      category: 'study_uni' as const,
      source: 'google' as const,
      updatedAt: '2027-01-04T09:00:00.000Z',
    },
    {
      id: 'task-daily',
      title: 'Buy milk',
      completed: false,
      category: 'daily_life' as const,
      source: 'google' as const,
      updatedAt: '2027-01-04T09:00:00.000Z',
    },
  ];
  const restoredTasks = mergeRemoteTasksWithLocalMeta(remoteRawTasks, [], {}, mergedEvents);
  assert.equal(restoredTasks[0].subjectId, 'sub-math-2');
  assert.equal(restoredTasks[0].workType, 'study');
  assert.equal(restoredTasks[0].calendarEventId, 'ev-1');
  assert.equal(restoredTasks[1].subjectId, undefined);
  assert.equal(restoredTasks[1].workType, undefined);

  // Saved local meta cache also preserves subjectId even when calendar event is outside fetch window
  const restoredFromCache = mergeRemoteTasksWithLocalMeta(
    [remoteRawTasks[0]],
    [],
    { 'task-1': { subjectId: 'sub-math-2', workType: 'assignment', calendarEventId: 'ev-old' } },
    []
  );
  assert.equal(restoredFromCache[0].subjectId, 'sub-math-2');
  assert.equal(restoredFromCache[0].workType, 'assignment');
  assert.equal(restoredFromCache[0].calendarEventId, 'ev-old');

  // Same reference returned when nothing changed and no pending local tasks
  const unchanged = mergeRemoteTasksWithLocalMeta(restoredTasks, restoredTasks, {}, mergedEvents);
  assert.equal(unchanged, restoredTasks);
});

test('buildHistoryReschedulePlacementDraft creates a fresh study/work placement keeping subjectId and workType', () => {
  const modules = [
    {
      id: 'mod-1',
      name: 'Module 1',
      targetEcs: 15,
      colorId: '2',
      subjects: [
        {
          id: 'sub-math-2',
          code: 'MATH2',
          name: 'Mathematics 2',
          ecs: 5,
          colorId: '3',
        },
      ],
    },
  ];

  const studyDraft = buildHistoryReschedulePlacementDraft(
    {
      id: 'hist-1',
      title: 'Chapter 4 exercises',
      category: 'study_uni',
      workType: 'study',
      subjectId: 'sub-math-2',
      notes: 'Problems 1-12',
      completedAt: '2027-01-01T14:00:00.000Z',
    },
    modules
  );
  assert.equal(studyDraft.title, 'Chapter 4 exercises');
  assert.equal(studyDraft.category, 'study_uni');
  assert.equal(studyDraft.workType, 'study');
  assert.equal(studyDraft.subjectId, 'sub-math-2');
  assert.equal(studyDraft.notes, 'Problems 1-12');
  assert.equal(studyDraft.includeTask, true);
  assert.equal(studyDraft.rescheduleTaskId, undefined);
  assert.equal(studyDraft.rescheduleEventId, undefined);
  assert.equal(studyDraft.lockedContext, 'general');

  const workDraft = buildHistoryReschedulePlacementDraft(
    {
      id: 'hist-2',
      title: 'Lab report draft',
      category: 'study_uni',
      workType: 'assignment',
      subjectId: 'sub-math-2',
      completedAt: '2027-01-01T16:00:00.000Z',
    },
    modules
  );
  assert.equal(workDraft.workType, 'assignment');
  assert.equal(workDraft.subjectId, 'sub-math-2');
  assert.equal(workDraft.includeTask, true);
});

