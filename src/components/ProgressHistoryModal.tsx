import { useEffect, useMemo, useState } from 'react';
import { History, RotateCcw, X } from 'lucide-react';
import type {
  CanvasAssignmentItem,
  TaskHistoryEntry,
  TodoTaskItem,
} from '../types';
import { computeProgressHistoryStats } from '../utils/schedule';

interface ProgressHistoryModalProps {
  isOpen: boolean;
  tasks: TodoTaskItem[];
  taskHistory: TaskHistoryEntry[];
  assignments: CanvasAssignmentItem[];
  todayKey: string;
  resetAt?: string;
  onClose: () => void;
  onResetProgress?: () => void;
}

export function ProgressHistoryModal({
  isOpen,
  tasks,
  taskHistory,
  assignments,
  todayKey,
  resetAt,
  onClose,
  onResetProgress,
}: ProgressHistoryModalProps) {
  const [confirmingReset, setConfirmingReset] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setConfirmingReset(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmingReset) {
          setConfirmingReset(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, confirmingReset, onClose]);

  const stats = useMemo(
    () =>
      computeProgressHistoryStats(
        tasks,
        taskHistory,
        assignments,
        new Date(`${todayKey}T12:00:00`),
        resetAt
      ),
    [tasks, taskHistory, assignments, todayKey, resetAt]
  );

  const resetLabel = useMemo(() => {
    if (!resetAt) return '';
    const dt = new Date(resetAt);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }, [resetAt]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Progress completion history"
      data-testid="progress-history-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="cadence-backdrop-in fixed inset-0 z-50 bg-[#18181B]/35 dark:bg-black/65 backdrop-blur-[1.5px] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="cadence-sheet-in sm:cadence-modal-in w-full max-w-md sm:max-w-xs bg-white dark:bg-[#13161E] border-t sm:border border-[#E5E5E3] dark:border-[#232734] rounded-t-2xl sm:rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[82dvh] sm:max-h-[78vh]">
        <div
          aria-hidden="true"
          className="w-9 h-1 rounded-full bg-[#D4D4D8] dark:bg-[#2F3545] mx-auto mt-2 shrink-0 sm:hidden"
        />
        <div className="px-4 py-3 border-b border-[#EAEAE8] dark:border-[#232734] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <History className="w-3.5 h-3.5 text-[#52525B] dark:text-[#A1A1AA] shrink-0" />
            <h2 className="text-sm font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] truncate">
              Progress History
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close progress history"
            className="h-9 w-9 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F5] dark:hover:bg-[#1E222D] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean 2-stat summary strip: Done (X/Y) | Rate (%) */}
        <div className="grid grid-cols-2 divide-x divide-[#EAEAE8] dark:divide-[#232734] border-b border-[#EAEAE8] dark:border-[#232734] bg-[#FAFAFA] dark:bg-[#161922] shrink-0">
          <div className="px-3 py-2.5 text-center">
            <p
              data-testid="progress-history-done"
              className={`font-mono text-[15px] font-semibold tabular-nums ${
                stats.totalEvaluated === 0
                  ? 'text-[#A1A1AA] dark:text-[#5B6478]'
                  : 'text-[#18181B] dark:text-[#F4F4F5]'
              }`}
            >
              {stats.totalEvaluated > 0
                ? `${stats.totalCompleted}/${stats.totalEvaluated}`
                : '—'}
            </p>
            <p className="text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
              Done
            </p>
          </div>
          <div className="px-3 py-2.5 text-center">
            <p
              data-testid="progress-history-rate"
              className={`font-mono text-[15px] font-semibold tabular-nums ${
                stats.completionRate === null
                  ? 'text-[#A1A1AA] dark:text-[#5B6478]'
                  : stats.completionRate >= 70
                  ? 'text-[#2E7D5B] dark:text-[#6BC49C]'
                  : 'text-[#18181B] dark:text-[#F4F4F5]'
              }`}
            >
              {stats.completionRate !== null ? `${stats.completionRate}%` : '—'}
            </p>
            <p className="text-[11px] text-[#71717A] dark:text-[#9CA3AF]">
              Rate
            </p>
          </div>
        </div>

        {/* Clean weekday rows matching Mindset Averages */}
        <ul className="overflow-y-auto px-4 pt-2 pb-2 divide-y divide-[#F2F2EF] dark:divide-[#1B1F2A] flex-1">
          {stats.totalEvaluated === 0 ? (
            <li className="text-xs text-[#71717A] dark:text-[#9CA3AF] py-8 text-center">
              {resetLabel
                ? `No task history since ${resetLabel}.`
                : 'No scheduled task history yet.'}
            </li>
          ) : (
            stats.weekdays.map((row) => (
              <li
                key={row.weekday}
                data-testid={`progress-avg-${row.label.toLowerCase()}`}
                className="flex items-center justify-between gap-2 py-2.5 text-[13px]"
              >
                <span className="font-medium text-[#18181B] dark:text-[#F4F4F5]">
                  {row.fullLabel}
                </span>
                <div className="flex items-center gap-2 font-mono text-xs tabular-nums shrink-0">
                  {row.total > 0 ? (
                    <>
                      <span className="text-[#71717A] dark:text-[#9CA3AF]">
                        {row.completed}/{row.total}
                      </span>
                      <span
                        className={
                          row.completionRate === 100
                            ? 'font-semibold text-[#2E7D5B] dark:text-[#6BC49C]'
                            : 'font-semibold text-[#18181B] dark:text-[#F4F4F5]'
                        }
                      >
                        {row.completionRate}%
                      </span>
                    </>
                  ) : (
                    <span className="text-[#A1A1AA] dark:text-[#5B6478]">—</span>
                  )}
                </div>
              </li>
            ))
          )}
        </ul>

        {onResetProgress && (
          <div className="px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-2.5 border-t border-[#EAEAE8] dark:border-[#232734] bg-[#FAFAFA] dark:bg-[#161922] flex items-center justify-between gap-2 shrink-0">
            <span className="text-[11px] text-[#71717A] dark:text-[#9CA3AF] truncate">
              {confirmingReset
                ? 'Reset progress stats?'
                : resetLabel
                ? `Since ${resetLabel}`
                : 'All time'}
            </span>
            {confirmingReset ? (
              <div className="inline-flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmingReset(false)}
                  className="h-7 px-2.5 text-xs font-medium rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#EFEFED] dark:hover:bg-[#1E222D] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="confirm-reset-progress-btn"
                  onClick={() => {
                    setConfirmingReset(false);
                    onResetProgress();
                  }}
                  className="h-7 px-2.5 text-xs font-medium rounded-md text-white bg-[#B91C1C] hover:bg-[#991B1B] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] transition-colors cursor-pointer"
                >
                  Reset
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid="reset-progress-btn"
                disabled={stats.totalEvaluated === 0}
                onClick={() => setConfirmingReset(true)}
                className="h-7 px-2 inline-flex items-center gap-1 rounded-md text-xs font-medium text-[#71717A] dark:text-[#A1A1AA] hover:text-[#B91C1C] dark:hover:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#7F1D1D]/30 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
