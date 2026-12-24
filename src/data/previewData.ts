import type {
  AcademicModule,
  CalendarEventItem,
  CanvasAssignmentItem,
  ExamItem,
  HabitItem,
  MindsetLogEntry,
  TodoTaskItem,
} from '../types';
import {
  getWeekDates,
  hasMeaningfulDescription,
  stripHtmlToText,
  toLocalDateKey,
} from '../utils/schedule';

function localDateOffset(daysOffset: number, hour: number, minute = 0): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + daysOffset);
  dt.setHours(hour, minute, 0, 0);
  return dt.toISOString();
}

export function createDefaultAcademicModules(): AcademicModule[] {
  return [
    {
      id: 'mod-1',
      name: 'Module 1: Core Computing & Sciences',
      targetEcs: 15,
      colorId: '9',
      subjects: [
        {
          id: 'sub-cs301',
          code: 'CS 301',
          name: 'Algorithms',
          ecs: 4,
          colorId: '9',
        },
        {
          id: 'sub-math240',
          code: 'MATH 240',
          name: 'Linear Algebra',
          ecs: 4,
          colorId: '7',
        },
        {
          id: 'sub-chem112',
          code: 'CHEM 112',
          name: 'Organic Chemistry',
          ecs: 3,
          colorId: '2',
        },
        {
          id: 'sub-eng105',
          code: 'ENG 105',
          name: 'Technical Comm',
          ecs: 2,
          colorId: '3',
        },
        {
          id: 'sub-bio202',
          code: 'BIO 202',
          name: 'Cell Biology',
          ecs: 2,
          colorId: '10',
        },
      ],
    },
  ];
}

export function createPreviewCalendarEvents(): CalendarEventItem[] {
  return [
    {
      id: 'preview-ev-1',
      title: 'CS 301: Algorithms Lecture',
      start: localDateOffset(0, 10, 0),
      end: localDateOffset(0, 11, 15),
      isAllDay: false,
      location: 'Engineering Hall 204',
      colorId: '9',
      recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE',
      recurrenceSummary: 'Repeats weekly · Mon/Wed',
      source: 'preview',
    },
    {
      id: 'preview-ev-2',
      title: 'CHEM 112: Organic Chemistry Lab',
      start: localDateOffset(0, 14, 0),
      end: localDateOffset(0, 16, 30),
      isAllDay: false,
      location: 'Science Bldg 112',
      colorId: '2',
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
      recurrenceSummary: 'Repeats weekly',
      source: 'preview',
    },
    {
      id: 'preview-ev-3',
      title: 'Campus Gym Conditioning',
      start: localDateOffset(1, 7, 30),
      end: localDateOffset(1, 8, 30),
      isAllDay: false,
      location: 'Student Rec Center',
      colorId: '8',
      recurrenceRule: 'RRULE:FREQ=DAILY',
      recurrenceSummary: 'Repeats daily',
      source: 'preview',
    },
    {
      id: 'preview-ev-5',
      title: 'Pick up renewed student transit pass',
      start: localDateOffset(0, 9, 0),
      end: localDateOffset(0, 9, 0),
      isAllDay: false,
      isReminder: true,
      description: 'Student union desk before 4 PM',
      colorId: '8',
      linkedTaskId: 'preview-task-1',
      source: 'preview',
    },
  ];
}

export function createPreviewTasks(): TodoTaskItem[] {
  return [
    {
      id: 'preview-task-1',
      title: 'Pick up renewed student transit pass',
      notes: 'Student union desk before 4 PM',
      due: localDateOffset(0, 9, 0),
      completed: false,
      category: 'daily_life',
      calendarEventId: 'preview-ev-5',
      source: 'preview',
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'preview-task-2',
      title: 'Buy coffee beans, oats, and laundry pods',
      completed: false,
      category: 'daily_life',
      source: 'preview',
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'preview-task-3',
      title: 'Pay monthly dorm utilities share',
      completed: true,
      completedAt: localDateOffset(-1, 18, 0),
      category: 'daily_life',
      source: 'preview',
      updatedAt: localDateOffset(-1, 18, 0),
    },
    {
      id: 'preview-task-4',
      title: 'CS 301: Review Lecture 7 dynamic programming slides',
      due: localDateOffset(1, 23, 59),
      completed: false,
      category: 'study_uni',
      workType: 'study',
      subjectId: 'sub-cs301',
      source: 'preview',
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'preview-task-5',
      title: 'MATH 240: Practice Problem Set 6 (eigenvalues & SVD)',
      notes: 'Focus on eigenvalues & SVD proofs',
      due: localDateOffset(2, 23, 59),
      completed: false,
      category: 'study_uni',
      workType: 'study',
      subjectId: 'sub-math240',
      source: 'preview',
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'preview-task-6',
      title: 'MATH 240: Study for Midterm Exam',
      due: localDateOffset(3, 10, 0),
      completed: false,
      category: 'study_uni',
      workType: 'study',
      subjectId: 'sub-math240',
      source: 'preview',
      updatedAt: new Date().toISOString(),
    },
  ];
}

export function createPreviewCanvasAssignments(): CanvasAssignmentItem[] {
  const rawDesc1 = `<p>Write a <strong>3-page empirical benchmark report</strong> comparing Dijkstra's algorithm with binary heaps vs. Fibonacci heaps on sparse and dense random graphs.</p><ul><li>Include runtime plots for n = 1,000 to 50,000 nodes.</li><li>Submit a single PDF along with your Python or C++ source archive.</li><li>No late submissions accepted without prior approval.</li></ul>`;
  const rawDesc2 = '';
  const rawDesc3 = `<p>Read Chapter 9 (Titration Curves &amp; Buffer Capacity) before Friday's lab session. Complete the 5 pre-lab safety and stoichiometry questions in Canvas and bring your printed data sheet.</p>`;
  const rawDesc4 = `<p><br></p>`;

  const items: Array<{
    id: string;
    courseId: string;
    courseName: string;
    courseCode: string;
    title: string;
    dueAt: string | null;
    pointsPossible: number | null;
    rawDescription: string;
  }> = [
    {
      id: 'preview-canvas-1',
      courseId: 'cs301',
      courseName: 'Data Structures & Algorithms',
      courseCode: 'CS 301',
      title: 'Lab 4: Shortest-Path Heap Benchmarks',
      dueAt: localDateOffset(1, 23, 59),
      pointsPossible: 100,
      rawDescription: rawDesc1,
    },
    {
      id: 'preview-canvas-2',
      courseId: 'math240',
      courseName: 'Linear Algebra',
      courseCode: 'MATH 240',
      title: 'Weekly Quiz 8: Orthogonality',
      dueAt: localDateOffset(2, 17, 0),
      pointsPossible: 25,
      rawDescription: rawDesc2,
    },
    {
      id: 'preview-canvas-3',
      courseId: 'chem112',
      courseName: 'General Chemistry II',
      courseCode: 'CHEM 112',
      title: 'Pre-Lab 6: Buffer Titration Prep',
      dueAt: localDateOffset(3, 8, 30),
      pointsPossible: 30,
      rawDescription: rawDesc3,
    },
    {
      id: 'preview-canvas-4',
      courseId: 'eng105',
      courseName: 'Technical Communication',
      courseCode: 'ENG 105',
      title: 'Peer Review Draft Upload',
      dueAt: localDateOffset(5, 23, 59),
      pointsPossible: 15,
      rawDescription: rawDesc4,
    },
  ];

  return items.map((item) => ({
    ...item,
    plainDescription: stripHtmlToText(item.rawDescription),
    hasDescription: hasMeaningfulDescription(item.rawDescription),
    source: 'preview',
  }));
}

export function createPreviewExams(): ExamItem[] {
  return [
    {
      id: 'preview-exam-past-1',
      courseCode: 'ENG 105',
      courseName: 'Technical Comm',
      title: 'Technical Writing Diagnostic Exam',
      dateTime: localDateOffset(-2, 9, 30),
      location: 'Humanities 108',
      isRetake: false,
      subjectId: 'sub-eng105',
      source: 'preview',
    },
    {
      id: 'preview-exam-1',
      courseCode: 'MATH 240',
      courseName: 'Linear Algebra',
      title: 'Midterm Exam: Eigenvalues & SVD',
      dateTime: localDateOffset(3, 10, 0),
      location: 'Exam Hall B',
      isRetake: false,
      subjectId: 'sub-math240',
      source: 'preview',
    },
    {
      id: 'preview-exam-2',
      courseCode: 'CS 301',
      courseName: 'Algorithms',
      title: 'Algorithms Written Exam',
      dateTime: localDateOffset(8, 13, 30),
      location: 'Sports Hall 2',
      isRetake: false,
      subjectId: 'sub-cs301',
      source: 'preview',
    },
    {
      id: 'preview-exam-retake-past',
      courseCode: 'BIO 202',
      courseName: 'Cell Biology',
      title: 'Cell Biology Practical Resit',
      dateTime: localDateOffset(-3, 14, 0),
      location: 'Bio Lab 201',
      isRetake: true,
      subjectId: 'sub-bio202',
      source: 'preview',
    },
    {
      id: 'preview-exam-retake-1',
      courseCode: 'CHEM 112',
      courseName: 'Organic Chemistry',
      title: 'Reaction Mechanisms Retake Exam',
      dateTime: localDateOffset(6, 14, 0),
      location: 'Science Bldg 102',
      isRetake: true,
      subjectId: 'sub-chem112',
      source: 'preview',
    },
  ];
}

/**
 * Seeds sample mindset entries for earlier days of the current week
 * only on first visit, leaving today ready for the user's own check-in.
 */
export function createPreviewMindsetLogs(now: Date = new Date()): MindsetLogEntry[] {
  const weekDates = getWeekDates(now);
  const todayKey = toLocalDateKey(now);
  const presets = [
    { energy: 6, focus: 5, motivation: 5 },
    { energy: 4, focus: 6, motivation: 7 },
    { energy: 6, focus: 4, motivation: 7 },
    { energy: 8, focus: 6, motivation: 5 },
    { energy: 5, focus: 8, motivation: 4 },
    { energy: 8, focus: 5, motivation: 9 },
  ];

  const entries: MindsetLogEntry[] = [];
  for (let i = 0; i < weekDates.length; i += 1) {
    const key = toLocalDateKey(weekDates[i]);
    if (key >= todayKey) break;
    const p = presets[i % presets.length];
    entries.push({
      date: key,
      energy: p.energy,
      focus: p.focus,
      motivation: p.motivation,
      updatedAt: now.toISOString(),
    });
  }
  return entries;
}

/**
 * Default weekly habits matching the user's schedule (0=Sun .. 6=Sat).
 */
export function createDefaultHabits(): HabitItem[] {
  return [
    { id: 'habit-routine', name: 'Morning / Night routine', days: [0, 1, 2, 3, 4, 5, 6] },
    { id: 'habit-study', name: 'University study', days: [0, 1, 2, 3, 4, 5] },
    { id: 'habit-eat', name: 'Eat healthy', days: [0, 1, 2, 3, 4, 5, 6] },
    { id: 'habit-gym', name: 'Gym / workout', days: [6] },
    { id: 'habit-trash', name: 'Throw out trash', days: [2, 5] },
    { id: 'habit-clean', name: 'Clean bedroom', days: [6] },
    { id: 'habit-laundry', name: 'Wash clothes', days: [6] },
    { id: 'habit-family', name: 'Communicate family', days: [6] },
    { id: 'habit-mealprep', name: 'Meal prep', days: [2, 6] },
    { id: 'habit-groceries', name: 'Groceries', days: [5] },
    { id: 'habit-languages', name: 'Arabic + Dutch', days: [3] },
    { id: 'habit-sleep', name: '7-8H+ of sleep', days: [0, 1, 2, 3, 4, 5, 6] },
  ];
}

