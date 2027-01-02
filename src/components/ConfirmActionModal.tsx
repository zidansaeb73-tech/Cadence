import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Clock, X } from 'lucide-react';
import { WorkTypeIcon } from './WorkTypeIcon';
import type {
  AcademicModule,
  ChecklistCategory,
  PendingConfirmation,
  RecurrenceFrequency,
  StudyWorkType,
} from '../types';
import {
  buildQuickBarSubjectPlacementDraft,
  buildRRule,
  formatSubjectDisplayLabel,
  formatWorkTypeLabel,
  GENERAL_EVENT_COLOR_ID,
  getGoogleColorHex,
  getSubjectWorkHex,
  inferEventContext,
  matchSubjectInModules,
  resolveStudyBlockColorId,
  toLocalDateKey,
  type UpcomingSchedulePlacementDraft,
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
  onPlaceOnCalendar?: (draft: UpcomingSchedulePlacementDraft) => void;
}

export function ConfirmActionModal({
  pending,
  modules = [],
  isSubmitting,
  onCancel,
  onConfirm,
  onPlaceOnCalendar,
}: ConfirmActionModalProps) {
  const [draft, setDraft] = useState<PendingConfirmation | null>(pending);
  const [workTypeLocked, setWorkTypeLocked] = useState(false);
  const [subjectLocked, setSubjectLocked] = useState(false);
  const [hasExplicitSlot, setHasExplicitSlot] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const moduleSubjects = useMemo(
    () => modules.flatMap((mod) => mod.subjects),
    [modules]
  );

  useEffect(() => {
    setDraft(pending);
    setValidationError(null);
    setHasExplicitSlot(
      Boolean(
        pending?.calendarDraft?.startTime && pending?.calendarDraft?.endTime
      )
    );
    const ctx = pending?.lockedContext ?? 'general';
    setWorkTypeLocked(
      ctx === 'assignment' ||
        ctx === 'exam_prep' ||
        Boolean(pending?.calendarDraft?.workType)
    );
    setSubjectLocked(Boolean(pending?.calendarDraft?.subjectId));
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
      currentCategory
    );
  }, [draft?.calendarDraft, modules, currentCategory]);

  if (!draft) return null;

  const isCombined = draft.type === 'create_combined';
  const isMoreOptions = Boolean(draft.isMoreOptions);
  const lockedContext = draft.lockedContext ?? 'general';
  const isAssignmentLocked = lockedContext === 'assignment';
  const isExamPrepLocked = lockedContext === 'exam_prep';
  const isStudyTaskLocked = lockedContext === 'study_task';
  const isDailyTaskLocked = lockedContext === 'daily_task';
  const isCategoryControlLocked =
    isAssignmentLocked ||
    isExamPrepLocked ||
    isStudyTaskLocked ||
    isDailyTaskLocked;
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
  const canChooseNoTiming = Boolean(draft.allowNoTiming);
  const includeTask =
    isStudyTaskLocked || isDailyTaskLocked ? false : Boolean(task);
  const includeCalendar =
    isDailyLife && canChooseNoTiming
      ? draft.includeCalendar !== false
      : Boolean(cal);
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
    ? `${formatSubjectDisplayLabel(autoContext.matchedSubject).primary} · ${formatWorkTypeLabel(activeWorkType)}`
    : formatWorkTypeLabel(activeWorkType);

  const handleTitleChange = (nextTitle: string) => {
    if (!cal) return;
    setValidationError(null);
    const isStudy = !isDailyLife;
    const keepExistingSubject = isCategoryControlLocked || subjectLocked;
    const ctx = isStudy
      ? inferEventContext(
          `${nextTitle} ${cal.description}`,
          modules,
          keepExistingSubject ? cal.subjectId : undefined,
          'study_uni'
        )
      : null;
    const nextWorkType: StudyWorkType | undefined = isStudy
      ? isAssignmentLocked
        ? 'assignment'
        : isExamPrepLocked
        ? 'study'
        : workTypeLocked
        ? cal.workType ?? 'study'
        : ctx?.workType ?? 'study'
      : undefined;
    const nextSubjectId = isStudy
      ? keepExistingSubject
        ? cal.subjectId ?? ctx?.matchedSubject?.id
        : ctx?.matchedSubject?.id
      : undefined;
    const nextColorId =
      isStudy && nextWorkType
        ? resolveStudyBlockColorId(
            nextWorkType,
            ctx?.matchedSubject,
            ctx?.matchedModule
          )
        : GENERAL_EVENT_COLOR_ID;

    setDraft({
      ...draft,
      includeCalendar: draft.includeCalendar,
      includeTask:
        isStudyTaskLocked || isDailyTaskLocked ? false : Boolean(task),
      calendarDraft: {
        ...cal,
        title: nextTitle,
        workType: nextWorkType,
        subjectId: nextSubjectId,
        colorId: nextColorId,
      },
      taskDraft: task
        ? {
            ...task,
            title: nextTitle,
            category: currentLockedCategory,
            workType: nextWorkType,
            subjectId: nextSubjectId,
          }
        : undefined,
    });
  };

  const handleCategoryChange = (nextCategory: ChecklistCategory) => {
    if (isCategoryControlLocked) return;
    setSubjectLocked(false);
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
    const nextIncludeCal =
      isStudy || !canChooseNoTiming ? true : draft.includeCalendar !== false;

    setDraft({
      ...draft,
      includeCalendar: nextIncludeCal,
      includeTask: Boolean(task),
      calendarDraft: {
        ...cal,
        startTime: clearAutoTimingForStudy ? '' : cal.startTime,
        endTime: clearAutoTimingForStudy ? '' : cal.endTime,
        isReminder: isStudy ? false : !hasExplicitSlot,
        workType: nextWorkType,
        subjectId: isStudy ? ctx.matchedSubject?.id : undefined,
        colorId: nextColorId,
      },
      taskDraft: {
        ...task,
        category: nextCategory,
        workType: nextWorkType,
        subjectId: isStudy ? ctx.matchedSubject?.id : undefined,
      },
    });
  };

  const handleDailyTimingModeChange = (
    mode: 'none' | 'over_day' | 'specific_time'
  ) => {
    if (!cal) return;
    setValidationError(null);
    if (mode === 'none') {
      setDraft({
        ...draft,
        includeCalendar: false,
        includeTask: true,
        calendarDraft: {
          ...cal,
          isReminder: true,
        },
        taskDraft: task
          ? {
              ...task,
              dueDate: '',
            }
          : undefined,
      });
    } else if (mode === 'over_day') {
      const targetDate = cal.date || new Date().toISOString().slice(0, 10);
      setDraft({
        ...draft,
        includeCalendar: true,
        includeTask: true,
        calendarDraft: {
          ...cal,
          date: targetDate,
          isReminder: true,
          startTime: '',
          endTime: '',
        },
        taskDraft: task
          ? {
              ...task,
              dueDate: targetDate,
            }
          : undefined,
      });
    } else {
      const now = new Date();
      const todayKey = toLocalDateKey(now);
      const targetDate = cal.date || todayKey;
      let defaultStart = cal.startTime;
      let defaultEnd = cal.endTime;
      if (!defaultStart || !defaultEnd) {
        if (targetDate === todayKey) {
          const nowMin = now.getHours() * 60 + now.getMinutes();
          const startMin = Math.min(Math.max(6 * 60, nowMin + 1), 24 * 60 - 15);
          const endMin = Math.min(24 * 60, startMin + 60);
          const fmt = (t: number) => {
            const clamped = Math.max(0, Math.min(1439, t));
            return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
          };
          defaultStart = fmt(startMin);
          defaultEnd = fmt(endMin);
        } else {
          defaultStart = '09:00';
          defaultEnd = '10:00';
        }
      }
      setDraft({
        ...draft,
        includeCalendar: true,
        includeTask: true,
        calendarDraft: {
          ...cal,
          date: targetDate,
          isReminder: false,
          startTime: defaultStart,
          endTime: defaultEnd,
        },
        taskDraft: task
          ? {
              ...task,
              dueDate: targetDate,
            }
          : undefined,
      });
    }
  };

  const handleSymbolChange = (nextWorkType: StudyWorkType) => {
    if (!cal || isSymbolLocked) return;
    setWorkTypeLocked(true);
    setValidationError(null);
    const preservedSubjectId = subjectLocked
      ? cal.subjectId
      : cal.subjectId ?? autoContext?.matchedSubject?.id;
    const matchedSubjectInfo = preservedSubjectId
      ? matchSubjectInModules(`${cal.title} ${cal.description}`, modules, preservedSubjectId)
      : null;
    const nextColorId = resolveStudyBlockColorId(
      nextWorkType,
      matchedSubjectInfo?.subject ?? autoContext?.matchedSubject,
      matchedSubjectInfo?.module ?? autoContext?.matchedModule
    );
    setDraft({
      ...draft,
      calendarDraft: {
        ...cal,
        workType: nextWorkType,
        colorId: nextColorId,
        subjectId: matchedSubjectInfo?.subject.id ?? preservedSubjectId,
      },
      taskDraft: task
        ? {
            ...task,
            workType: nextWorkType,
            subjectId: matchedSubjectInfo?.subject.id ?? preservedSubjectId ?? task.subjectId,
          }
        : undefined,
    });
  };

  const handleSubjectChange = (nextSubjectIdRaw: string) => {
    if (!cal || isSymbolLocked) return;
    setValidationError(null);
    const explicitId = nextSubjectIdRaw || undefined;
    setSubjectLocked(Boolean(explicitId));
    const matched = explicitId
      ? matchSubjectInModules(`${cal.title} ${cal.description}`, modules, explicitId)
      : null;
    const auto = !explicitId
      ? inferEventContext(`${cal.title} ${cal.description}`, modules, undefined, 'study_uni')
      : null;
    const resolvedSubject = matched?.subject ?? auto?.matchedSubject;
    const resolvedModule = matched?.module ?? auto?.matchedModule;
    const nextColorId = resolveStudyBlockColorId(
      activeWorkType,
      resolvedSubject,
      resolvedModule
    );
    setDraft({
      ...draft,
      calendarDraft: {
        ...cal,
        subjectId: resolvedSubject?.id,
        colorId: nextColorId,
      },
      taskDraft: task
        ? {
            ...task,
            subjectId: resolvedSubject?.id,
          }
        : undefined,
    });
  };

  const handleDragOnCalendar = () => {
    if (!cal || !onPlaceOnCalendar) return;
    const cleanTitle = cal.title.trim();
    const placementWorkType: 'study' | 'assignment' | undefined = isDailyLife
      ? undefined
      : activeWorkType === 'assignment'
      ? 'assignment'
      : 'study';
    const placement = buildQuickBarSubjectPlacementDraft(cleanTitle, modules, {
      category: currentLockedCategory,
      workType: placementWorkType,
      subjectId: isDailyLife
        ? undefined
        : cal.subjectId ?? autoContext?.matchedSubject?.id,
      linkedTaskId: cal.linkedTaskId,
      description: cal.description,
      notes: task?.notes ?? '',
      dueDate: task?.dueDate ?? cal.date,
      location: cal.location,
      includeTask: isStudyTaskLocked || isDailyTaskLocked ? false : includeTask,
      lockedContext: isAssignmentLocked
        ? 'assignment'
        : isExamPrepLocked
        ? 'exam_prep'
        : isStudyTaskLocked
        ? 'study_task'
        : isDailyTaskLocked
        ? 'daily_task'
        : 'general',
    });
    onPlaceOnCalendar({
      ...placement,
      rescheduleEventId: draft.rescheduleEventId,
      rescheduleTaskId: draft.rescheduleTaskId,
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
      includeCalendar: isDailyLife && canChooseNoTiming ? includeCalendar : true,
      includeTask,
      calendarDraft: includeCalendar
        ? {
            ...cal,
            isReminder: finalIsReminder,
            workType: finalWorkType,
            subjectId: isStudy ? cal.subjectId ?? ctx.matchedSubject?.id : undefined,
            colorId: finalColorId,
            recurrenceRule: rrule,
          }
        : undefined,
      taskDraft: task
        ? {
            ...task,
            title: cal.title,
            dueDate: includeCalendar ? cal.date : '',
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
    return 'Save';
  })();

  const dotHex = !isDailyLife
    ? getSubjectWorkHex(
        activeWorkType,
        autoContext?.matchedSubject,
        autoContext?.matchedModule
      )
    : getGoogleColorHex(activeColorId);

  if (!isCombined || !cal) {
    const cleanHeading =
      draft.type === 'delete_calendar_event' || draft.type === 'delete_task'
        ? draft.description
        : draft.title;
    const showSecondaryNote =
      draft.type !== 'delete_calendar_event' &&
      draft.type !== 'delete_task' &&
      Boolean(draft.description);

    return (
      <div
        className="cadence-backdrop-in fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#18181B]/40 dark:bg-black/65 backdrop-blur-[1.5px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        onClick={(e) => {
          if (e.target === e.currentTarget && !isSubmitting) onCancel();
        }}
      >
        <div className="cadence-sheet-in sm:cadence-modal-in w-full sm:max-w-[340px] bg-white dark:bg-[#13161E] border-t sm:border border-[#E5E5E3] dark:border-[#232734] rounded-t-2xl sm:rounded-xl shadow-xl overflow-hidden">
          <div
            aria-hidden="true"
            className="w-9 h-1 rounded-full bg-[#D4D4D8] dark:bg-[#2F3545] mx-auto mt-2 shrink-0 sm:hidden"
          />
          <form
            onSubmit={handleSubmit}
            className="px-5 pt-4 sm:pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-4 space-y-4"
          >
            <div className="space-y-1">
              <h2
                id="confirm-modal-title"
                className="text-[15px] font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] break-words"
              >
                {cleanHeading}
              </h2>
              {showSecondaryNote && (
                <p className="text-xs text-[#71717A] dark:text-[#9CA3AF] leading-relaxed">
                  {draft.description}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onCancel}
                disabled={isSubmitting}
                className="h-9 sm:h-8 px-3.5 text-xs font-medium text-[#52525B] dark:text-[#D4D4D8] bg-transparent hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] rounded-lg transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className={`h-9 sm:h-8 px-4 text-xs font-medium rounded-lg transition-all duration-150 active:scale-[0.98] cursor-pointer disabled:opacity-50 ${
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

              <div
                className={`grid gap-2.5 ${
                  task && !isCategoryControlLocked && includeCalendar ? 'grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {task && !isCategoryControlLocked && (
                  <div>
                    <label
                      htmlFor="task-draft-category"
                      className="block text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] mb-1"
                    >
                      List
                    </label>
                    <select
                      id="task-draft-category"
                      value={task.category}
                      onChange={(e) =>
                        handleCategoryChange(e.target.value as ChecklistCategory)
                      }
                      className="w-full h-10 sm:h-8 px-2.5 sm:px-2 text-[16px] sm:text-xs text-[#18181B] dark:text-[#F4F4F5] bg-[#FAFAFA] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg focus:outline-none focus:border-[#3F5E78]"
                    >
                      <option value="study_uni">Study &amp; Work</option>
                      <option value="daily_life">Daily Uni Life</option>
                    </select>
                  </div>
                )}

                {includeCalendar && (
                  <div>
                    <label
                      htmlFor="cal-draft-date"
                      className="block text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] mb-1"
                    >
                      Date
                    </label>
                    <input
                      id="cal-draft-date"
                      type="date"
                      required={includeCalendar}
                      value={cal.date}
                      onChange={(e) => handleDateChange(e.target.value)}
                      className="w-full h-10 sm:h-8 px-2.5 sm:px-2 text-[16px] sm:text-xs font-mono text-[#18181B] dark:text-[#F4F4F5] bg-[#FAFAFA] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg focus:outline-none focus:border-[#3F5E78]"
                    />
                  </div>
                )}
              </div>

              {includeCalendar && !isDailyLife && !isSymbolLocked && (
                <div className="space-y-2.5">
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

                  {moduleSubjects.length > 0 && (
                    <div>
                      <label
                        htmlFor="cal-draft-subject"
                        className="block text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] mb-1"
                      >
                        Subject
                      </label>
                      <select
                        id="cal-draft-subject"
                        data-testid="modal-subject-select"
                        value={subjectLocked ? cal.subjectId ?? '' : ''}
                        onChange={(e) => handleSubjectChange(e.target.value)}
                        className="w-full h-10 sm:h-8 px-2.5 sm:px-2 text-[16px] sm:text-xs text-[#18181B] dark:text-[#F4F4F5] bg-[#FAFAFA] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg focus:outline-none focus:border-[#3F5E78]"
                      >
                        <option value="">
                          {autoContext?.matchedSubject && !subjectLocked
                            ? `Auto · ${formatSubjectDisplayLabel(autoContext.matchedSubject).primary}`
                            : 'Auto-detect'}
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
                    </div>
                  )}
                </div>
              )}

              {isDailyLife && (
                <div className="space-y-1.5 pt-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                      Timing
                    </span>
                  </div>
                  <div
                    className={`grid gap-1 p-0.5 bg-[#F4F4F3] dark:bg-[#0E1117] border border-[#E4E4E7] dark:border-[#2C3140] rounded-lg ${
                      canChooseNoTiming ? 'grid-cols-3' : 'grid-cols-2'
                    }`}
                    role="group"
                    aria-label="Daily task timing"
                  >
                    {canChooseNoTiming && (
                      <button
                        type="button"
                        data-testid="daily-no-timing-btn"
                        onClick={() => handleDailyTimingModeChange('none')}
                        className={`px-1.5 py-2 sm:py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer text-center whitespace-nowrap ${
                          !includeCalendar
                            ? 'bg-white dark:bg-[#1E222D] text-[#18181B] dark:text-[#F4F4F5] shadow-xs'
                            : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                        }`}
                      >
                        No day or time
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="daily-over-day-btn"
                      onClick={() => handleDailyTimingModeChange('over_day')}
                      className={`px-1.5 py-2 sm:py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer text-center whitespace-nowrap ${
                        includeCalendar && cal.isReminder
                          ? 'bg-white dark:bg-[#1E222D] text-[#18181B] dark:text-[#F4F4F5] shadow-xs'
                          : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                      }`}
                    >
                      Over the day
                    </button>
                    <button
                      type="button"
                      data-testid="toggle-reminder-time-btn"
                      onClick={() => handleDailyTimingModeChange('specific_time')}
                      className={`inline-flex items-center justify-center gap-1 px-1.5 py-2 sm:py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer text-center whitespace-nowrap ${
                        includeCalendar && !cal.isReminder
                          ? 'bg-white dark:bg-[#1E222D] text-[#18181B] dark:text-[#F4F4F5] shadow-xs'
                          : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                      }`}
                    >
                      <Clock className="w-2.5 h-2.5 shrink-0" />
                      <span>Specific time</span>
                    </button>
                  </div>
                </div>
              )}

              {showTimeFields && (
                <div className="cadence-panel-in space-y-2.5 pt-1" data-testid="time-block-fields">
                  {onPlaceOnCalendar && !cal.isAllDay && (
                    <button
                      type="button"
                      data-testid="modal-drag-on-calendar-btn"
                      onClick={handleDragOnCalendar}
                      className="w-full h-9 sm:h-8 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-medium text-[#3F5E78] dark:text-[#8FB4D4] bg-[#F3F6F9] dark:bg-[#161E29] border border-[#D4DCE4] dark:border-[#2E3A4C] rounded-lg hover:bg-[#E9EFF4] dark:hover:bg-[#1E2938] transition-colors cursor-pointer"
                    >
                      <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                      <span>Drag on calendar instead</span>
                    </button>
                  )}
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
