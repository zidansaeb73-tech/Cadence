import { useEffect, useMemo, useState } from 'react';
import { History, RotateCcw, X } from 'lucide-react';
import type { MindsetLogEntry } from '../types';
import { computeMindsetWeekdayPercentages } from '../utils/schedule';

interface MindsetHistoryModalProps {
  isOpen: boolean;
  logs: MindsetLogEntry[];
  onClose: () => void;
  onResetLogs?: () => void;
}

export function MindsetHistoryModal({
  isOpen,
  logs,
  onClose,
  onResetLogs,
}: MindsetHistoryModalProps) {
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

  const weekdayPercentages = useMemo(
    () => computeMindsetWeekdayPercentages(logs),
    [logs]
  );

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Average mindset by day of week"
      data-testid="mindset-history-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="cadence-backdrop-in fixed inset-0 z-50 bg-[#18181B]/35 dark:bg-black/65 backdrop-blur-[1.5px] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="cadence-sheet-in sm:cadence-modal-in w-full max-w-md sm:max-w-xs bg-white dark:bg-[#13161E] border-t sm:border border-[#E5E5E3] dark:border-[#232734] rounded-t-2xl sm:rounded-xl shadow-xl overflow-hidden">
        <div aria-hidden="true" className="w-9 h-1 rounded-full bg-[#D4D4D8] dark:bg-[#2F3545] mx-auto mt-2 shrink-0 sm:hidden" />
        <div className="px-4 py-3 border-b border-[#EAEAE8] dark:border-[#232734] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <History className="w-3.5 h-3.5 text-[#52525B] dark:text-[#A1A1AA] shrink-0" />
            <h2 className="text-sm font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] truncate">
              Mindset Averages
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close mindset averages"
            className="h-9 w-9 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F5] dark:hover:bg-[#1E222D] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <ul
          className={`px-4 pt-2 divide-y divide-[#F2F2EF] dark:divide-[#1B1F2A] ${
            onResetLogs
              ? 'pb-2'
              : 'pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-2'
          }`}
        >
          {weekdayPercentages.map((row) => (
            <li
              key={row.weekday}
              data-testid={`mindset-avg-${row.label.toLowerCase()}`}
              className="flex items-center justify-between py-2.5 text-[13px]"
            >
              <span className="font-medium text-[#18181B] dark:text-[#F4F4F5]">
                {row.fullLabel}
              </span>
              <span
                className={`font-mono tabular-nums ${
                  row.percentage !== null
                    ? 'font-semibold text-[#18181B] dark:text-[#F4F4F5]'
                    : 'text-[#A1A1AA] dark:text-[#5B6478]'
                }`}
              >
                {row.percentage !== null ? `${row.percentage}%` : '—'}
              </span>
            </li>
          ))}
        </ul>

        {onResetLogs && (
          <div className="px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-2.5 border-t border-[#EAEAE8] dark:border-[#232734] bg-[#FAFAFA] dark:bg-[#161922] flex items-center justify-between gap-2">
            <span className="text-[11px] text-[#71717A] dark:text-[#9CA3AF] truncate">
              {confirmingReset ? 'Clear all mindset logs?' : 'Mindset logs'}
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
                  data-testid="confirm-reset-mindset-btn"
                  onClick={() => {
                    setConfirmingReset(false);
                    onResetLogs();
                  }}
                  className="h-7 px-2.5 text-xs font-medium rounded-md text-white bg-[#B91C1C] hover:bg-[#991B1B] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] transition-colors cursor-pointer"
                >
                  Reset
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid="reset-mindset-btn"
                disabled={logs.length === 0}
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
