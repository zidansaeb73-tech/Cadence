import { useEffect } from 'react';
import { CalendarClock, Trash2, X } from 'lucide-react';
import type { TodoTaskItem } from '../types';
import {
  formatShortDueDate,
  shiftDateKey,
  toLocalDateKey,
} from '../utils/schedule';

interface MissedTasksModalProps {
  isOpen: boolean;
  tasks: TodoTaskItem[];
  todayKey: string;
  onRescheduleTask: (task: TodoTaskItem, newDateKey: string) => void;
  onDeleteTask: (task: TodoTaskItem) => void;
  onKeepInTodo: () => void;
}

export function MissedTasksModal({
  isOpen,
  tasks,
  todayKey,
  onRescheduleTask,
  onDeleteTask,
  onKeepInTodo,
}: MissedTasksModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onKeepInTodo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onKeepInTodo]);

  if (!isOpen || tasks.length === 0) return null;

  const tomorrowKey = shiftDateKey(todayKey, 1);
  const single = tasks.length === 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Missed tasks reminder"
      data-testid="missed-tasks-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onKeepInTodo();
      }}
      className="cadence-backdrop-in fixed inset-0 z-50 bg-[#18181B]/40 dark:bg-black/70 backdrop-blur-[1.5px] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="cadence-sheet-in sm:cadence-modal-in w-full sm:max-w-md bg-white dark:bg-[#13161E] border-t sm:border border-[#E5E5E3] dark:border-[#232734] rounded-t-2xl sm:rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[82dvh] sm:max-h-[78vh]">
        <div
          aria-hidden="true"
          className="w-9 h-1 rounded-full bg-[#D4D4D8] dark:bg-[#2F3545] mx-auto mt-2 shrink-0 sm:hidden"
        />

        <div className="px-4 py-3 border-b border-[#EAEAE8] dark:border-[#232734] flex items-start justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <CalendarClock
                className="w-4 h-4 text-[#A94942] dark:text-[#E07A73] shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] truncate">
                {single ? 'Missed Task' : `Missed Tasks · ${tasks.length}`}
              </h2>
            </div>
            <p className="text-xs text-[#71717A] dark:text-[#9CA3AF] mt-0.5">
              {single
                ? 'You missed this task. Reschedule or delete it?'
                : 'You missed these tasks. Reschedule or delete them?'}
            </p>
          </div>

          <button
            type="button"
            onClick={onKeepInTodo}
            aria-label="Close missed tasks reminder"
            className="h-8 w-8 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F5] dark:hover:bg-[#1E222D] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <ul className="overflow-y-auto px-4 py-1 divide-y divide-[#F0F0EE] dark:divide-[#1D212D] flex-1">
          {tasks.map((task) => {
            const dueKey = task.due ? toLocalDateKey(task.due) : '';
            const dueText = dueKey ? formatShortDueDate(dueKey) : '';

            return (
              <li
                key={task.id}
                data-testid={`missed-task-row-${task.id}`}
                className="py-3 flex flex-col gap-2.5"
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-[#18181B] dark:text-[#F4F4F5] truncate">
                    {task.title}
                  </p>
                  {dueText && (
                    <p className="text-[11px] tabular-nums mt-0.5 text-[#A94942] dark:text-[#E07A73]">
                      Missed · {dueText}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onRescheduleTask(task, todayKey)}
                      data-testid={`missed-today-${task.id}`}
                      className="h-8 sm:h-7 px-2.5 rounded-md border border-[#E4E4E7] dark:border-[#2A2F3D] bg-white dark:bg-[#191D26] text-xs font-medium text-[#18181B] dark:text-[#E4E4E7] hover:bg-[#F4F4F3] dark:hover:bg-[#232836] transition-colors cursor-pointer shrink-0"
                    >
                      Today
                    </button>

                    <button
                      type="button"
                      onClick={() => onRescheduleTask(task, tomorrowKey)}
                      data-testid={`missed-tomorrow-${task.id}`}
                      className="h-8 sm:h-7 px-2.5 rounded-md border border-[#E4E4E7] dark:border-[#2A2F3D] bg-white dark:bg-[#191D26] text-xs font-medium text-[#18181B] dark:text-[#E4E4E7] hover:bg-[#F4F4F3] dark:hover:bg-[#232836] transition-colors cursor-pointer shrink-0"
                    >
                      Tomorrow
                    </button>

                    <input
                      type="date"
                      aria-label={`Pick date to reschedule "${task.title}"`}
                      data-testid={`missed-date-${task.id}`}
                      value=""
                      min={todayKey}
                      onChange={(e) => {
                        const nextDate = e.target.value;
                        if (/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
                          onRescheduleTask(task, nextDate);
                        }
                      }}
                      className="h-8 sm:h-7 rounded-md border border-[#E4E4E7] dark:border-[#2A2F3D] bg-white dark:bg-[#0E1117] px-2 text-xs text-[#52525B] dark:text-[#CBD5E1] focus:outline-none focus:border-[#3F5E78] cursor-pointer"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => onDeleteTask(task)}
                    aria-label={`Delete task "${task.title}"`}
                    data-testid={`missed-delete-${task.id}`}
                    className="h-8 sm:h-7 px-2.5 inline-flex items-center gap-1 rounded-md border border-[#FECACA] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#7F1D1D]/25 text-xs font-medium text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FEE2E2] dark:hover:bg-[#7F1D1D]/40 transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-3 border-t border-[#EAEAE8] dark:border-[#232734] bg-[#FAFAFA] dark:bg-[#161922] flex items-center justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={onKeepInTodo}
            data-testid="missed-keep-btn"
            className="h-8 sm:h-7 px-3 rounded-md text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#EFEFED] dark:hover:bg-[#1E222D] transition-colors whitespace-nowrap cursor-pointer shrink-0"
          >
            Keep in To-Do
          </button>
        </div>
      </div>
    </div>
  );
}
