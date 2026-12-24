import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarPlus,
  Check,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  AcademicModule,
  CanvasAssignmentItem,
  ExamItem,
  TaskHistoryEntry,
  TodoTaskItem,
} from '../types';
import {
  formatDueStatus,
  formatExamDateTime,
  formatExamDaysLeft,
  formatSubjectDisplayLabel,
  getSubjectWorkHex,
  isAssignmentVisibleInUpcoming,
  isExamPassed,
  matchSubjectInModules,
  resolveAssignmentCompletion,
  sortExamsByDate,
} from '../utils/schedule';

interface CanvasAssignmentsProps {
  assignments: CanvasAssignmentItem[];
  exams: ExamItem[];
  modules: AcademicModule[];
  tasks?: TodoTaskItem[];
  taskHistory?: TaskHistoryEntry[];
  hasCustomPasted: boolean;
  compact?: boolean;
  embedded?: boolean;
  readOnly?: boolean;
  showImportButton?: boolean;
  onOpenImportPage: () => void;
  onScheduleStudyBlock: (assignment: CanvasAssignmentItem) => void;
  onScheduleExamPrepBlock: (exam: ExamItem) => void;
  onAddManualAssignment: (input: {
    courseCode: string;
    courseName: string;
    title: string;
    dueAt: string | null;
    description: string;
  }) => void;
  onToggleAssignmentSubmitted: (assignmentId: string) => void;
  onUpdateAssignmentNote: (assignmentId: string, note: string) => void;
  onDeleteAssignment: (assignmentId: string) => void;
  onAddManualExam: (exam: Omit<ExamItem, 'id' | 'source'>) => void;
  onDeleteExam: (examId: string) => void;
}

type CanvasPanelTab = 'assignments' | 'exams';
type ExamFilterTab = 'normal' | 'retakes';

export function CanvasAssignments({
  assignments,
  exams,
  modules,
  tasks = [],
  taskHistory = [],
  compact = false,
  embedded = false,
  readOnly = false,
  showImportButton = true,
  onOpenImportPage,
  onScheduleStudyBlock,
  onScheduleExamPrepBlock,
  onAddManualAssignment,
  onToggleAssignmentSubmitted,
  onUpdateAssignmentNote,
  onDeleteAssignment,
  onAddManualExam,
  onDeleteExam,
}: CanvasAssignmentsProps) {
  const [activeTab, setActiveTab] = useState<CanvasPanelTab>('assignments');
  const [examFilter, setExamFilter] = useState<ExamFilterTab>('normal');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [justCompletedId, setJustCompletedId] = useState<string | null>(null);
  const popTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (popTimerRef.current !== null) {
        window.clearTimeout(popTimerRef.current);
      }
    };
  }, []);

  const handleToggleWithFeedback = (
    item: CanvasAssignmentItem,
    isCurrentlyCompleted: boolean
  ) => {
    if (!isCurrentlyCompleted) {
      if (popTimerRef.current !== null) {
        window.clearTimeout(popTimerRef.current);
      }
      setJustCompletedId(item.id);
      popTimerRef.current = window.setTimeout(() => {
        setJustCompletedId((cur) => (cur === item.id ? null : cur));
        popTimerRef.current = null;
      }, 380);
    }
    onToggleAssignmentSubmitted(item.id);
  };

  // Manual add assignment state
  const [isAddingAssignment, setIsAddingAssignment] = useState(false);
  const [newAssignCourse, setNewAssignCourse] = useState('');
  const [newAssignTitle, setNewAssignTitle] = useState('');
  const [newAssignDue, setNewAssignDue] = useState('');
  const [newAssignDesc, setNewAssignDesc] = useState('');

  // Manual add exam state
  const [isAddingExam, setIsAddingExam] = useState(false);
  const [newExamCourse, setNewExamCourse] = useState('');
  const [newExamTitle, setNewExamTitle] = useState('');
  const [newExamDateTime, setNewExamDateTime] = useState('');
  const [newExamLocation, setNewExamLocation] = useState('');
  const [newExamRetake, setNewExamRetake] = useState(false);

  const toggleExpand = (item: CanvasAssignmentItem) => {
    setExpandedIds((prev) => {
      const nextOpen = !prev[item.id];
      if (nextOpen) {
        setNoteDrafts((drafts) =>
          drafts[item.id] === undefined
            ? { ...drafts, [item.id]: item.personalNote ?? '' }
            : drafts
        );
      }
      return { ...prev, [item.id]: nextOpen };
    });
  };

  const commitNote = (assignmentId: string) => {
    const val = noteDrafts[assignmentId];
    if (val === undefined) return;
    onUpdateAssignmentNote(assignmentId, val.trim());
  };

  const { pendingAssignments, finishedAssignments, overviewAssignments } = useMemo(() => {
    const pending: CanvasAssignmentItem[] = [];
    const finished: Array<{
      item: CanvasAssignmentItem;
      statusLabel: 'Submitted' | 'Submitted late';
    }> = [];
    const overview: Array<{
      item: CanvasAssignmentItem;
      isCompleted: boolean;
      statusLabel?: 'Submitted' | 'Submitted late';
    }> = [];
    const now = new Date();

    for (const item of assignments) {
      const completion = resolveAssignmentCompletion(item, tasks, taskHistory);
      if (completion.isCompleted) {
        const label = completion.statusLabel ?? 'Submitted';
        finished.push({ item, statusLabel: label });
        if (isAssignmentVisibleInUpcoming(completion, now)) {
          overview.push({ item, isCompleted: true, statusLabel: label });
        }
      } else {
        pending.push(item);
        overview.push({ item, isCompleted: false });
      }
    }
    return {
      pendingAssignments: pending,
      finishedAssignments: finished,
      overviewAssignments: overview,
    };
  }, [assignments, tasks, taskHistory]);

  const groupedOverview = useMemo(() => {
    const nowMs = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const overdue: typeof overviewAssignments = [];
    const thisWeek: typeof overviewAssignments = [];
    const later: typeof overviewAssignments = [];
    const submitted: typeof overviewAssignments = [];

    for (const entry of overviewAssignments) {
      if (entry.isCompleted) {
        submitted.push(entry);
        continue;
      }
      const dueMs = entry.item.dueAt ? new Date(entry.item.dueAt).getTime() : NaN;
      if (!Number.isNaN(dueMs) && dueMs < nowMs) {
        overdue.push(entry);
      } else if (!Number.isNaN(dueMs) && dueMs - nowMs <= sevenDaysMs) {
        thisWeek.push(entry);
      } else {
        later.push(entry);
      }
    }

    const groups: Array<{
      id: 'overdue' | 'week' | 'later' | 'submitted';
      label: string;
      toneClass: string;
      entries: typeof overviewAssignments;
    }> = [];
    if (overdue.length > 0) {
      groups.push({
        id: 'overdue',
        label: 'Overdue',
        toneClass: 'text-[#B91C1C] dark:text-[#F87171]',
        entries: overdue,
      });
    }
    if (thisWeek.length > 0) {
      groups.push({
        id: 'week',
        label: 'This week',
        toneClass: 'text-[#71717A] dark:text-[#A1A1AA]',
        entries: thisWeek,
      });
    }
    if (later.length > 0) {
      groups.push({
        id: 'later',
        label: 'Later',
        toneClass: 'text-[#71717A] dark:text-[#A1A1AA]',
        entries: later,
      });
    }
    if (submitted.length > 0) {
      groups.push({
        id: 'submitted',
        label: 'Submitted',
        toneClass: 'text-[#1E6F4A] dark:text-[#6EE7B7]',
        entries: submitted,
      });
    }
    return groups;
  }, [overviewAssignments]);

  const moduleSubjects = useMemo(
    () => modules.flatMap((m) => m.subjects),
    [modules]
  );

  const normalExamsCount = useMemo(
    () => exams.filter((e) => !e.isRetake).length,
    [exams]
  );
  const retakeExamsCount = useMemo(
    () => exams.filter((e) => e.isRetake).length,
    [exams]
  );

  const visibleExams = useMemo(
    () =>
      sortExamsByDate(
        exams.filter((e) => (examFilter === 'retakes' ? e.isRetake : !e.isRetake))
      ),
    [exams, examFilter]
  );

  const handleCreateManualAssignment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAssignTitle.trim()) return;
    const rawInput = newAssignCourse.trim() || 'COURSE';
    const rawLower = rawInput.toLowerCase();
    const matchedSub = moduleSubjects.find(
      (s) =>
        s.code.trim().toLowerCase() === rawLower ||
        s.name.trim().toLowerCase() === rawLower
    );
    onAddManualAssignment({
      courseCode: matchedSub ? matchedSub.code : rawInput.toUpperCase(),
      courseName: matchedSub ? matchedSub.name : rawInput,
      title: newAssignTitle.trim(),
      dueAt: newAssignDue ? `${newAssignDue}:00`.slice(0, 19) : null,
      description: newAssignDesc.trim(),
    });
    setNewAssignCourse('');
    setNewAssignTitle('');
    setNewAssignDue('');
    setNewAssignDesc('');
    setIsAddingAssignment(false);
  };

  const handleCreateManualExam = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newExamTitle.trim()) return;
    const code = (newExamCourse.trim() || 'EXAM').toUpperCase();
    onAddManualExam({
      courseCode: code,
      courseName: code,
      title: newExamTitle.trim(),
      dateTime: newExamDateTime,
      location: newExamLocation.trim() || undefined,
      isRetake: newExamRetake,
    });
    setExamFilter(newExamRetake ? 'retakes' : 'normal');
    setNewExamCourse('');
    setNewExamTitle('');
    setNewExamDateTime('');
    setNewExamLocation('');
    setNewExamRetake(false);
    setIsAddingExam(false);
  };

  return (
    <section
      aria-label="Canvas Assignments and Upcoming Exams"
      className={
        embedded
          ? 'p-4 flex flex-col gap-2.5'
          : 'bg-white dark:bg-[#13161E] border border-[#E5E5E3] dark:border-[#232734] rounded-xl p-4 sm:p-5 flex flex-col gap-3.5'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] whitespace-nowrap">
          Upcoming
        </h2>

        <div className="flex items-center gap-2 shrink-0">
          <div
            role="tablist"
            aria-label="Canvas panel sections"
            className="inline-flex items-center gap-0.5 p-0.5 bg-[#F4F4F3] dark:bg-[#1B1F2A] rounded-lg"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'assignments'}
              onClick={() => setActiveTab('assignments')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'assignments'
                  ? 'bg-white dark:bg-[#252A37] text-[#18181B] dark:text-[#F4F4F5] shadow-2xs'
                  : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
              }`}
            >
              Assignments ({readOnly ? pendingAssignments.length : assignments.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'exams'}
              onClick={() => setActiveTab('exams')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'exams'
                  ? 'bg-white dark:bg-[#252A37] text-[#18181B] dark:text-[#F4F4F5] shadow-2xs'
                  : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
              }`}
            >
              Exams ({exams.length})
            </button>
          </div>

          {showImportButton && (
            <button
              type="button"
              onClick={onOpenImportPage}
              className="h-7 px-2 text-xs font-medium text-[#3F5E78] dark:text-[#8FB4D4] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {readOnly ? 'Canvas' : 'Import'}
            </button>
          )}
        </div>
      </div>

      {activeTab === 'assignments' ? (
        <div key="tab-assignments" className="cadence-fade-in flex flex-col gap-2.5">
          {!readOnly && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] tabular-nums">
                {pendingAssignments.length} open · {finishedAssignments.length} finished
              </span>
              <button
                type="button"
                onClick={() => setIsAddingAssignment((v) => !v)}
                aria-label={isAddingAssignment ? 'Cancel adding assignment' : 'Add assignment'}
                data-testid="toggle-add-assignment-btn"
                className="h-7 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] rounded-md transition-all duration-150 active:scale-95 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className={`w-3.5 h-3.5 transition-transform duration-200 ${isAddingAssignment ? 'rotate-45' : ''}`} />
                <span>{isAddingAssignment ? 'Cancel' : 'Add'}</span>
              </button>
            </div>
          )}

          {!readOnly && isAddingAssignment && (
            <form
              onSubmit={handleCreateManualAssignment}
              data-testid="manual-assignment-form"
              className="cadence-panel-in p-3 rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2A2F3D] space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  list="cadence-module-subjects"
                  value={newAssignCourse}
                  onChange={(e) => setNewAssignCourse(e.target.value)}
                  placeholder="Subject"
                  aria-label="Assignment subject code"
                  className="sm:col-span-1 h-10 sm:h-8 px-2.5 text-[16px] sm:text-xs text-[#18181B] dark:text-[#F4F4F5] bg-white dark:bg-[#13161E] border border-[#D4D4D8] dark:border-[#2C3140] rounded-md focus:outline-none focus:border-[#3F5E78]"
                />
                <datalist id="cadence-module-subjects">
                  {moduleSubjects.map((sub) => {
                    const label = formatSubjectDisplayLabel(sub);
                    return (
                      <option key={sub.id} value={label.primary}>
                        {label.secondary}
                      </option>
                    );
                  })}
                </datalist>
                <input
                  type="text"
                  required
                  value={newAssignTitle}
                  onChange={(e) => setNewAssignTitle(e.target.value)}
                  placeholder="Assignment title"
                  aria-label="Assignment title"
                  className="sm:col-span-2 h-10 sm:h-8 px-2.5 text-[16px] sm:text-xs text-[#18181B] dark:text-[#F4F4F5] bg-white dark:bg-[#13161E] border border-[#D4D4D8] dark:border-[#2C3140] rounded-md focus:outline-none focus:border-[#3F5E78]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="datetime-local"
                  value={newAssignDue}
                  onChange={(e) => setNewAssignDue(e.target.value)}
                  aria-label="Assignment due date and time"
                  className="h-10 sm:h-8 px-2.5 text-[16px] sm:text-xs font-mono text-[#18181B] dark:text-[#F4F4F5] bg-white dark:bg-[#13161E] border border-[#D4D4D8] dark:border-[#2C3140] rounded-md focus:outline-none focus:border-[#3F5E78]"
                />
                <input
                  type="text"
                  value={newAssignDesc}
                  onChange={(e) => setNewAssignDesc(e.target.value)}
                  placeholder="Details or note (optional)"
                  aria-label="Assignment details"
                  className="h-10 sm:h-8 px-2.5 text-[16px] sm:text-xs text-[#18181B] dark:text-[#F4F4F5] bg-white dark:bg-[#13161E] border border-[#D4D4D8] dark:border-[#2C3140] rounded-md focus:outline-none focus:border-[#3F5E78]"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="h-10 sm:h-8 px-4 sm:px-3 text-xs font-medium text-white bg-[#18181B] dark:bg-[#3F5E78] rounded-md hover:bg-[#27272A] dark:hover:bg-[#4B6E8C] cursor-pointer"
                >
                  Save
                </button>
              </div>
            </form>
          )}

          {(readOnly ? overviewAssignments.length === 0 : assignments.length === 0) ? (
            <div className="py-5 text-center border-t border-[#F0F0EE] dark:border-[#20242F]">
              <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                {readOnly && finishedAssignments.length > 0
                  ? 'All caught up.'
                  : 'No assignments yet.'}
              </p>
              {showImportButton && !readOnly && (
                <button
                  type="button"
                  onClick={onOpenImportPage}
                  className="mt-2.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#18181B] dark:bg-[#3F5E78] rounded-lg hover:bg-[#27272A] dark:hover:bg-[#4B6E8C] transition-colors cursor-pointer"
                >
                  Import JSON
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {readOnly ? (
                <div className="space-y-3" data-testid="canvas-assignment-list">
                  {groupedOverview.map((group) => {
                    const showHeader =
                      groupedOverview.length > 1 ||
                      group.id === 'overdue' ||
                      group.id === 'submitted';

                    return (
                      <div key={group.id} data-testid={`upcoming-group-${group.id}`}>
                        {showHeader && (
                          <div
                            className={`flex items-center justify-between text-[11px] font-medium pb-1 border-b border-[#F0F0EE] dark:border-[#20242F] ${group.toneClass}`}
                          >
                            <span>{group.label}</span>
                            <span className="tabular-nums opacity-80">
                              {group.entries.length}
                            </span>
                          </div>
                        )}

                        <ul className="divide-y divide-[#F4F4F2] dark:divide-[#1B1F2A]">
                          {group.entries.map(({ item, isCompleted, statusLabel }) => {
                            const due = formatDueStatus(item.dueAt);
                            const isLate = statusLabel === 'Submitted late';
                            const showPop = justCompletedId === item.id && isCompleted;
                            const matched = matchSubjectInModules(
                              `${item.courseCode} ${item.courseName} ${item.title}`,
                              modules
                            );
                            const swatchHex = getSubjectWorkHex(
                              'assignment',
                              matched?.subject,
                              matched?.module
                            );
                            const subjectLabel = formatSubjectDisplayLabel({
                              code: item.courseCode,
                              name: item.courseName,
                            }).primary;
                            const compactDueLabel =
                              due.urgency === 'overdue' && showHeader && group.id === 'overdue'
                                ? due.label.replace(/^Overdue\s*·\s*/i, '')
                                : due.label;

                            return (
                              <li
                                key={item.id}
                                data-testid={`upcoming-assignment-${item.id}`}
                                data-completed={isCompleted ? 'true' : 'false'}
                                data-approaching={
                                  group.id === 'overdue' || group.id === 'week' ? 'true' : 'false'
                                }
                                className={`group flex items-start gap-2.5 py-2 first:pt-1.5 last:pb-0 rounded-md transition-opacity duration-200 motion-reduce:transition-none ${
                                  showPop ? 'cadence-row-flash' : ''
                                } ${
                                  isCompleted
                                    ? 'opacity-65'
                                    : group.id === 'later'
                                    ? 'opacity-80 hover:opacity-100'
                                    : 'opacity-100'
                                }`}
                              >
                                <button
                                  type="button"
                                  role="checkbox"
                                  aria-checked={isCompleted}
                                  data-testid={`assignment-check-${item.id}`}
                                  onClick={() => handleToggleWithFeedback(item, isCompleted)}
                                  aria-label={`Mark "${item.title}" ${
                                    isCompleted ? 'not submitted' : 'as submitted'
                                  }`}
                                  style={
                                    isCompleted
                                      ? { backgroundColor: swatchHex, borderColor: swatchHex }
                                      : { borderColor: swatchHex }
                                  }
                                  className={`group/check relative inline-flex items-center justify-center w-[17px] h-[17px] rounded-full border-[1.5px] shrink-0 mt-0.5 transition-all duration-150 active:scale-90 focus-visible:outline-2 focus-visible:outline-[#3F5E78] focus-visible:outline-offset-2 cursor-pointer ${
                                    isCompleted
                                      ? 'text-white'
                                      : 'bg-white dark:bg-[#191D26] hover:scale-105'
                                  }`}
                                >
                                  {showPop && (
                                    <span
                                      aria-hidden="true"
                                      style={{ borderColor: swatchHex }}
                                      className="cadence-check-ring pointer-events-none absolute inset-0 rounded-full border-2"
                                    />
                                  )}
                                  <Check
                                    aria-hidden="true"
                                    strokeWidth={3}
                                    className={`w-2.5 h-2.5 transition-opacity duration-150 ${
                                      isCompleted
                                        ? `text-white opacity-100 ${showPop ? 'cadence-check-pop' : ''}`
                                        : 'opacity-0 group-hover/check:opacity-45'
                                    }`}
                                  />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleToggleWithFeedback(item, isCompleted)}
                                  className="min-w-0 flex-1 text-left cursor-pointer"
                                >
                                  <div className="flex items-baseline justify-between gap-2 min-w-0">
                                    <span
                                      className={`text-[13px] font-medium leading-snug truncate transition-colors ${
                                        isCompleted
                                          ? 'line-through text-[#71717A] dark:text-[#9CA3AF]'
                                          : 'text-[#18181B] dark:text-[#F4F4F5] group-hover:text-[#09090B] dark:group-hover:text-white'
                                      }`}
                                    >
                                      {item.title}
                                    </span>

                                    {isCompleted ? (
                                      <span
                                        className={`text-[11px] font-medium whitespace-nowrap shrink-0 tabular-nums ${
                                          isLate
                                            ? 'text-[#B45309] dark:text-[#FBBF24]'
                                            : 'text-[#1E6F4A] dark:text-[#6EE7B7]'
                                        }`}
                                      >
                                        {statusLabel ?? 'Submitted'}
                                      </span>
                                    ) : (
                                      <span
                                        className={`text-[11px] whitespace-nowrap shrink-0 tabular-nums ${
                                          due.urgency === 'overdue'
                                            ? 'text-[#B91C1C] dark:text-[#F87171] font-medium'
                                            : 'text-[#71717A] dark:text-[#A1A1AA]'
                                        }`}
                                      >
                                        {compactDueLabel}
                                      </span>
                                    )}
                                  </div>

                                  <span className="block text-[11.5px] text-[#71717A] dark:text-[#9CA3AF] truncate mt-0.5">
                                    {subjectLabel}
                                  </span>
                                </button>

                                {!isCompleted && (
                                  <button
                                    type="button"
                                    data-testid={`upcoming-schedule-assignment-${item.id}`}
                                    onClick={() => onScheduleStudyBlock(item)}
                                    aria-label={`Schedule work session for "${item.title}"`}
                                    title="Schedule work session"
                                    className="h-7 w-7 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#A1A1AA] opacity-50 group-hover:opacity-100 focus:opacity-100 hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] transition-opacity shrink-0 cursor-pointer"
                                  >
                                    <CalendarPlus className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              ) : (
                pendingAssignments.length > 0 && (
                  <ul
                    className="divide-y divide-[#F0F0EE] dark:divide-[#20242F]"
                    data-testid="canvas-assignment-list"
                  >
                    {pendingAssignments.map((item) => {
                      const due = formatDueStatus(item.dueAt);
                      const isExpanded = Boolean(expandedIds[item.id]);
                      const matched = matchSubjectInModules(
                        `${item.courseCode} ${item.courseName} ${item.title}`,
                        modules
                      );
                      const swatchHex = getSubjectWorkHex(
                        'assignment',
                        matched?.subject,
                        matched?.module
                      );
                      const noteValue =
                        noteDrafts[item.id] !== undefined
                          ? noteDrafts[item.id]
                          : item.personalNote ?? '';

                      return (
                        <li
                          key={item.id}
                          data-testid={`upcoming-assignment-${item.id}`}
                          className={`group ${
                            compact
                              ? 'py-2 first:pt-0.5 last:pb-0'
                              : 'py-2.5 first:pt-1 last:pb-0'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1 space-y-1">
                              <button
                                type="button"
                                onClick={() => toggleExpand(item)}
                                aria-expanded={isExpanded}
                                aria-label={`${isExpanded ? 'Hide' : 'Show'} details and log for "${item.title}"`}
                                className="block max-w-full text-left text-[13px] font-medium leading-snug text-[#18181B] dark:text-[#F4F4F5] hover:text-[#3F5E78] dark:hover:text-[#8FB4D4] transition-colors cursor-pointer truncate"
                              >
                                {item.title}
                              </button>

                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                                <span
                                  aria-hidden="true"
                                  style={{ backgroundColor: swatchHex }}
                                  className="w-2 h-2 rounded-[2px] shrink-0"
                                />
                                <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
                                  {
                                    formatSubjectDisplayLabel({
                                      code: item.courseCode,
                                      name: item.courseName,
                                    }).primary
                                  }
                                </span>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={`tabular-nums ${
                                    due.urgency === 'overdue'
                                      ? 'text-[#B91C1C] dark:text-[#F87171]'
                                      : ''
                                  }`}
                                >
                                  {due.label}
                                </span>
                                {item.personalNote && !isExpanded && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="italic truncate max-w-[180px]">
                                      {item.personalNote}
                                    </span>
                                  </>
                                )}
                              </div>

                              {isExpanded && (
                                <div className="cadence-panel-in mt-1.5 space-y-2 bg-[#FAFAFA] dark:bg-[#0E1117] border border-[#E5E5E3] dark:border-[#232734] rounded-lg p-2.5">
                                  {item.hasDescription && (
                                    <p className="text-xs text-[#3F3F46] dark:text-[#D4D4D8] leading-relaxed whitespace-pre-line">
                                      {item.plainDescription}
                                    </p>
                                  )}
                                  <div className="space-y-1">
                                    <label
                                      htmlFor={`note-${item.id}`}
                                      className="block text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]"
                                    >
                                      Log note
                                    </label>
                                    <input
                                      id={`note-${item.id}`}
                                      type="text"
                                      value={noteValue}
                                      onChange={(e) =>
                                        setNoteDrafts((prev) => ({
                                          ...prev,
                                          [item.id]: e.target.value,
                                        }))
                                      }
                                      onBlur={() => commitNote(item.id)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.currentTarget.blur();
                                        }
                                      }}
                                      placeholder="Add a reminder note to recognize this later..."
                                      className="w-full h-10 sm:h-8 px-2.5 text-[16px] sm:text-xs text-[#18181B] dark:text-[#F4F4F5] placeholder:text-[#A1A1AA] dark:placeholder:text-[#71717A] bg-white dark:bg-[#13161E] border border-[#E4E4E7] dark:border-[#2C3140] rounded-md focus:outline-none focus:border-[#3F5E78]"
                                    />
                                  </div>
                                  <div className="flex items-center gap-2 pt-0.5">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleWithFeedback(item, false)}
                                      className="h-7 px-2.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-[#1E6F4A] dark:text-[#6EE7B7] bg-[#F2F7F4] dark:bg-[#172B22] border border-[#D4E6DB] dark:border-[#2B5340] rounded-md hover:opacity-90 cursor-pointer whitespace-nowrap"
                                    >
                                      <Check className="w-3 h-3" />
                                      <span>Mark submitted</span>
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleToggleWithFeedback(item, false)}
                                aria-label={`Mark "${item.title}" as submitted`}
                                title="Mark submitted"
                                className="h-7 w-7 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#A1A1AA] opacity-60 group-hover:opacity-100 focus:opacity-100 hover:text-[#1E6F4A] dark:hover:text-[#6EE7B7] hover:bg-[#F2F7F4] dark:hover:bg-[#172B22] transition-opacity shrink-0 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onScheduleStudyBlock(item)}
                                aria-label={`Schedule work block for "${item.title}"`}
                                title="Schedule work session"
                                className="h-7 w-7 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#A1A1AA] opacity-60 group-hover:opacity-100 focus:opacity-100 hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] transition-opacity shrink-0 cursor-pointer"
                              >
                                <CalendarPlus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                data-testid={`delete-assignment-${item.id}`}
                                onClick={() => onDeleteAssignment(item.id)}
                                aria-label={`Delete assignment "${item.title}"`}
                                title="Delete assignment"
                                className="h-7 w-7 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#A1A1AA] opacity-60 group-hover:opacity-100 focus:opacity-100 hover:text-[#B91C1C] dark:hover:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#7F1D1D]/30 transition-opacity shrink-0 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )
              )}

              {!readOnly && finishedAssignments.length > 0 && (
                <div
                  data-testid="finished-assignments-section"
                  className="space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] pb-1 border-b border-[#F0F0EE] dark:border-[#20242F]">
                    <span>Finished</span>
                    <span className="tabular-nums">
                      {finishedAssignments.length}
                    </span>
                  </div>
                  <ul className="divide-y divide-[#F0F0EE] dark:divide-[#20242F]">
                    {finishedAssignments.map(({ item, statusLabel }) => {
                      const isExpanded = Boolean(expandedIds[item.id]);
                      const matched = matchSubjectInModules(
                        `${item.courseCode} ${item.courseName} ${item.title}`,
                        modules
                      );
                      const swatchHex = getSubjectWorkHex(
                        'assignment',
                        matched?.subject,
                        matched?.module
                      );
                      const isLate = statusLabel === 'Submitted late';
                      const noteValue =
                        noteDrafts[item.id] !== undefined
                          ? noteDrafts[item.id]
                          : item.personalNote ?? '';

                      return (
                        <li
                          key={item.id}
                          data-testid={`finished-assignment-${item.id}`}
                          className={`group ${
                            compact
                              ? 'py-1.5 first:pt-0.5 last:pb-0'
                              : 'py-2 first:pt-1 last:pb-0'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <button
                                type="button"
                                onClick={() => (readOnly ? onOpenImportPage() : toggleExpand(item))}
                                aria-expanded={readOnly ? undefined : isExpanded}
                                className="block max-w-full text-left text-[13px] font-medium leading-snug text-[#71717A] dark:text-[#9CA3AF] line-through hover:text-[#3F3F46] dark:hover:text-[#D4D4D8] truncate cursor-pointer"
                              >
                                {item.title}
                              </button>
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                                <span
                                  aria-hidden="true"
                                  style={{ backgroundColor: swatchHex }}
                                  className="w-2 h-2 rounded-[2px] opacity-60 shrink-0"
                                />
                                <span className="font-medium text-[#52525B] dark:text-[#D4D4D8]">
                                  {
                                    formatSubjectDisplayLabel({
                                      code: item.courseCode,
                                      name: item.courseName,
                                    }).primary
                                  }
                                </span>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={`font-medium ${
                                    isLate
                                      ? 'text-[#B45309] dark:text-[#FBBF24]'
                                      : 'text-[#1E6F4A] dark:text-[#6EE7B7]'
                                  }`}
                                >
                                  {statusLabel}
                                </span>
                                {item.personalNote && !isExpanded && !readOnly && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="italic truncate max-w-[160px]">
                                      {item.personalNote}
                                    </span>
                                  </>
                                )}
                              </div>

                              {!readOnly && isExpanded && (
                                <div className="cadence-panel-in mt-1.5 space-y-2 bg-[#FAFAFA] dark:bg-[#0E1117] border border-[#E5E5E3] dark:border-[#232734] rounded-lg p-2.5">
                                  {item.hasDescription && (
                                    <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed whitespace-pre-line">
                                      {item.plainDescription}
                                    </p>
                                  )}
                                  <div className="space-y-1">
                                    <label
                                      htmlFor={`note-done-${item.id}`}
                                      className="block text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]"
                                    >
                                      Log note
                                    </label>
                                    <input
                                      id={`note-done-${item.id}`}
                                      type="text"
                                      value={noteValue}
                                      onChange={(e) =>
                                        setNoteDrafts((prev) => ({
                                          ...prev,
                                          [item.id]: e.target.value,
                                        }))
                                      }
                                      onBlur={() => commitNote(item.id)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.currentTarget.blur();
                                        }
                                      }}
                                      placeholder="Optional submission note..."
                                      className="w-full h-10 sm:h-8 px-2.5 text-[16px] sm:text-xs text-[#18181B] dark:text-[#F4F4F5] placeholder:text-[#A1A1AA] dark:placeholder:text-[#71717A] bg-white dark:bg-[#13161E] border border-[#E4E4E7] dark:border-[#2C3140] rounded-md focus:outline-none focus:border-[#3F5E78]"
                                    />
                                  </div>
                                  <div className="flex items-center gap-2 pt-0.5">
                                    <button
                                      type="button"
                                      onClick={() => onToggleAssignmentSubmitted(item.id)}
                                      className="h-7 px-2.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-[#52525B] dark:text-[#D4D4D8] bg-white dark:bg-[#1B1F2A] border border-[#E4E4E7] dark:border-[#2C3140] rounded-md hover:bg-[#F4F4F3] dark:hover:bg-[#242937] cursor-pointer whitespace-nowrap"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                      <span>Undo</span>
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>

                            {!readOnly && (
                              <div className="flex items-center gap-0.5 shrink-0">
                                {item.submitted && (
                                  <button
                                    type="button"
                                    onClick={() => onToggleAssignmentSubmitted(item.id)}
                                    aria-label={`Undo submitted status for "${item.title}"`}
                                    title="Undo submitted"
                                    className="h-7 w-7 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#A1A1AA] opacity-50 group-hover:opacity-100 focus:opacity-100 hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] transition-opacity shrink-0 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  data-testid={`delete-assignment-${item.id}`}
                                  onClick={() => onDeleteAssignment(item.id)}
                                  aria-label={`Delete assignment "${item.title}"`}
                                  title="Delete assignment"
                                  className="h-7 w-7 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#A1A1AA] opacity-50 group-hover:opacity-100 focus:opacity-100 hover:text-[#B91C1C] dark:hover:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#7F1D1D]/30 transition-opacity shrink-0 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* Upcoming Exams Tab (Normal vs Retakes + Days Left when upcoming, crossed out when done) */
        <div key="tab-exams" className="cadence-fade-in flex flex-col gap-2.5" data-testid="exams-panel">
          <div className="flex items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Exam type filter"
              className="inline-flex items-center gap-0.5 p-0.5 bg-[#F4F4F3] dark:bg-[#1B1F2A] rounded-lg"
            >
              <button
                type="button"
                role="tab"
                aria-selected={examFilter === 'normal'}
                onClick={() => setExamFilter('normal')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  examFilter === 'normal'
                    ? 'bg-white dark:bg-[#252A37] text-[#18181B] dark:text-[#F4F4F5] shadow-2xs'
                    : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                }`}
              >
                Normal ({normalExamsCount})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={examFilter === 'retakes'}
                onClick={() => setExamFilter('retakes')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  examFilter === 'retakes'
                    ? 'bg-white dark:bg-[#252A37] text-[#18181B] dark:text-[#F4F4F5] shadow-2xs'
                    : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                }`}
              >
                Retakes ({retakeExamsCount})
              </button>
            </div>

            {!readOnly && (
              <button
                type="button"
                onClick={() => {
                  setNewExamRetake(examFilter === 'retakes');
                  setIsAddingExam((v) => !v);
                }}
                aria-label={isAddingExam ? 'Cancel adding exam' : 'Add exam'}
                className="h-7 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] rounded-md transition-all duration-150 active:scale-95 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className={`w-3.5 h-3.5 transition-transform duration-200 ${isAddingExam ? 'rotate-45' : ''}`} />
                <span>{isAddingExam ? 'Cancel' : 'Add'}</span>
              </button>
            )}
          </div>

          {!readOnly && isAddingExam && (
            <form
              onSubmit={handleCreateManualExam}
              className="cadence-panel-in p-3 rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2A2F3D] space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newExamCourse}
                  onChange={(e) => setNewExamCourse(e.target.value)}
                  placeholder="Course"
                  aria-label="Exam course code"
                  className="sm:col-span-1 h-10 sm:h-8 px-2.5 text-[16px] sm:text-xs text-[#18181B] dark:text-[#F4F4F5] bg-white dark:bg-[#13161E] border border-[#D4D4D8] dark:border-[#2C3140] rounded-md focus:outline-none focus:border-[#3F5E78]"
                />
                <input
                  type="text"
                  required
                  value={newExamTitle}
                  onChange={(e) => setNewExamTitle(e.target.value)}
                  placeholder="Title"
                  aria-label="Exam title"
                  className="sm:col-span-2 h-10 sm:h-8 px-2.5 text-[16px] sm:text-xs text-[#18181B] dark:text-[#F4F4F5] bg-white dark:bg-[#13161E] border border-[#D4D4D8] dark:border-[#2C3140] rounded-md focus:outline-none focus:border-[#3F5E78]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="datetime-local"
                  required
                  value={newExamDateTime}
                  onChange={(e) => setNewExamDateTime(e.target.value)}
                  aria-label="Exam date and time"
                  className="h-10 sm:h-8 px-2.5 text-[16px] sm:text-xs font-mono text-[#18181B] dark:text-[#F4F4F5] bg-white dark:bg-[#13161E] border border-[#D4D4D8] dark:border-[#2C3140] rounded-md focus:outline-none focus:border-[#3F5E78]"
                />
                <input
                  type="text"
                  value={newExamLocation}
                  onChange={(e) => setNewExamLocation(e.target.value)}
                  placeholder="Room"
                  aria-label="Exam location"
                  className="h-10 sm:h-8 px-2.5 text-[16px] sm:text-xs text-[#18181B] dark:text-[#F4F4F5] bg-white dark:bg-[#13161E] border border-[#D4D4D8] dark:border-[#2C3140] rounded-md focus:outline-none focus:border-[#3F5E78]"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-[#3F3F46] dark:text-[#D4D4D8] cursor-pointer">
                  <span className="relative inline-flex items-center justify-center w-4 h-4 shrink-0">
                    <input
                      type="checkbox"
                      checked={newExamRetake}
                      onChange={(e) => setNewExamRetake(e.target.checked)}
                      className="peer appearance-none w-4 h-4 rounded-[5px] border border-[#C8C8CC] dark:border-[#3A4052] bg-white dark:bg-[#191D26] checked:bg-[#27272A] dark:checked:bg-[#5B7E9B] checked:border-[#27272A] dark:checked:border-[#5B7E9B] focus-visible:outline-2 focus-visible:outline-[#3F5E78] focus-visible:outline-offset-1 transition-colors cursor-pointer"
                    />
                    <Check
                      aria-hidden="true"
                      strokeWidth={3}
                      className="pointer-events-none absolute w-2.5 h-2.5 text-white opacity-0 peer-checked:opacity-100 transition-opacity"
                    />
                  </span>
                  <span>Retake</span>
                </label>
                <button
                  type="submit"
                  className="h-10 sm:h-8 px-4 sm:px-3 text-xs font-medium text-white bg-[#18181B] dark:bg-[#3F5E78] rounded-md hover:bg-[#27272A] dark:hover:bg-[#4B6E8C] cursor-pointer"
                >
                  Save
                </button>
              </div>
            </form>
          )}

          {visibleExams.length === 0 ? (
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] py-5 text-center border-t border-[#F0F0EE] dark:border-[#20242F]">
              No items listed.
            </p>
          ) : (
            <ul
              className="divide-y divide-[#F0F0EE] dark:divide-[#20242F]"
              data-testid="exams-list"
            >
              {visibleExams.map((exam) => {
                const passed = isExamPassed(exam.dateTime);
                const daysLeft = passed ? null : formatExamDaysLeft(exam.dateTime);
                const matched = matchSubjectInModules(
                  `${exam.courseCode} ${exam.courseName} ${exam.title}`,
                  modules,
                  exam.subjectId
                );
                const swatchHex = getSubjectWorkHex(
                  'test',
                  matched?.subject,
                  matched?.module
                );

                return (
                  <li
                    key={exam.id}
                    className={`group ${
                      compact ? 'py-2 first:pt-0.5 last:pb-0' : 'py-2.5 first:pt-1 last:pb-0'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <h3
                            className={`text-[13px] font-medium leading-snug truncate ${
                              passed
                                ? 'line-through text-[#71717A] dark:text-[#71717A]'
                                : 'text-[#18181B] dark:text-[#F4F4F5]'
                            }`}
                          >
                            {exam.title}
                          </h3>
                          {daysLeft && (
                            <span
                              data-testid={`exam-days-left-${exam.id}`}
                              className="text-xs font-semibold text-[#3F5E78] dark:text-[#8FB4D4] tabular-nums whitespace-nowrap shrink-0"
                            >
                              {daysLeft}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                          <span
                            aria-hidden="true"
                            style={{ backgroundColor: swatchHex }}
                            className={`w-2 h-2 rounded-[2px] shrink-0 ${passed ? 'opacity-40' : ''}`}
                          />
                          <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
                            {matched ? matched.subject.code : exam.courseCode}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {formatExamDateTime(exam.dateTime)}
                          </span>
                          {exam.location && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{exam.location}</span>
                            </>
                          )}
                        </div>
                      </div>

                      {(!passed || !readOnly) && (
                        <div className="flex items-center gap-0.5 shrink-0">
                          {!passed && (
                            <button
                              type="button"
                              data-testid={`upcoming-schedule-exam-${exam.id}`}
                              onClick={() => onScheduleExamPrepBlock(exam)}
                              aria-label={`Schedule prep block for "${exam.title}"`}
                              title="Schedule exam prep block"
                              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#A1A1AA] opacity-55 group-hover:opacity-100 focus:opacity-100 hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] transition-opacity cursor-pointer"
                            >
                              <CalendarPlus className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => onDeleteExam(exam.id)}
                              aria-label={`Delete exam "${exam.title}"`}
                              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#A1A1AA] opacity-60 group-hover:opacity-100 focus:opacity-100 hover:text-[#B91C1C] dark:hover:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#7F1D1D]/30 transition-opacity cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
