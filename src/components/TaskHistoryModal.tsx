import { useEffect } from 'react';
import { CalendarPlus, Check, History, Trash2, X } from 'lucide-react';
import { WorkTypeIcon } from './WorkTypeIcon';
import type { AcademicModule, TaskHistoryEntry } from '../types';
import { getSubjectWorkHex, matchSubjectInModules } from '../utils/schedule';

interface TaskHistoryModalProps {
  isOpen: boolean;
  entries: TaskHistoryEntry[];
  modules: AcademicModule[];
  onClose: () => void;
  onRescheduleEntry?: (entry: TaskHistoryEntry) => void;
  onDeleteEntry?: (entry: TaskHistoryEntry) => void;
}

function formatHistoryShortDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function TaskHistoryModal({
  isOpen,
  entries,
  modules,
  onClose,
  onRescheduleEntry,
  onDeleteEntry,
}: TaskHistoryModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Completed task history"
      data-testid="task-history-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="cadence-backdrop-in fixed inset-0 z-50 bg-[#18181B]/35 dark:bg-black/65 backdrop-blur-[1.5px] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="cadence-sheet-in sm:cadence-modal-in w-full max-w-md bg-white dark:bg-[#13161E] border-t sm:border border-[#E5E5E3] dark:border-[#232734] rounded-t-2xl sm:rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[82dvh] sm:max-h-[78vh]">
        <div aria-hidden="true" className="w-9 h-1 rounded-full bg-[#D4D4D8] dark:bg-[#2F3545] mx-auto mt-2 shrink-0 sm:hidden" />
        <div className="px-4 py-3 border-b border-[#EAEAE8] dark:border-[#232734] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <History className="w-3.5 h-3.5 text-[#52525B] dark:text-[#A1A1AA] shrink-0" />
            <h2 className="text-sm font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] truncate">
              History
            </h2>
            <span className="text-xs text-[#71717A] dark:text-[#A1A1AA] tabular-nums shrink-0">
              · {entries.length}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close history"
            className="h-9 w-9 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F5] dark:hover:bg-[#1E222D] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-2 flex-1">
          {entries.length === 0 ? (
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] py-8 text-center">
              Nothing completed yet.
            </p>
          ) : (
            <ul className="divide-y divide-[#F4F4F2] dark:divide-[#1B1F2A]">
              {entries.map((entry) => {
                const isStudy = entry.category === 'study_uni';
                const iconWorkType = entry.workType ?? 'study';
                const matched = isStudy
                  ? matchSubjectInModules(
                      `${entry.title} ${entry.notes ?? ''}`,
                      modules,
                      entry.subjectId
                    )
                  : null;
                const swatchHex = isStudy
                  ? getSubjectWorkHex(iconWorkType, matched?.subject, matched?.module)
                  : undefined;
                const shortCode = matched?.subject.code ?? (entry.workType === 'submission' ? entry.notes : undefined);
                const dateLabel = formatHistoryShortDate(entry.completedAt);

                return (
                  <li
                    key={`${entry.id}-${entry.completedAt}`}
                    className="group flex items-center gap-2.5 py-2 min-w-0 transition-colors hover:bg-[#FAFAFA] dark:hover:bg-[#171B25] -mx-2 px-2 rounded-md"
                  >
                    {isStudy ? (
                      <WorkTypeIcon
                        workType={iconWorkType}
                        color={swatchHex}
                        className="w-3.5 h-3.5 shrink-0 opacity-85"
                      />
                    ) : (
                      <Check
                        aria-hidden="true"
                        strokeWidth={2.75}
                        className="w-3.5 h-3.5 text-[#71717A] dark:text-[#8B8B96] shrink-0"
                      />
                    )}

                    <span className="text-[12.5px] leading-snug line-through text-[#52525B] dark:text-[#A1A1AA] truncate flex-1 min-w-0">
                      {entry.title}
                    </span>

                    <div className="flex items-center gap-1.5 text-[11px] text-[#71717A] dark:text-[#8B8B96] whitespace-nowrap shrink-0 tabular-nums">
                      {shortCode && <span>{shortCode}</span>}
                      {shortCode && dateLabel && <span aria-hidden="true">·</span>}
                      {dateLabel && <span>{dateLabel}</span>}
                      {isStudy && onRescheduleEntry && (
                        <button
                          type="button"
                          onClick={() => onRescheduleEntry(entry)}
                          data-testid={`history-reschedule-btn-${entry.id}`}
                          aria-label={`Schedule "${entry.title}" again`}
                          title="Schedule again"
                          className="h-6 w-6 ml-0.5 inline-flex items-center justify-center rounded-md text-[#3F5E78] dark:text-[#8FB4D4] opacity-80 hover:opacity-100 hover:bg-[#F4F4F5] dark:hover:bg-[#1E222D] transition-all cursor-pointer"
                        >
                          <CalendarPlus className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {onDeleteEntry && (
                        <button
                          type="button"
                          onClick={() => onDeleteEntry(entry)}
                          aria-label={`Delete "${entry.title}" from history`}
                          className="h-6 w-6 ml-0.5 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#8B8B96] opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 hover:text-[#B91C1C] dark:hover:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#7F1D1D]/30 transition-all cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
