import { useMemo, useState } from 'react';
import { History } from 'lucide-react';
import type { WeeklyProgressSummary } from '../utils/schedule';

interface OverallProgressCardProps {
  summary: WeeklyProgressSummary;
  weekDates: Date[];
  todayKey: string;
  onOpenHistory?: () => void;
}

function computeNiceMax(rawMax: number): { maxVal: number; ticks: number[] } {
  if (rawMax <= 4) return { maxVal: 4, ticks: [0, 2, 4] };
  if (rawMax <= 8) return { maxVal: 8, ticks: [0, 2, 4, 6, 8] };
  const step = Math.ceil(rawMax / 4 / 2) * 2;
  const maxVal = step * 4;
  return { maxVal, ticks: [0, step, step * 2, step * 3, maxVal] };
}

export function OverallProgressCard({
  summary,
  todayKey,
  onOpenHistory,
}: OverallProgressCardProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const { maxVal, ticks } = useMemo(() => {
    const peak = Math.max(0, ...summary.days.map((d) => d.total));
    return computeNiceMax(peak);
  }, [summary.days]);

  // Fixed bar chart SVG coordinate frame
  const chartW = 360;
  const chartH = 190;
  const padLeft = 28;
  const padRight = 10;
  const padTop = 14;
  const padBottom = 26;
  const plotW = chartW - padLeft - padRight;
  const plotH = chartH - padTop - padBottom;
  const slotW = plotW / 7;
  const barW = Math.min(26, slotW * 0.54);

  // Donut ring geometry rendered in a responsive SVG frame
  const ringSize = 112;
  const strokeWidth = 10;
  const radius = (ringSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const progressRatio = Math.max(0, Math.min(1, summary.percentage / 100));
  const dashOffset = circumference * (1 - progressRatio);

  const hoveredDay = hoveredIndex !== null ? summary.days[hoveredIndex] : null;

  return (
    <section
      aria-label="Overall Progress"
      className="@container h-full bg-white dark:bg-[#13161E] border border-[#E5E5E3] dark:border-[#232734] rounded-xl flex flex-col overflow-hidden"
    >
      {/* Simplified Header matching Mindset */}
      <div className="px-4 sm:px-5 min-h-[44px] py-2 border-b border-[#EAEAE8] dark:border-[#232734] flex items-center justify-between gap-2 shrink-0">
        <h2 className="text-[14px] font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] whitespace-nowrap">
          Progress
        </h2>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-3 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="w-2 h-2 rounded-[2px] bg-[#2E7D5B] dark:bg-[#4B9A77]"
                aria-hidden="true"
              />
              Done
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="w-2 h-2 rounded-[2px] bg-[#E6E6E4] dark:bg-[#2E3444]"
                aria-hidden="true"
              />
              Remaining
            </span>
          </div>

          {onOpenHistory && (
            <button
              type="button"
              onClick={onOpenHistory}
              data-testid="open-progress-history-btn"
              aria-label="Progress history"
              title="Progress history"
              className="h-9 w-9 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] transition-colors shrink-0 cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Container-responsive body: stacks cleanly on narrow cards, balanced side-by-side when wide */}
      <div className="px-4 sm:px-5 py-4 flex-1 min-h-[248px] flex flex-col @[390px]:flex-row items-center justify-center gap-4">
        <div className="relative flex-1 w-full h-full min-h-[176px] @[390px]:min-h-[210px] min-w-0 flex items-center">
          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            preserveAspectRatio="xMidYMid meet"
            className="w-full h-full max-h-[260px] overflow-visible"
            role="img"
            aria-label={`Weekly task completion bar chart: ${summary.totalCompleted} of ${summary.totalItems} completed`}
            onMouseLeave={() => setHoveredIndex(null)}
          >
            {ticks.map((tick) => {
              const y = padTop + plotH - (tick / maxVal) * plotH;
              return (
                <g key={tick}>
                  <line
                    x1={padLeft}
                    x2={chartW - padRight}
                    y1={y}
                    y2={y}
                    className={
                      tick === 0
                        ? 'stroke-[#D4D4D8] dark:stroke-[#2E3444]'
                        : 'stroke-[#EFEFED] dark:stroke-[#1E222D]'
                    }
                    strokeWidth={1}
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    className="fill-[#71717A] dark:fill-[#8B93A7] font-mono text-[10px] tabular-nums select-none"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {summary.days.map((day, idx) => {
              const cx = padLeft + slotW * idx + slotW / 2;
              const x = cx - barW / 2;
              const completedH = (day.completed / maxVal) * plotH;
              const remainingH = (day.remaining / maxVal) * plotH;
              const completedY = padTop + plotH - completedH;
              const remainingY = completedY - remainingH;
              const isToday = day.dateKey === todayKey;
              const isHovered = hoveredIndex === idx;

              return (
                <g
                  key={day.dateKey}
                  className="cursor-default"
                  onMouseEnter={() => setHoveredIndex(idx)}
                >
                  <rect
                    x={padLeft + slotW * idx + 2}
                    y={padTop}
                    width={slotW - 4}
                    height={plotH}
                    rx={6}
                    className={`transition-colors duration-150 ${
                      isHovered
                        ? 'fill-[#F4F4F3] dark:fill-[#1A1F2B]'
                        : 'fill-transparent'
                    }`}
                  />

                  {day.completed > 0 && (
                    <rect
                      x={x}
                      y={completedY}
                      width={barW}
                      height={Math.max(2, completedH)}
                      rx={day.remaining > 0 ? 0 : 4}
                      className="cadence-progress-bar fill-[#2E7D5B] dark:fill-[#4B9A77]"
                    />
                  )}

                  {day.remaining > 0 && (
                    <rect
                      x={x}
                      y={remainingY}
                      width={barW}
                      height={Math.max(2, remainingH)}
                      rx={4}
                      className="cadence-progress-bar fill-[#E6E6E4] dark:fill-[#2D3343]"
                    />
                  )}

                  {day.completed > 0 && day.remaining > 0 && (
                    <rect
                      x={x}
                      y={completedY}
                      width={barW}
                      height={Math.min(4, Math.max(2, completedH))}
                      className="cadence-progress-bar fill-[#2E7D5B] dark:fill-[#4B9A77] pointer-events-none"
                    />
                  )}

                  <text
                    x={cx}
                    y={chartH - 8}
                    textAnchor="middle"
                    className={`text-[11px] select-none ${
                      isToday
                        ? 'fill-[#3F5E78] dark:fill-[#8FB4D4] font-semibold'
                        : isHovered
                        ? 'fill-[#18181B] dark:fill-[#F4F4F5] font-medium'
                        : 'fill-[#71717A] dark:fill-[#9CA3AF]'
                    }`}
                  >
                    {day.dayLabel}
                  </text>
                </g>
              );
            })}
          </svg>

          {hoveredDay && (
            <div
              key={hoveredDay.dateKey}
              role="status"
              className="cadence-tooltip-in pointer-events-none absolute top-0 right-1 h-6 inline-flex items-center gap-1.5 rounded-md border border-[#E4E4E7] dark:border-[#2C3242] bg-white/95 dark:bg-[#191D27]/95 px-2 text-[11px] font-mono text-[#18181B] dark:text-[#F4F4F5] tabular-nums"
            >
              <span className="font-sans font-semibold">{hoveredDay.dayLabel}</span>
              <span className="text-[#A1A1AA]">·</span>
              <span className="text-[#2E7D5B] dark:text-[#6BC49C] font-medium">
                {hoveredDay.completed} done
              </span>
              <span className="text-[#A1A1AA]">·</span>
              <span className="text-[#71717A] dark:text-[#A1A1AA]">
                {hoveredDay.remaining} left
              </span>
            </div>
          )}
        </div>

        {/* Always-visible responsive completion ring */}
        <div className="w-full @[390px]:w-[126px] @[520px]:w-[146px] shrink-0 flex flex-row @[390px]:flex-col items-center justify-center gap-3 @[390px]:gap-0 pt-3 @[390px]:pt-0 @[390px]:pl-4 border-t @[390px]:border-t-0 @[390px]:border-l border-[#EAEAE8] dark:border-[#232734]">
          <div className="relative w-[68px] h-[68px] @[390px]:w-[98px] @[390px]:h-[98px] @[520px]:w-[112px] @[520px]:h-[112px] shrink-0">
            <svg
              viewBox={`0 0 ${ringSize} ${ringSize}`}
              className="w-full h-full -rotate-90"
              aria-hidden="true"
            >
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={radius}
                fill="none"
                strokeWidth={strokeWidth}
                className="stroke-[#EAEAE8] dark:stroke-[#262B38]"
              />
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={radius}
                fill="none"
                strokeWidth={strokeWidth}
                strokeLinecap={progressRatio >= 0.999 ? 'butt' : 'round'}
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className={`cadence-progress-ring stroke-[#2E7D5B] dark:stroke-[#4B9A77] ${
                  summary.totalCompleted > 0 ? 'opacity-100' : 'opacity-0'
                }`}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span
                data-testid="overall-progress-percent"
                className="font-mono text-[15px] @[390px]:text-[19px] @[520px]:text-[21px] leading-none font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] tabular-nums"
              >
                {summary.percentage}%
              </span>
            </div>
          </div>
          <p
            data-testid="overall-progress-fraction"
            className="@[390px]:mt-2.5 text-[11.5px] font-mono font-medium text-[#52525B] dark:text-[#A1A1AA] tabular-nums whitespace-nowrap"
          >
            {summary.totalCompleted} / {summary.totalItems} done
          </p>
        </div>
      </div>
    </section>
  );
}
