import { useEffect, useMemo, useState } from 'react';
import { Clock, X } from 'lucide-react';
import { WorkTypeIcon } from './WorkTypeIcon';
import type {
  AcademicModule,
  ChecklistCategory,
  PendingConfirmation,
  RecurrenceFrequency,
  StudyWorkType,
} from '../types';
import {
  buildRRule,
  formatWorkTypeLabel,
  GENERAL_EVENT_COLOR_ID,
  getGoogleColorHex,
  getSubjectWorkHex,
  inferEventContext,
  resolveStudyBlockColorId,
} from '../utils/schedule';

const STUDY_SYMBOL_OPTIONS: Array<{ value: StudyWorkType; label: string }> = [
  { value: 'study', label: 'Study' },
  { value: 'assignment', label: 'Work' },
];

interface ConfirmActionModalProps {
  pending: PendingConfirmation | null;
  modules?: AcademicModule[];
  isSubmitting: boolean;
  onCancel: () => void;
  onConfirm: (updated: PendingConfirmation) => void;
}

export function ConfirmActionModal({
  pending,
  modules = [],
  isSubmitting,
  onCancel,
  onConfirm,
}: ConfirmActionModalProps) {
  const [draft, setDraft] = useState<PendingConfirmation | null>(pending);
  const [categoryLocked, setCategoryLocked] = useState(false);
  const [workTypeLocked, setWorkTypeLocked] = useState(false);
  const [hasExplicitSlot, setHasExplicitSlot] = useState(false);
  const [canIncludeTask, setCanIncludeTask] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(pending);
    setValidationError(null);
    setHasExplicitSlot(
      Boolean(
        pending?.calendarDraft?.startTime && pending?.calendarDraft?.endTime
      )
    );
    setCanIncludeTask(Boolean(pending?.includeTask && pending?.taskDraft));
    const ctx = pending?.lockedContext ?? 'general';
    setCategoryLocked(
      ctx === 'assignment' ||
        ctx === 'exam_prep' ||
        ctx === 'study_task' ||
        ctx === 'daily_task' ||
        Boolean(pending?.taskDraft?.category === 'study_uni')
    );
    setWorkTypeLocked(
      ctx === 'assignment' ||
        ctx === 'exam_prep' ||
        Boolean(pending?.calendarDraft?.workType)
    );
  }, [pending]);

  const currentCategory: ChecklistCategory =
    draft?.taskDraft?.category ?? 'daily_life';

  const autoContext = useMemo(() => {
    if (!draft?.calendarDraft) return null;
    const text = `${draft.calendarDraft.title} ${draft.calendarDraft.description}`;
    return inferEventContext(
      text,
      modules,
      draft.calendarDraft.subjectId,
      categoryLocked ? currentCategory : undefined
    );
  }, [draft?.calendarDraft, modules, categoryLocked, currentCategory]);

  if (!draft) return null;

  const isCombined = draft.type === 'create_combined';
  const lockedContext = draft.lockedContext ?? 'general';
  const isAssignmentLocked = lockedContext === 'assignment';
  const isExamPrepLocked = lockedContext === 'exam_prep';
  const isStudyTaskLocked = lockedContext === 'study_task';
  const isDailyTaskLocked = lockedContext === 'daily_task';
  const isCategoryControlLocked =
    isAssignmentLocked || isExamPrepLocked || isStudyTaskLocked || isDailyTaskLocked;
  const isSymbolLocked = isAssignmentLocked || isExamPrepLocked;

  const cal = draft.calendarDraft;
  const task = draft.taskDraft;
  const currentLockedCategory: ChecklistCategory =
    isAssignmentLocked || isExamPrepLocked || isStudyTaskLocked
      ? 'study_uni'
      : isDailyTaskLocked
      ? 'daily_life'
      : currentCategory;
  const isDailyLife = currentLockedCategory === 'daily_life';
  const includeTask =
    isStudyTaskLocked || isDailyTaskLocked
      ? false
      : !isDailyLife && canIncludeTask && Boolean(task)
      ? true
      : Boolean(draft.includeTask && task);
  const includeCalendar =
    Boolean(cal) && (!isDailyLife || draft.includeCalendar !== false);
  const destinationMode: 'both' | 'task' | 'calendar' =
    includeTask && includeCalendar
      ? 'both'
      : includeTask
      ? 'task'
      : 'calendar';
  const showTimeFields = includeCalendar && (!isDailyLife || !cal?.isReminder);

  const activeWorkType: StudyWorkType = isAssignmentLocked
    ? 'assignment'
    : isExamPrepLocked
    ? 'study'
    : cal?.workType ?? autoContext?.workType ?? 'study';
  const activeColorId = !isDailyLife
    ? resolveStudyBlockColorId(
        activeWorkType,
        autoContext?.matchedSubject,
        autoContext?.matchedModule
      )
    : GENERAL_EVENT_COLOR_ID;
  const activeHeaderLabel = isDailyLife
    ? 'General'
    : autoContext?.matchedSubject
    ? `${autoContext.matchedSubject.code} · ${formatWorkTypeLabel(activeWorkType)}`
    : formatWorkTypeLabel(activeWorkType);

  const handleTitleChange = (nextTitle: string) => {
    if (!cal) return;
    setValidationError(null);
    const keepExistingSubject = isCategoryControlLocked;
    const ctx = inferEventContext(
      `${nextTitle} ${cal.description}`,
      modules,
      keepExistingSubject ? cal.subjectId : undefined,
      categoryLocked || isCategoryControlLocked ? currentLockedCategory : undefined
    );
    const nextCategory = isCategoryControlLocked
      ? currentLockedCategory
      : categoryLocked
      ? currentCategory
      : ctx.category;
    const isStudy = nextCategory === 'study_uni';
    const switchingToStudyWithoutSlot =
      isStudy && currentLockedCategory !== 'study_uni' && !hasExplicitSlot;
    const nextWorkType: StudyWorkType | undefined = isStudy
      ? isAssignmentLocked
        ? 'assignment'
        : isExamPrepLocked
        ? 'study'
        : workTypeLocked
        ? cal.workType ?? 'study'
        : ctx.workType ?? 'study'
      : undefined;
    const nextSubjectId = isStudy
      ? ctx.matchedSubject?.id ?? (keepExistingSubject ? cal.subjectId : undefined)
      : undefined;
    const nextColorId =
      isStudy && nextWorkType
        ? resolveStudyBlockColorId(
            nextWorkType,
            ctx.matchedSubject,
            ctx.matchedModule
          )
        : GENERAL_EVENT_COLOR_ID;

    setDraft({
      ...draft,
      includeCalendar: isStudy ? true : draft.includeCalendar,
      includeTask:
        isStudyTaskLocked || isDailyTaskLocked
          ? false
          : isStudy && canIncludeTask && task
          ? true
          : draft.includeTask,
      calendarDraft: {
        ...cal,
        title: nextTitle,
        date: switchingToStudyWithoutSlot && cal.isReminder ? '' : cal.date,
        startTime: switchingToStudyWithoutSlot ? '' : cal.startTime,
        endTime: switchingToStudyWithoutSlot ? '' : cal.endTime,
        workType: nextWorkType,
        subjectId: nextSubjectId,
        colorId: nextColorId,
        isReminder: isStudy ? false : cal.isReminder,
      },
      taskDraft: task
        ? {
            ...task,
            title: nextTitle,
            dueDate:
              switchingToStudyWithoutSlot && cal.isReminder ? '' : task.dueDate,
            category: nextCategory,
            workType: nextWorkType,
            subjectId: nextSubjectId,
          }
        : undefined,
    });
  };

  const handleCategoryChange = (nextCategory: ChecklistCategory) => {
    if (isCategoryControlLocked) return;
    setCategoryLocked(true);
    setValidationError(null);
    if (!cal || !task) return;
    const isStudy = nextCategory === 'study_uni';
    const ctx = inferEventContext(
      `${cal.title} ${cal.description}`,
      modules,
      undefined,
      nextCategory
    );
    const clearAutoTimingForStudy =
      isStudy && (!hasExplicitSlot || Boolean(cal.isReminder));
    const nextWorkType: StudyWorkType | undefined = isStudy
      ? (workTypeLocked ? cal.workType : undefined) ?? ctx.workType ?? 'study'
      : undefined;
    const nextColorId =
      isStudy && nextWorkType
        ? resolveStudyBlockColorId(
            nextWorkType,
            ctx.matchedSubject,
            ctx.matchedModule
          )
        : GENERAL_EVENT_COLOR_ID;

    setDraft({
      ...draft,
      includeCalendar: isStudy ? true : draft.includeCalendar,
      includeTask: isStudy && canIncludeTask && task ? true : draft.includeTask,
      calendarDraft: {
        ...cal,
        date: clearAutoTimingForStudy && cal.isReminder ? '' : cal.date,
        startTime: clearAutoTimingForStudy ? '' : cal.startTime,
        endTime: clearAutoTimingForStudy ? '' : cal.endTime,
        isReminder: isStudy ? false : true,
        workType: nextWorkType,
        subjectId: isStudy ? ctx.matchedSubject?.id : undefined,
        colorId: nextColorId,
      },
      taskDraft: {
        ...task,
        dueDate:
          clearAutoTimingForStudy && cal.isReminder ? '' : task.dueDate,
        category: nextCategory,
        workType: nextWorkType,
        subjectId: isStudy ? ctx.matchedSubject?.id : undefined,
      },
    });
  };

  const handleSymbolChange = (nextWorkType: StudyWorkType) => {
    if (!cal || isSymbolLocked) return;
    setWorkTypeLocked(true);
    setValidationError(null);
    const nextColorId = resolveStudyBlockColorId(
      nextWorkType,
      autoContext?.matchedSubject,
      autoContext?.matchedModule
    );
    setDraft({
      ...draft,
      calendarDraft: {
        ...cal,
        workType: nextWorkType,
        colorId: nextColorId,
        subjectId: autoContext?.matchedSubject?.id ?? cal.subjectId,
      },
      taskDraft: task
        ? {
            ...task,
            workType: nextWorkType,
            subjectId: autoContext?.matchedSubject?.id ?? task.subjectId,
          }
        : undefined,
    });
  };

  const handleDateChange = (nextDate: string) => {
    if (!cal) return;
    setValidationError(null);
    setDraft({
      ...draft,
      calendarDraft: { ...cal, date: nextDate },
      taskDraft: task ? { ...task, dueDate: nextDate } : undefined,
    });
  };

  const handleToggleDailyTime = (wantTime: boolean) => {
    if (!cal) return;
    setValidationError(null);
    setDraft({
      ...draft,
      calendarDraft: {
        ...cal,
        isReminder: !wantTime,
        startTime: wantTime && !cal.startTime ? '09:00' : cal.startTime,
        endTime: wantTime && !cal.endTime ? '10:00' : cal.endTime,
      },
    });
  };

  const handleDestinationChange = (mode: 'both' | 'task' | 'calendar') => {
    setValidationError(null);
    // Studying & Uni must always be scheduled on the calendar at a specific time
    if (!isDailyLife && mode === 'task') {
      return;
    }
    setDraft({
      ...draft,
      includeCalendar: isDailyLife ? mode === 'both' || mode === 'calendar' : true,
      includeTask: mode === 'both' || mode === 'task',
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isCombined || !cal) {
      onConfirm(draft);
      return;
    }

    const finalCategory: ChecklistCategory = isCategoryControlLocked
      ? currentLockedCategory
      : task?.category ?? currentCategory;
    const isStudy = finalCategory === 'study_uni';
    const finalIsReminder = isStudy ? false : Boolean(cal.isReminder);

    if (includeCalendar) {
      if (!cal.date.trim()) {
        setValidationError('Choose an exact date to schedule this on your calendar.');
        return;
      }

      if (!finalIsReminder && !cal.isAllDay) {
        if (!cal.startTime.trim() || !cal.endTime.trim()) {
          setValidationError(
            isStudy
              ? isExamPrepLocked
                ? 'Set an exact start and end time for this exam prep session.'
                : activeWorkType === 'assignment'
                ? 'Set an exact start and end time for this work session.'
                : 'Set an exact start and end time for this study session.'
              : 'Set a start and end time, or switch back to Over the day.'
          );
          return;
        }
        if (cal.endTime <= cal.startTime) {
          setValidationError('End time must be after start time.');
          return;
        }
      }
    }

    setValidationError(null);

    const ctx = inferEventContext(
      `${cal.title} ${cal.description}`,
      modules,
      cal.subjectId,
      finalCategory
    );
    const finalWorkType: StudyWorkType | undefined = isStudy
      ? isAssignmentLocked
        ? 'assignment'
        : isExamPrepLocked
        ? 'study'
        : cal.workType ?? ctx.workType ?? 'study'
      : undefined;
    const finalColorId =
      isStudy && finalWorkType
        ? resolveStudyBlockColorId(
            finalWorkType,
            ctx.matchedSubject,
            ctx.matchedModule
          )
        : GENERAL_EVENT_COLOR_ID;
    const rrule = finalIsReminder
      ? undefined
      : buildRRule(cal.recurrenceFrequency, cal.date);

    onConfirm({
      ...draft,
      includeCalendar,
      includeTask,
      calendarDraft: {
        ...cal,
        isReminder: finalIsReminder,
        workType: finalWorkType,
        subjectId: isStudy ? cal.subjectId ?? ctx.matchedSubject?.id : undefined,
        colorId: finalColorId,
        recurrenceRule: rrule,
      },
      taskDraft: task
        ? {
            ...task,
            title: cal.title,
            dueDate: includeCalendar ? task.dueDate || cal.date : task.dueDate,
            category: finalCategory,
            workType: finalWorkType,
            subjectId: isStudy ? cal.subjectId ?? ctx.matchedSubject?.id : undefined,
          }
        : undefined,
    });
  };

  const submitButtonLabel = (() => {
    if (isSubmitting) return 'Saving...';
    if (!isCombined) return draft.confirmLabel;
    if (!includeTask && includeCalendar) return 'Save to Calendar';
    if (includeTask && !includeCalendar) return 'Save to To-Do';
    return 'Save';
  })();

  const dotHex = !isDailyLife
    ? getSubjectWorkHex(
        activeWorkType,
        autoContext?.matchedSubject,
        autoContext?.matchedModule
      )
    : getGoogleColorHex(activeColorId);

  return (
    <div
      className="cadence-backdrop-in fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#18181B]/40 dark:bg-black/65 backdrop-blur-[1.5px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="cadence-sheet-in sm:cadence-modal-in w-full max-w-md max-h-[92dvh] sm:max-h-[90vh] flex flex-col bg-white dark:bg-[#13161E] border-t sm:border border-[#E5E5E3] dark:border-[#232734] rounded-t-2xl sm:rounded-xl shadow-xl overflow-hidden">
        <div aria-hidden="true" className="w-9 h-1 rounded-full bg-[#D4D4D8] dark:bg-[#2F3545] mx-auto mt-2 shrink-0 sm:hidden" />
        <div className="flex items-center justify-between px-4 sm:px-5 py-3 sm:py-3.5 border-b border-[#F0F0EE] dark:border-[#20242F] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <h2
              id="confirm-modal-title"
              className="text-base font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] truncate"
            >
              {draft.title}
            </h2>
            {cal && (
              <span
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] shrink-0"
                data-testid="auto-color-label"
              >
                {isDailyLife ? (
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full border-[1.5px] border-[#64748B] dark:border-[#94A3B8] shrink-0"
                  />
                ) : (
                  <WorkTypeIcon
                    workType={activeWorkType}
                    color={dotHex}
                    className="w-3.5 h-3.5 shrink-0"
                  />
                )}
                <span>{activeHeaderLabel}</span>
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className="h-9 w-9 sm:h-8 sm:w-8 inline-flex items-center justify-center rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="px-4 sm:px-5 pt-4 sm:pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-5 space-y-3.5 overflow-y-auto">
          {!isCombined || !cal ? (
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
              {draft.description}
            </p>
          ) : (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="cal-draft-title"
                  className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1"
                >
                  Title
                </label>
                <input
                  id="cal-draft-title"
                  type="text"
                  required
                  value={cal.title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  placeholder={
                    isAssignmentLocked
                      ? 'Work session title...'
                      : isExamPrepLocked
                      ? 'Exam prep title...'
                      : isDailyLife
                      ? 'Task or event title...'
                      : 'Task, event, or study session...'
                  }
                  className="w-full h-10 sm:h-9 px-3 text-[16px] sm:text-sm text-[#18181B] dark:text-[#F4F4F5] bg-[#FAFAFA] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg focus:outline-none focus:bg-white dark:focus:bg-[#13161E] focus:border-[#3F5E78]"
                />
              </div>

              {task && isDailyLife && !isCategoryControlLocked && (
                <div className="space-y-1">
                  <span className="block text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                    Save as
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Entry type"
                    className="grid grid-cols-3 gap-1 p-0.5 bg-[#F4F4F3] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg"
                  >
                    {(
                      [
                        { id: 'both', label: 'Both' },
                        { id: 'task', label: 'Task only' },
                        { id: 'calendar', label: 'Calendar only' },
                      ] as const
                    ).map((opt) => {
                      const selected = destinationMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`destination-mode-${opt.id}`}
                          onClick={() => handleDestinationChange(opt.id)}
                          className={`h-9 sm:h-7 px-2 text-xs sm:text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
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
                </div>
              )}

              <div
                className={`grid gap-2.5 ${
                  task && !isCategoryControlLocked ? 'grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {task && !isCategoryControlLocked && (
                  <div>
                    <label
                      htmlFor="task-draft-category"
                      className="block text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] mb-1"
                    >
                      {includeTask ? 'List' : 'Category'}
                    </label>
                    <select
                      id="task-draft-category"
                      value={task.category}
                      onChange={(e) =>
                        handleCategoryChange(e.target.value as ChecklistCategory)
                      }
                      className="w-full h-10 sm:h-8 px-2.5 sm:px-2 text-[16px] sm:text-xs text-[#18181B] dark:text-[#F4F4F5] bg-[#FAFAFA] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg focus:outline-none focus:border-[#3F5E78]"
                    >
                      <option value="daily_life">Daily Uni Life</option>
                      <option value="study_uni">Study &amp; Work</option>
                    </select>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="cal-draft-date"
                    className="block text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] mb-1"
                  >
                    {includeCalendar ? 'Date' : 'Due date (optional)'}
                  </label>
                  <input
                    id="cal-draft-date"
                    type="date"
                    required={includeCalendar}
                    value={includeCalendar ? cal.date : task?.dueDate ?? cal.date}
                    onChange={(e) => handleDateChange(e.target.value)}
                    className="w-full h-10 sm:h-8 px-2.5 sm:px-2 text-[16px] sm:text-xs font-mono text-[#18181B] dark:text-[#F4F4F5] bg-[#FAFAFA] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg focus:outline-none focus:border-[#3F5E78]"
                  />
                </div>
              </div>

              {includeCalendar && !isDailyLife && !isSymbolLocked && (
                <div className="space-y-1">
                  <span className="block text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                    Symbol
                  </span>
                  <div
                    className="grid grid-cols-2 gap-1 p-0.5 bg-[#F4F4F3] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg"
                    role="radiogroup"
                    aria-label="Study block symbol"
                  >
                    {STUDY_SYMBOL_OPTIONS.map((opt) => {
                      const selected = activeWorkType === opt.value;
                      const optHex = getSubjectWorkHex(
                        opt.value,
                        autoContext?.matchedSubject,
                        autoContext?.matchedModule
                      );
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`symbol-option-${opt.value}`}
                          onClick={() => handleSymbolChange(opt.value)}
                          className={`h-9 sm:h-7 inline-flex items-center justify-center gap-1.5 px-1.5 text-xs sm:text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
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
                </div>
              )}

              {includeCalendar && isDailyLife && (
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                    Timing
                  </span>
                  <div
                    className="inline-flex items-center bg-[#F4F4F3] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg p-0.5"
                    role="group"
                    aria-label="Daily task timing"
                  >
                    <button
                      type="button"
                      data-testid="daily-over-day-btn"
                      onClick={() => handleToggleDailyTime(false)}
                      className={`px-2.5 py-2 sm:py-1 text-xs sm:text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        cal.isReminder
                          ? 'bg-white dark:bg-[#1E222D] text-[#18181B] dark:text-[#F4F4F5] shadow-xs'
                          : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                      }`}
                    >
                      Over the day
                    </button>
                    <button
                      type="button"
                      data-testid="toggle-reminder-time-btn"
                      onClick={() => handleToggleDailyTime(true)}
                      className={`inline-flex items-center gap-1 px-2.5 py-2 sm:py-1 text-xs sm:text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        !cal.isReminder
                          ? 'bg-white dark:bg-[#1E222D] text-[#18181B] dark:text-[#F4F4F5] shadow-xs'
                          : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                      }`}
                    >
                      <Clock className="w-2.5 h-2.5" />
                      <span>Specific time</span>
                    </button>
                  </div>
                </div>
              )}

              {showTimeFields && (
                <div className="cadence-panel-in space-y-2.5 pt-1" data-testid="time-block-fields">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="cal-draft-start"
                        className="block text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] mb-1"
                      >
                        Start
                      </label>
                      <input
                        id="cal-draft-start"
                        type="time"
                        required={!cal.isAllDay}
                        disabled={cal.isAllDay}
                        value={cal.startTime}
                        onChange={(e) => {
                          setValidationError(null);
                          setDraft({
                            ...draft,
                            calendarDraft: { ...cal, startTime: e.target.value },
                          });
                        }}
                        className="w-full h-10 sm:h-8 px-2.5 sm:px-2 text-[16px] sm:text-xs font-mono text-[#18181B] dark:text-[#F4F4F5] bg-[#FAFAFA] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg focus:outline-none focus:border-[#3F5E78] disabled:opacity-50"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="cal-draft-end"
                        className="block text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] mb-1"
                      >
                        End
                      </label>
                      <input
                        id="cal-draft-end"
                        type="time"
                        required={!cal.isAllDay}
                        disabled={cal.isAllDay}
                        value={cal.endTime}
                        onChange={(e) => {
                          setValidationError(null);
                          setDraft({
                            ...draft,
                            calendarDraft: { ...cal, endTime: e.target.value },
                          });
                        }}
                        className="w-full h-10 sm:h-8 px-2.5 sm:px-2 text-[16px] sm:text-xs font-mono text-[#18181B] dark:text-[#F4F4F5] bg-[#FAFAFA] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg focus:outline-none focus:border-[#3F5E78] disabled:opacity-50"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="cal-draft-repeat"
                        className="block text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] mb-1"
                      >
                        Repeat
                      </label>
                      <select
                        id="cal-draft-repeat"
                        value={cal.recurrenceFrequency}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            calendarDraft: {
                              ...cal,
                              recurrenceFrequency: e.target.value as RecurrenceFrequency,
                            },
                          })
                        }
                        className="w-full h-10 sm:h-8 px-2.5 sm:px-2 text-[16px] sm:text-xs text-[#18181B] dark:text-[#F4F4F5] bg-[#FAFAFA] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg focus:outline-none focus:border-[#3F5E78]"
                      >
                        <option value="none">None</option>
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                        <option value="biweekly">Every 2 weeks</option>
                        <option value="monthly">Monthly</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="cal-draft-location"
                        className="block text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] mb-1"
                      >
                        Location
                      </label>
                      <input
                        id="cal-draft-location"
                        type="text"
                        value={cal.location}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            calendarDraft: { ...cal, location: e.target.value },
                          })
                        }
                        placeholder="Optional room"
                        className="w-full h-10 sm:h-8 px-2.5 text-[16px] sm:text-xs text-[#18181B] dark:text-[#F4F4F5] placeholder:text-[#A1A1AA] dark:placeholder:text-[#71717A] bg-[#FAFAFA] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg focus:outline-none focus:border-[#3F5E78]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {validationError && (
                <p
                  role="alert"
                  className="text-[11px] font-medium text-[#B91C1C] dark:text-[#FCA5A5]"
                >
                  {validationError}
                </p>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#F0F0EE] dark:border-[#20242F]">
            <button
              type="button"
              onClick={onCancel}
              disabled={isSubmitting}
              className="h-10 sm:h-9 px-4 text-xs font-medium text-[#52525B] dark:text-[#D4D4D8] bg-white dark:bg-[#1B1F2A] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg hover:bg-[#F7F7F6] dark:hover:bg-[#242937] transition-all duration-150 active:scale-[0.98] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className={`h-10 sm:h-9 px-4 text-xs font-medium rounded-lg transition-all duration-150 active:scale-[0.98] cursor-pointer disabled:opacity-50 ${
                draft.isDestructive
                  ? 'bg-[#B91C1C] hover:bg-[#991B1B] text-white'
                  : 'bg-[#18181B] dark:bg-[#3F5E78] text-white hover:bg-[#27272A] dark:hover:bg-[#4B6E8C]'
              }`}
            >
              {submitButtonLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
