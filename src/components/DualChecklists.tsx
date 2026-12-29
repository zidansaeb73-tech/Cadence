import { useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  History,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { WorkTypeIcon } from './WorkTypeIcon';
import type {
  AcademicModule,
  ExamItem,
  TodoTaskItem,
} from '../types';
import {
  formatShortDueDate,
  formatSubjectDisplayLabel,
  getGoogleColorHex,
  getModuleConnectedEcs,
  getSubjectWorkHex,
  groupModuleSubjects,
  isTaskOverdue,
  isTaskVisibleInActiveList,
  matchSubjectInModules,
  resolveSubjectClusterTitle,
  shiftDateKey,
  stripAcademicTitlePrefix,
} from '../utils/schedule';

interface DualChecklistsProps {
  tasks: TodoTaskItem[];
  modules: AcademicModule[];
  exams?: ExamItem[];
  historyCount: number;
  isLoading: boolean;
  todayKey?: string;
  overdueTaskIds?: ReadonlySet<string>;
  onAddTask: () => void;
  onToggleTask: (task: TodoTaskItem) => void;
  onDeleteTask: (task: TodoTaskItem) => void;
  onRescheduleTask?: (task: TodoTaskItem, newDateKey: string) => void;
  onOpenHistory: () => void;
  onOpenCanvasImport?: () => void;
}

type StudyViewMode = 'tasks' | 'modules';

function InlineRescheduleStrip({
  task,
  todayKey,
  onSelectDate,
  onClose,
}: {
  task: TodoTaskItem;
  todayKey: string;
  onSelectDate: (dateKey: string) => void;
  onClose: () => void;
}) {
  const tomorrowKey = shiftDateKey(todayKey, 1);
  return (
    <div
      data-testid={`reschedule-popover-${task.id}`}
      className="mt-1.5 ml-6 flex items-center gap-1.5 flex-wrap"
    >
      <button
        type="button"
        onClick={() => onSelectDate(todayKey)}
        data-testid={`reschedule-today-${task.id}`}
        className="h-6 px-2 rounded border border-[#E4E4E7] dark:border-[#2A2F3D] bg-[#FAFAFA] dark:bg-[#191D26] text-[11px] font-medium text-[#18181B] dark:text-[#E4E4E7] hover:bg-[#EFEFED] dark:hover:bg-[#232836] transition-colors cursor-pointer"
      >
        Today
      </button>
      <button
        type="button"
        onClick={() => onSelectDate(tomorrowKey)}
        data-testid={`reschedule-tomorrow-${task.id}`}
        className="h-6 px-2 rounded border border-[#E4E4E7] dark:border-[#2A2F3D] bg-[#FAFAFA] dark:bg-[#191D26] text-[11px] font-medium text-[#18181B] dark:text-[#E4E4E7] hover:bg-[#EFEFED] dark:hover:bg-[#232836] transition-colors cursor-pointer"
      >
        Tomorrow
      </button>
      <input
        type="date"
        aria-label={`Reschedule "${task.title}" to date`}
        data-testid={`reschedule-date-${task.id}`}
        value=""
        min={todayKey}
        onChange={(e) => {
          const val = e.target.value;
          if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
            onSelectDate(val);
          }
        }}
        className="h-6 rounded border border-[#E4E4E7] dark:border-[#2A2F3D] bg-white dark:bg-[#0E1117] px-1.5 text-[11px] text-[#52525B] dark:text-[#CBD5E1] focus:outline-none focus:border-[#3F5E78] cursor-pointer"
      />
      <button
        type="button"
        onClick={onClose}
        aria-label="Cancel reschedule"
        className="h-6 w-6 inline-flex items-center justify-center rounded text-[#71717A] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] cursor-pointer"
      >
        <X className="w-3 h-3" />
      </button>
    </div>
  );
}

function ModuleStudyTaskRow({
  task,
  studyHex,
  displayTitle,
  iconWorkType,
  showActions = true,
  todayKey,
  overdueOverride,
  isRescheduling = false,
  onToggleReschedule,
  onRescheduleTask,
  onToggleTask,
  onDeleteTask,
}: {
  task: TodoTaskItem;
  studyHex: string;
  displayTitle: string;
  iconWorkType: 'assignment' | 'study';
  showActions?: boolean;
  todayKey?: string;
  overdueOverride?: boolean;
  isRescheduling?: boolean;
  onToggleReschedule?: () => void;
  onRescheduleTask?: (task: TodoTaskItem, newDateKey: string) => void;
  onToggleTask: (task: TodoTaskItem) => void;
  onDeleteTask: (task: TodoTaskItem) => void;
}) {
  const dueLabel = formatShortDueDate(task.due);
  const overdue =
    overdueOverride !== undefined
      ? overdueOverride
      : Boolean(todayKey && isTaskOverdue(task, todayKey));
  return (
    <li
      className={`group px-1.5 py-1.5 rounded-lg transition-colors duration-150 hover:bg-[#F5F5F4]/80 dark:hover:bg-[#191D29]/80 ${
        task.completed ? 'opacity-65' : 'opacity-100'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            role="checkbox"
            aria-checked={task.completed}
            onClick={() => onToggleTask(task)}
            aria-label={`Mark "${displayTitle}" ${
              task.completed ? 'incomplete' : 'complete'
            }`}
            style={
              task.completed
                ? { backgroundColor: studyHex, borderColor: studyHex }
                : { borderColor: studyHex }
            }
            className={`inline-flex items-center justify-center w-4 h-4 rounded-full border-[1.5px] shrink-0 transition-all duration-150 active:scale-90 cursor-pointer ${
              task.completed ? 'text-white' : 'bg-white dark:bg-[#191D26] hover:scale-105'
            }`}
          >
            <Check
              aria-hidden="true"
              strokeWidth={3}
              className={`w-2.5 h-2.5 transition-opacity duration-150 ${
                task.completed ? 'text-white opacity-100 cadence-check-pop' : 'opacity-0'
              }`}
            />
          </button>

          <button
            type="button"
            onClick={() => onToggleTask(task)}
            className="min-w-0 flex-1 flex items-center gap-1.5 text-left cursor-pointer"
          >
            <WorkTypeIcon
              workType={iconWorkType}
              color={studyHex}
              className="w-3 h-3 shrink-0"
            />
            <span
              className={`block text-xs truncate transition-colors ${
                task.completed
                  ? 'line-through text-[#71717A] dark:text-[#9CA3AF]'
                  : 'text-[#27272A] dark:text-[#E4E4E7]'
              }`}
            >
              {displayTitle}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {dueLabel && (
            <span
              className={`text-[11px] tabular-nums ${
                overdue
                  ? 'text-[#A94942] dark:text-[#E07A73] font-medium'
                  : 'text-[#71717A] dark:text-[#A1A1AA]'
              }`}
            >
              {overdue ? `Overdue · ${dueLabel}` : dueLabel}
            </span>
          )}
          {showActions && overdue && onRescheduleTask && onToggleReschedule && (
            <button
              type="button"
              onClick={onToggleReschedule}
              aria-label={`Reschedule "${displayTitle}"`}
              title="Reschedule"
              className="h-6 w-6 inline-flex items-center justify-center rounded-md text-[#A94942] dark:text-[#E07A73] hover:bg-[#FEF2F2] dark:hover:bg-[#7F1D1D]/30 transition-colors cursor-pointer"
            >
              <CalendarClock className="w-3 h-3" />
            </button>
          )}
          {showActions && (
            <button
              type="button"
              onClick={() => onDeleteTask(task)}
              aria-label={`Delete task "${displayTitle}"`}
              className="h-6 w-6 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#A1A1AA] opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-[#B91C1C] dark:hover:text-[#F87171] transition-opacity cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {isRescheduling && todayKey && onRescheduleTask && onToggleReschedule && (
        <InlineRescheduleStrip
          task={task}
          todayKey={todayKey}
          onSelectDate={(dateKey) => {
            onRescheduleTask(task, dateKey);
            onToggleReschedule();
          }}
          onClose={onToggleReschedule}
        />
      )}
    </li>
  );
}

function ModulesSummary({
  modules,
  exams = [],
  studyTasks,
  todayKey,
  overdueTaskIds,
  reschedulingTaskId,
  onSetReschedulingTaskId,
  onRescheduleTask,
  onToggleTask,
  onDeleteTask,
  onOpenCanvasImport,
}: {
  modules: AcademicModule[];
  exams?: ExamItem[];
  studyTasks: TodoTaskItem[];
  todayKey?: string;
  overdueTaskIds?: ReadonlySet<string>;
  reschedulingTaskId: string | null;
  onSetReschedulingTaskId: (id: string | null) => void;
  onRescheduleTask?: (task: TodoTaskItem, newDateKey: string) => void;
  onToggleTask: (task: TodoTaskItem) => void;
  onDeleteTask: (task: TodoTaskItem) => void;
  onOpenCanvasImport?: () => void;
}) {
  return (
    <div key="todo-modules-view" className="cadence-fade-in space-y-2.5 pt-0.5" data-testid="modules-manager">
      {modules.length === 0 ? (
        <div className="flex items-center justify-between gap-2 py-3 border-t border-[#F0F0EE] dark:border-[#20242F]">
          <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
            No modules yet. Paste a module in Canvas to map subjects.
          </p>
          {onOpenCanvasImport && (
            <button
              type="button"
              onClick={onOpenCanvasImport}
              className="text-xs font-medium text-[#3F5E78] dark:text-[#8FB4D4] hover:underline shrink-0 cursor-pointer"
            >
              Paste in Canvas
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {modules.map((mod, modIdx) => {
            const connectedEcs = getModuleConnectedEcs(mod);
            const ecsLabel =
              connectedEcs > 0 ? `${connectedEcs}/${mod.targetEcs} EC` : `${mod.targetEcs} EC`;

            const tasksBySubjectId = new Map<string, TodoTaskItem[]>();
            for (const sub of mod.subjects) {
              tasksBySubjectId.set(sub.id, []);
            }

            const scopeModules = modIdx === 0 ? modules : [mod];
            for (const task of studyTasks) {
              const matched = matchSubjectInModules(
                `${task.title} ${task.notes ?? ''}`,
                scopeModules,
                task.subjectId
              );
              if (
                matched &&
                matched.module.id === mod.id &&
                tasksBySubjectId.has(matched.subject.id)
              ) {
                tasksBySubjectId.get(matched.subject.id)!.push(task);
              }
            }

            return (
              <div
                key={mod.id}
                data-testid={`module-group-${mod.id}`}
                className="space-y-2"
              >
                {/* Module Top Header (a module is a module — no module-level color coding) */}
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#E6E6E4] dark:border-[#232734]">
                  <div className="flex items-center gap-2 min-w-0">
                    <h3
                      data-testid={`module-header-${mod.id}`}
                      className="text-[13px] font-semibold text-[#18181B] dark:text-[#F4F4F5] truncate"
                    >
                      {mod.name}
                    </h3>
                    <span className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] tabular-nums shrink-0">
                      {ecsLabel}
                    </span>
                  </div>

                  {modIdx === 0 && onOpenCanvasImport && (
                    <button
                      type="button"
                      onClick={onOpenCanvasImport}
                      className="text-xs font-medium text-[#3F5E78] dark:text-[#8FB4D4] hover:underline shrink-0 cursor-pointer"
                    >
                      Canvas
                    </button>
                  )}
                </div>

                {/* Subject Subheaders within the Module (with smooth connector for linked EC subjects) */}
                {mod.subjects.length === 0 ? (
                  <p className="text-xs text-[#71717A] dark:text-[#8B8B96] py-1">
                    No subjects mapped yet.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {groupModuleSubjects(mod.subjects).map((cluster) => {
                      const clusterTitle = resolveSubjectClusterTitle(cluster, exams);
                      return (
                        <div
                          key={cluster.id}
                          data-testid={
                            cluster.isLinked ? `linked-cluster-${cluster.id}` : undefined
                          }
                          className={
                            cluster.isLinked
                              ? 'rounded-lg border border-[#E5E5E3] dark:border-[#262B38] bg-[#F8F8F7] dark:bg-[#171B24] px-2.5 py-2 space-y-1'
                              : 'px-2.5 space-y-1'
                          }
                        >
                          {cluster.isLinked && (
                            <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#EAEAE8] dark:border-[#232734] text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                              <span className="truncate text-[#3F3F46] dark:text-[#CBD5E1]">
                                {clusterTitle}
                              </span>
                              {cluster.combinedEcs > 0 && (
                                <span className="tabular-nums font-semibold text-[#52525B] dark:text-[#CBD5E1] shrink-0">
                                  {cluster.combinedEcs} EC
                                </span>
                              )}
                            </div>
                          )}
                        {cluster.subjects.map((sub, idx) => {
                          const subTasks = tasksBySubjectId.get(sub.id) ?? [];
                          const subHex = getGoogleColorHex(sub.colorId);
                          const isFirstInCluster = idx === 0;
                          const isLastInCluster = idx === cluster.subjects.length - 1;
                          const label = formatSubjectDisplayLabel(sub);

                          return (
                            <div
                              key={sub.id}
                              data-testid={`subject-subheader-${sub.id}`}
                              className="space-y-1"
                            >
                              <div
                                className={`flex items-center justify-between gap-2 py-1 ${
                                  !cluster.isLinked && subTasks.length === 0
                                    ? 'border-b border-[#F0F0EE] dark:border-[#20242F]'
                                    : ''
                                }`}
                              >
                                <div className="relative flex items-center self-stretch gap-2 min-w-0">
                                  <span className="relative self-stretch inline-flex items-center justify-center w-2 shrink-0">
                                    {cluster.isLinked && (
                                      <span
                                        aria-hidden="true"
                                        className={`pointer-events-none absolute left-1/2 -translate-x-1/2 w-[1.5px] bg-[#CBD5E1] dark:bg-[#475569] ${
                                          isFirstInCluster
                                            ? 'top-1/2 -bottom-2'
                                            : isLastInCluster
                                            ? '-top-2 bottom-1/2'
                                            : '-top-2 -bottom-2'
                                        }`}
                                      />
                                    )}
                                    <span
                                      className={`relative z-10 w-2 h-2 rounded-[2px] shrink-0 ${
                                        cluster.isLinked
                                          ? 'ring-2 ring-[#F8F8F7] dark:ring-[#171B24]'
                                          : ''
                                      }`}
                                      style={{ backgroundColor: subHex }}
                                      aria-hidden="true"
                                    />
                                  </span>
                                  <span className="text-xs font-medium text-[#18181B] dark:text-[#F4F4F5] truncate">
                                    {label.primary}
                                  </span>
                                  {label.secondary && (
                                    <span className="text-xs text-[#52525B] dark:text-[#A1A1AA] truncate">
                                      · {label.secondary}
                                    </span>
                                  )}
                                </div>

                                {sub.ecs > 0 && (
                                  <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] tabular-nums shrink-0">
                                    {sub.ecs} EC
                                  </span>
                                )}
                              </div>

                              {subTasks.length > 0 && (
                                <ul className="mt-0.5 space-y-0.5">
                                  {subTasks.map((task) => {
                                    const iconWorkType =
                                      task.workType === 'assignment' ||
                                      /^Work\s*[·:]/i.test(task.title)
                                        ? 'assignment'
                                        : 'study';
                                    const rowHex = getSubjectWorkHex(iconWorkType, sub, mod);
                                    const displayTitle = stripAcademicTitlePrefix(
                                      task.title,
                                      sub,
                                      { stripSubject: true }
                                    );
                                    return (
                                      <ModuleStudyTaskRow
                                        key={task.id}
                                        task={task}
                                        studyHex={rowHex}
                                        displayTitle={displayTitle}
                                        iconWorkType={iconWorkType}
                                        todayKey={todayKey}
                                        overdueOverride={
                                          overdueTaskIds
                                            ? overdueTaskIds.has(task.id)
                                            : undefined
                                        }
                                        isRescheduling={reschedulingTaskId === task.id}
                                        onToggleReschedule={() =>
                                          onSetReschedulingTaskId(
                                            reschedulingTaskId === task.id ? null : task.id
                                          )
                                        }
                                        onRescheduleTask={onRescheduleTask}
                                        onToggleTask={onToggleTask}
                                        onDeleteTask={onDeleteTask}
                                      />
                                    );
                                  })}
                                </ul>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function DualChecklists({
  tasks,
  modules,
  exams = [],
  historyCount,
  isLoading,
  todayKey,
  overdueTaskIds,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onRescheduleTask,
  onOpenHistory,
  onOpenCanvasImport,
}: DualChecklistsProps) {
  const [viewMode, setViewMode] = useState<StudyViewMode>('tasks');
  const [justCompletedId, setJustCompletedId] = useState<string | null>(null);
  const [reschedulingTaskId, setReschedulingTaskId] = useState<string | null>(null);

  const visibleDaily = useMemo(
    () =>
      tasks.filter(
        (t) => t.category === 'daily_life' && isTaskVisibleInActiveList(t)
      ),
    [tasks]
  );
  const visibleStudy = useMemo(
    () =>
      tasks.filter(
        (t) => t.category === 'study_uni' && isTaskVisibleInActiveList(t)
      ),
    [tasks]
  );
  const activeCount = useMemo(
    () =>
      visibleDaily.filter((t) => !t.completed).length +
      visibleStudy.filter((t) => !t.completed).length,
    [visibleDaily, visibleStudy]
  );

  const handleToggleWithFeedback = (task: TodoTaskItem) => {
    if (!task.completed) {
      setJustCompletedId(task.id);
      window.setTimeout(() => {
        setJustCompletedId((cur) => (cur === task.id ? null : cur));
      }, 380);
    }
    onToggleTask(task);
  };

  const renderTaskRow = (task: TodoTaskItem) => {
    const isStudy = task.category === 'study_uni';
    const matched = isStudy
      ? matchSubjectInModules(
          `${task.title} ${task.notes ?? ''}`,
          modules,
          task.subjectId
        )
      : null;
    const iconWorkType =
      task.workType === 'assignment' || /^Work\s*[·:]/i.test(task.title)
        ? 'assignment'
        : 'study';
    const swatchHex = isStudy
      ? getSubjectWorkHex(iconWorkType, matched?.subject, matched?.module)
      : undefined;
    const displayTitle = isStudy
      ? stripAcademicTitlePrefix(task.title, matched?.subject, { stripSubject: true })
      : task.title;
    const formattedDue = formatShortDueDate(task.due);
    const overdue = overdueTaskIds
      ? overdueTaskIds.has(task.id)
      : Boolean(todayKey && isTaskOverdue(task, todayKey));
    const isRescheduling = reschedulingTaskId === task.id;
    const showDailyMeta = !isStudy && (Boolean(formattedDue) || Boolean(task.notes));
    const hasSubline = isStudy || showDailyMeta;
    const showPop = justCompletedId === task.id && task.completed;

    return (
      <li
        key={task.id}
        data-testid={`task-row-${task.id}`}
        data-overdue={overdue ? 'true' : undefined}
        className={`group px-2 py-1.5 rounded-lg transition-colors duration-150 hover:bg-[#F5F5F4]/80 dark:hover:bg-[#191D29]/80 ${
          showPop ? 'cadence-row-flash' : ''
        } ${
          task.completed ? 'opacity-65' : 'opacity-100'
        }`}
      >
        <div className={`flex justify-between gap-2 ${hasSubline ? 'items-start' : 'items-center'}`}>
          <div className={`flex gap-2.5 min-w-0 flex-1 ${hasSubline ? 'items-start' : 'items-center'}`}>
            <button
              type="button"
              role="checkbox"
              aria-checked={task.completed}
              data-testid={`task-check-${task.id}`}
              onClick={() => handleToggleWithFeedback(task)}
              aria-label={`Mark "${displayTitle}" ${
                task.completed ? 'incomplete' : 'complete'
              }`}
              style={
                swatchHex && task.completed
                  ? { backgroundColor: swatchHex, borderColor: swatchHex }
                  : swatchHex
                  ? { borderColor: swatchHex }
                  : undefined
              }
              className={`group/check relative inline-flex items-center justify-center w-[17px] h-[17px] rounded-full border-[1.5px] shrink-0 ${
                hasSubline ? 'mt-[2px]' : ''
              } transition-all duration-150 active:scale-90 focus-visible:outline-2 focus-visible:outline-[#3F5E78] focus-visible:outline-offset-2 cursor-pointer ${
                task.completed
                  ? swatchHex
                    ? 'text-white'
                    : 'bg-[#3F3F46] dark:bg-[#71717A] border-[#3F3F46] dark:border-[#71717A] text-white'
                  : 'border-[#B8B8BE] dark:border-[#495168] bg-white dark:bg-[#191D26] hover:border-[#3F5E78] dark:hover:border-[#8FB4D4] hover:scale-105 text-[#52525B] dark:text-[#A1A1AA]'
              }`}
            >
              {showPop && (
                <span
                  aria-hidden="true"
                  style={swatchHex ? { borderColor: swatchHex } : undefined}
                  className="cadence-check-ring pointer-events-none absolute inset-0 rounded-full border-2 border-[#3F3F46] dark:border-[#A1A1AA]"
                />
              )}
              <Check
                aria-hidden="true"
                strokeWidth={3}
                className={`w-2.5 h-2.5 transition-opacity duration-150 ${
                  task.completed
                    ? `text-white opacity-100 ${showPop ? 'cadence-check-pop' : ''}`
                    : 'opacity-0 group-hover/check:opacity-45'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={() => handleToggleWithFeedback(task)}
              className="min-w-0 flex-1 text-left cursor-pointer"
            >
              <span
                className={`block text-[13px] font-medium leading-snug truncate transition-colors ${
                  task.completed
                    ? 'line-through text-[#71717A] dark:text-[#9CA3AF]'
                    : 'text-[#18181B] dark:text-[#F4F4F5]'
                }`}
              >
                {displayTitle}
              </span>

              {isStudy ? (
                <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA] min-w-0">
                  <span
                    data-testid={`task-subject-tag-${task.id}`}
                    className="inline-flex items-center gap-1 font-medium text-[#3F3F46] dark:text-[#D4D4D8] shrink-0"
                  >
                    <WorkTypeIcon
                      workType={iconWorkType}
                      color={swatchHex}
                      className="w-3 h-3 shrink-0"
                    />
                    <span>
                      {matched
                        ? matched.subject.code
                        : iconWorkType === 'assignment'
                        ? 'Work'
                        : 'Study'}
                    </span>
                  </span>

                  {formattedDue && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        data-testid={overdue ? `task-overdue-${task.id}` : undefined}
                        className={`tabular-nums ${
                          overdue
                            ? 'text-[#A94942] dark:text-[#E07A73] font-medium'
                            : ''
                        }`}
                      >
                        {overdue ? `Overdue · ${formattedDue}` : formattedDue}
                      </span>
                    </>
                  )}
                </span>
              ) : (
                showDailyMeta && (
                  <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA] min-w-0">
                    {formattedDue && (
                      <span
                        data-testid={overdue ? `task-overdue-${task.id}` : undefined}
                        className={`tabular-nums ${
                          overdue
                            ? 'text-[#A94942] dark:text-[#E07A73] font-medium'
                            : ''
                        }`}
                      >
                        {overdue ? `Overdue · ${formattedDue}` : formattedDue}
                      </span>
                    )}
                    {task.notes && (
                      <>
                        {formattedDue && <span aria-hidden="true">·</span>}
                        <span className="truncate">{task.notes}</span>
                      </>
                    )}
                  </span>
                )
              )}
            </button>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {overdue && onRescheduleTask && (
              <button
                type="button"
                onClick={() =>
                  setReschedulingTaskId((cur) => (cur === task.id ? null : task.id))
                }
                aria-label={`Reschedule "${displayTitle}"`}
                title="Reschedule"
                data-testid={`task-reschedule-btn-${task.id}`}
                className="h-7 w-7 inline-flex items-center justify-center rounded-md text-[#A94942] dark:text-[#E07A73] hover:bg-[#FEF2F2] dark:hover:bg-[#7F1D1D]/30 transition-colors cursor-pointer"
              >
                <CalendarClock className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => onDeleteTask(task)}
              aria-label={`Delete task "${displayTitle}"`}
              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#A1A1AA] opacity-50 group-hover:opacity-100 focus:opacity-100 hover:text-[#B91C1C] dark:hover:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#7F1D1D]/30 transition-opacity cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {isRescheduling && todayKey && onRescheduleTask && (
          <InlineRescheduleStrip
            task={task}
            todayKey={todayKey}
            onSelectDate={(dateKey) => {
              onRescheduleTask(task, dateKey);
              setReschedulingTaskId(null);
            }}
            onClose={() => setReschedulingTaskId(null)}
          />
        )}
      </li>
    );
  };

  return (
    <section
      aria-label="To-Do"
      data-testid="unified-todo-panel"
      className="p-4 flex flex-col gap-3"
    >
      {/* Single To-Do Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] truncate">
            To-Do
          </h2>
          <span className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] tabular-nums shrink-0">
            · {activeCount}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div
            role="tablist"
            aria-label="To-Do views"
            className="inline-flex items-center gap-0.5 p-0.5 bg-[#F4F4F3] dark:bg-[#1B1F2A] rounded-lg shrink-0"
          >
            {(
              [
                { id: 'tasks', label: 'Tasks' },
                { id: 'modules', label: 'Modules' },
              ] as const
            ).map((tab) => {
              const selected = viewMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setViewMode(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selected
                      ? 'bg-white dark:bg-[#252A37] text-[#18181B] dark:text-[#F4F4F5] shadow-2xs'
                      : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onOpenHistory}
            aria-label="Completed task history"
            title={`Completed history${historyCount > 0 ? ` (${historyCount})` : ''}`}
            data-testid="open-history-btn"
            className="h-7 w-7 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] transition-colors shrink-0 cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onAddTask}
            aria-label="Add task"
            data-testid="todo-add-btn"
            className="h-7 px-2 inline-flex items-center gap-1 text-xs font-medium text-white bg-[#18181B] dark:bg-[#3F5E78] rounded-md hover:bg-[#27272A] dark:hover:bg-[#4B6E8C] transition-all duration-150 active:scale-[0.97] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>
      </div>

      {viewMode === 'modules' ? (
        <ModulesSummary
          modules={modules}
          exams={exams}
          studyTasks={visibleStudy}
          todayKey={todayKey}
          overdueTaskIds={overdueTaskIds}
          reschedulingTaskId={reschedulingTaskId}
          onSetReschedulingTaskId={setReschedulingTaskId}
          onRescheduleTask={onRescheduleTask}
          onToggleTask={handleToggleWithFeedback}
          onDeleteTask={onDeleteTask}
          onOpenCanvasImport={onOpenCanvasImport}
        />
      ) : (
        <>
          {isLoading && tasks.length === 0 ? (
            <div className="space-y-1.5 py-1" aria-busy="true">
              <div className="h-7 bg-[#F4F4F3] dark:bg-[#1B1F2A] rounded-md animate-pulse" />
              <div className="h-7 bg-[#F4F4F3] dark:bg-[#1B1F2A] rounded-md animate-pulse" />
              <div className="h-7 bg-[#F4F4F3] dark:bg-[#1B1F2A] rounded-md animate-pulse" />
            </div>
          ) : (
            <div key="todo-tasks-view" className="cadence-fade-in space-y-4">
              {/* Group 1: Daily Uni Life (no color coding) */}
              <div data-testid="checklist-daily_life">
                <div className="flex items-center justify-between px-2.5 py-1.5 rounded-md bg-[#F4F4F2] dark:bg-[#191D28] text-xs font-semibold text-[#27272A] dark:text-[#E4E4E7]">
                  <span>Daily Uni Life</span>
                  <span className="text-[11px] font-medium text-[#71717A] dark:text-[#94A3B8] tabular-nums">
                    {visibleDaily.filter((t) => !t.completed).length}
                  </span>
                </div>
                {visibleDaily.length === 0 ? (
                  <p className="text-xs text-[#71717A] dark:text-[#8B8B96] px-2 pt-2.5 pb-0.5">
                    No daily items.
                  </p>
                ) : (
                  <ul className="mt-1.5 space-y-0.5">
                    {visibleDaily.map(renderTaskRow)}
                  </ul>
                )}
              </div>

              {/* Group 2: Study & Work (subject color-coded when linked to a subject) */}
              <div data-testid="checklist-study_uni">
                <div className="flex items-center justify-between px-2.5 py-1.5 rounded-md bg-[#F4F4F2] dark:bg-[#191D28] text-xs font-semibold text-[#27272A] dark:text-[#E4E4E7]">
                  <span>Study &amp; Work</span>
                  <span className="text-[11px] font-medium text-[#71717A] dark:text-[#94A3B8] tabular-nums">
                    {visibleStudy.filter((t) => !t.completed).length}
                  </span>
                </div>
                {visibleStudy.length === 0 ? (
                  <p className="text-xs text-[#71717A] dark:text-[#8B8B96] px-2 pt-2.5 pb-0.5">
                    No study or work items.
                  </p>
                ) : (
                  <ul className="mt-1.5 space-y-0.5">
                    {visibleStudy.map(renderTaskRow)}
                  </ul>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
