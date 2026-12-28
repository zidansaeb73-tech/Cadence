import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, History } from 'lucide-react';
import type { MindsetLogEntry } from '../types';
import {
  buildMonotoneCubicPath,
  getWeekDates,
  toLocalDateKey,
  type ChartPoint,
} from '../utils/schedule';

interface MindsetTrackerCardProps {
  logs: MindsetLogEntry[];
  weekDates: Date[];
  todayKey: string;
  onSaveLog: (entry: Omit<MindsetLogEntry, 'updatedAt'>) => void;
  onOpenHistory: () => void;
}

// Harmonized directly with Google Calendar's calm palette (rose '4', sage '2', cobalt '9')
const METRICS = [
  { key: 'energy', label: 'Energy', color: '#A94942' },
  { key: 'focus', label: 'Focus', color: '#2E7D5B' },
  { key: 'motivation', label: 'Motivation', color: '#2B5B9E' },
] as const;

type MetricKey = (typeof METRICS)[number]['key'];

const SCORE_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const Y_TICKS = [0, 2, 4, 6, 8, 10] as const;

function formatCompactWeekRange(dates: Date[]): string {
  if (dates.length < 7) return '';
  const first = dates[0];
  const last = dates[6];
  const fmt = (d: Date) =>
    d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `${fmt(first)} – ${fmt(last)}`;
}

function buildSegmentedPaths(points: Array<ChartPoint | null>): string[] {
  const runs: ChartPoint[][] = [];
  let current: ChartPoint[] = [];

  for (const pt of points) {
    if (pt) {
      current.push(pt);
    } else if (current.length > 0) {
      runs.push(current);
      current = [];
    }
  }
  if (current.length > 0) {
    runs.push(current);
  }

  return runs
    .filter((run) => run.length >= 2)
    .map((run) => buildMonotoneCubicPath(run));
}

export function MindsetTrackerCard({
  logs,
  weekDates,
  todayKey,
  onSaveLog,
  onOpenHistory,
}: MindsetTrackerCardProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [savedToast, setSavedToast] = useState(false);
  const [weekOffset, setWeekOffset] = useState(0);

  const logsByDate = useMemo(() => {
    const map = new Map<string, MindsetLogEntry>();
    for (const entry of logs) {
      map.set(entry.date, entry);
    }
    return map;
  }, [logs]);

  const todayEntry = logsByDate.get(todayKey);

  const [draft, setDraft] = useState<{
    energy: number;
    focus: number;
    motivation: number;
  }>(() => ({
    energy: todayEntry?.energy ?? 5,
    focus: todayEntry?.focus ?? 5,
    motivation: todayEntry?.motivation ?? 5,
  }));

  useEffect(() => {
    const entry = logsByDate.get(todayKey);
    setDraft({
      energy: entry?.energy ?? 5,
      focus: entry?.focus ?? 5,
      motivation: entry?.motivation ?? 5,
    });
  }, [todayKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!todayEntry) return;
    setDraft({
      energy: todayEntry.energy,
      focus: todayEntry.focus,
      motivation: todayEntry.motivation,
    });
  }, [todayEntry]);

  useEffect(() => {
    if (!savedToast) return;
    const timer = window.setTimeout(() => setSavedToast(false), 1600);
    return () => window.clearTimeout(timer);
  }, [savedToast]);

  const displayedWeekDates = useMemo(() => {
    if (weekOffset === 0) return weekDates;
    const base = weekDates[0] ? new Date(weekDates[0]) : new Date(`${todayKey}T12:00:00`);
    base.setDate(base.getDate() + weekOffset * 7);
    return getWeekDates(base);
  }, [weekDates, weekOffset, todayKey]);

  const weekDays = useMemo(
    () =>
      displayedWeekDates.map((dt) => {
        const key = toLocalDateKey(dt);
        return {
          key,
          label: DAY_SHORT[dt.getDay()],
          entry: logsByDate.get(key) ?? null,
          isToday: key === todayKey,
        };
      }),
    [displayedWeekDates, logsByDate, todayKey]
  );

  // Fixed SVG coordinate frame
  const chartW = 500;
  const chartH = 180;
  const padLeft = 28;
  const padRight = 18;
  const padTop = 12;
  const padBottom = 26;
  const plotW = chartW - padLeft - padRight;
  const plotH = chartH - padTop - padBottom;

  const getX = (idx: number) => padLeft + (plotW / 6) * idx;
  const getY = (val: number) =>
    padTop + plotH - (Math.max(0, Math.min(10, val)) / 10) * plotH;

  const seriesData = useMemo(
    () =>
      METRICS.map((metric) => {
        const points = weekDays.map((day, idx) =>
          day.entry
            ? { x: getX(idx), y: getY(day.entry[metric.key]) }
            : null
        );
        return {
          ...metric,
          points,
          paths: buildSegmentedPaths(points),
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [weekDays]
  );

  const hoveredDay = hoveredIndex !== null ? weekDays[hoveredIndex] : null;
  const hasAnyLog = weekDays.some((d) => d.entry !== null);

  const handleScoreChange = (metricKey: MetricKey, value: number) => {
    const nextDraft = { ...draft, [metricKey]: value };
    setDraft(nextDraft);
    if (todayEntry) {
      onSaveLog({
        date: todayKey,
        ...nextDraft,
      });
      setSavedToast(true);
    }
  };

  const handleSaveToday = () => {
    onSaveLog({
      date: todayKey,
      energy: draft.energy,
      focus: draft.focus,
      motivation: draft.motivation,
    });
    setSavedToast(true);
  };

  return (
    <section
      aria-label="Mindset Tracker"
      className="@container h-full bg-white dark:bg-[#13161E] border border-[#E5E5E3] dark:border-[#232734] rounded-xl flex flex-col overflow-hidden"
    >
      {/* Simplified Header: Title + Week Arrows | Legend + History Icon */}
      <div className="px-4 sm:px-5 min-h-[44px] py-2 border-b border-[#EAEAE8] dark:border-[#232734] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <h2 className="text-[14px] font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5] whitespace-nowrap">
            Mindset
          </h2>
          <div className="flex items-center gap-0.5 ml-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setHoveredIndex(null);
                setWeekOffset((prev) => prev - 1);
              }}
              aria-label="Previous week"
              data-testid="mindset-prev-week"
              className="h-8 w-8 sm:h-6 sm:w-6 inline-flex items-center justify-center rounded text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setHoveredIndex(null);
                setWeekOffset((prev) => Math.min(0, prev + 1));
              }}
              disabled={weekOffset === 0}
              aria-label="Next week"
              data-testid="mindset-next-week"
              className="h-8 w-8 sm:h-6 sm:w-6 inline-flex items-center justify-center rounded text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div
            aria-hidden={weekOffset === 0}
            className={`inline-grid overflow-hidden transition-[grid-template-columns,opacity,transform,margin] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
              weekOffset === 0
                ? 'grid-cols-[0fr] opacity-0 -translate-x-1 scale-95 mr-0 pointer-events-none'
                : 'grid-cols-[1fr] opacity-100 translate-x-0 scale-100 mr-1.5'
            }`}
          >
            <div className="min-w-0 overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  setHoveredIndex(null);
                  setWeekOffset(0);
                }}
                tabIndex={weekOffset === 0 ? -1 : 0}
                disabled={weekOffset === 0}
                aria-label="Today"
                title="Today"
                data-testid="mindset-today-btn"
                className="h-8 sm:h-7 px-2.5 text-xs font-medium rounded-md border border-[#E4E4E7] dark:border-[#2A2F3D] bg-transparent text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F5] dark:hover:bg-[#1E222D] active:scale-[0.96] transition-[background-color,color,transform] duration-150 whitespace-nowrap cursor-pointer"
              >
                Today
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden @[400px]:flex items-center gap-2.5 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
            {METRICS.map((m) => (
              <span key={m.key} className="inline-flex items-center gap-1 whitespace-nowrap">
                <span
                  className="w-2 h-2 rounded-[2px] shrink-0"
                  style={{ backgroundColor: m.color }}
                  aria-hidden="true"
                />
                <span>{m.label}</span>
              </span>
            ))}
          </div>

          <button
            type="button"
            onClick={onOpenHistory}
            data-testid="open-mindset-history-btn"
            aria-label="Average mindset by day of week"
            title="Weekday averages"
            className="h-9 w-9 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md text-[#71717A] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D] transition-colors shrink-0 cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Fluid Chart Viewport filling card height cleanly */}
      <div className="px-3 sm:px-4 pt-2.5 pb-3 flex-1 min-h-[196px] flex flex-col justify-center gap-1.5">
        <div className="flex @[400px]:hidden items-center justify-center gap-3 text-[10.5px] text-[#52525B] dark:text-[#A1A1AA] shrink-0">
          {METRICS.map((m) => (
            <span key={m.key} className="inline-flex items-center gap-1 whitespace-nowrap">
              <span
                className="w-2 h-2 rounded-[2px] shrink-0"
                style={{ backgroundColor: m.color }}
                aria-hidden="true"
              />
              <span>{m.label}</span>
            </span>
          ))}
        </div>
        <div className="relative w-full h-full min-h-[176px] max-h-[280px]">
          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            preserveAspectRatio="xMidYMid meet"
            className="w-full h-full overflow-visible"
            role="img"
            aria-label="Weekly mindset chart showing Energy, Focus, and Motivation scores from 1 to 10"
            onMouseLeave={() => setHoveredIndex(null)}
          >
            {Y_TICKS.map((tick) => {
              const y = getY(tick);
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

            {hoveredIndex !== null && (
              <line
                x1={getX(hoveredIndex)}
                x2={getX(hoveredIndex)}
                y1={padTop}
                y2={padTop + plotH}
                className="stroke-[#D4D4D8] dark:stroke-[#32394A]"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            )}

            {seriesData.map((series) =>
              series.paths.map((d, pathIdx) => (
                <path
                  key={`${series.key}-${pathIdx}`}
                  d={d}
                  fill="none"
                  stroke={series.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))
            )}

            {seriesData.map((series) =>
              series.points.map((pt, idx) => {
                if (!pt) return null;
                const isHovered = hoveredIndex === idx;
                return (
                  <circle
                    key={`${series.key}-pt-${idx}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={isHovered ? 4 : 2.5}
                    fill={series.color}
                    opacity={isHovered ? 1 : 0}
                    className="stroke-white dark:stroke-[#13161E] pointer-events-none transition-all duration-150 ease-out"
                    strokeWidth={1.75}
                  />
                );
              })
            )}

            {weekDays.map((day, idx) => {
              const cx = getX(idx);
              const hitW = plotW / 6;
              const isHovered = hoveredIndex === idx;
              return (
                <g
                  key={day.key}
                  onMouseEnter={() => setHoveredIndex(idx)}
                  onClick={() => {
                    if (
                      typeof window !== 'undefined' &&
                      window.matchMedia('(hover: none)').matches
                    ) {
                      setHoveredIndex((cur) => (cur === idx ? null : idx));
                    }
                  }}
                >
                  <rect
                    x={cx - hitW / 2}
                    y={padTop}
                    width={hitW}
                    height={plotH + padBottom}
                    fill="transparent"
                  />
                  <text
                    x={cx}
                    y={chartH - 8}
                    textAnchor="middle"
                    className={`text-[11px] select-none ${
                      day.isToday
                        ? 'fill-[#3F5E78] dark:fill-[#8FB4D4] font-semibold'
                        : isHovered
                        ? 'fill-[#18181B] dark:fill-[#F4F4F5] font-medium'
                        : 'fill-[#71717A] dark:fill-[#9CA3AF]'
                    }`}
                  >
                    {day.label}
                  </text>
                </g>
              );
            })}
          </svg>

          {!hasAnyLog && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-5">
              <span className="text-xs text-[#71717A] dark:text-[#9CA3AF]">
                {weekOffset === 0 ? "Log today's check-in below" : 'No check-ins this week'}
              </span>
            </div>
          )}

          {hoveredDay && hoveredDay.entry && (
            <div
              key={hoveredDay.key}
              role="status"
              className="cadence-tooltip-in pointer-events-none absolute top-0 right-1 h-6 rounded-md border border-[#E4E4E7] dark:border-[#2C3242] bg-white/95 dark:bg-[#191D27]/95 px-2 text-[11px] font-mono text-[#18181B] dark:text-[#F4F4F5] tabular-nums inline-flex items-center gap-2.5"
            >
              <span className="font-sans font-semibold">{hoveredDay.label}</span>
              {METRICS.map((m) => (
                <span key={m.key} className="inline-flex items-center gap-1">
                  <span
                    className="w-1.5 h-1.5 rounded-[1.5px]"
                    style={{ backgroundColor: m.color }}
                  />
                  <span>{hoveredDay.entry?.[m.key]}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Adaptive Daily Check-in Bar (automatically logs for today — no Today dropdown!) */}
      <div className="px-3 sm:px-4 py-2.5 min-h-[50px] border-t border-[#EAEAE8] dark:border-[#232734] bg-[#FAFAFA] dark:bg-[#161922] flex flex-col @[430px]:flex-row @[430px]:items-center justify-between gap-2 shrink-0">
        <div className="grid grid-cols-3 gap-1.5 w-full @[430px]:w-auto @[430px]:flex-1 min-w-0">
          {METRICS.map((metric) => (
            <label
              key={metric.key}
              title={metric.label}
              className="flex items-center justify-between gap-1 h-10 sm:h-8 rounded-md border border-[#E4E4E7] dark:border-[#2A2F3D] bg-white dark:bg-[#13161E] pl-2 pr-1 text-[11px] text-[#3F3F46] dark:text-[#D4D4D8] focus-within:border-[#3F5E78] min-w-0 whitespace-nowrap"
            >
              <span className="inline-flex items-center gap-1 min-w-0">
                <span
                  className="w-2 h-2 rounded-[2px] shrink-0"
                  style={{ backgroundColor: metric.color }}
                  aria-hidden="true"
                />
                <span className="font-medium text-[11px] truncate">
                  {metric.key === 'motivation' ? (
                    <>
                      <span className="hidden @[490px]:inline">Motivation</span>
                      <span className="@[490px]:hidden">Motiv.</span>
                    </>
                  ) : (
                    metric.label
                  )}
                </span>
              </span>
              <select
                aria-label={`${metric.label} score for today`}
                data-testid={`mindset-select-${metric.key}`}
                value={draft[metric.key]}
                onChange={(e) =>
                  handleScoreChange(metric.key, Number(e.target.value))
                }
                className="w-[42px] sm:w-[32px] shrink-0 text-right bg-transparent text-[#18181B] dark:text-[#F4F4F5] font-mono font-semibold tabular-nums text-[16px] sm:text-[11.5px] focus:outline-none cursor-pointer"
              >
                {SCORE_OPTIONS.map((score) => (
                  <option
                    key={score}
                    value={score}
                    className="bg-white dark:bg-[#181C26] text-[#18181B] dark:text-[#F4F4F5]"
                  >
                    {score}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>

        <button
          type="button"
          data-testid="mindset-save-btn"
          onClick={handleSaveToday}
          className={`w-full @[430px]:w-auto min-w-[76px] h-10 sm:h-8 px-3 rounded-md border text-xs sm:text-[11.5px] font-medium shrink-0 inline-flex items-center justify-center gap-1 transition-all duration-150 active:scale-[0.97] cursor-pointer whitespace-nowrap ${
            savedToast
              ? 'bg-[#EAF3EE] text-[#18402C] border-[#A7D0BA] dark:bg-[#172B22] dark:text-[#CBE8D8] dark:border-[#2B5340]'
              : todayEntry
              ? 'border-[#E4E4E7] dark:border-[#2A2F3D] bg-white dark:bg-[#13161E] text-[#3F3F46] dark:text-[#D4D4D8] hover:bg-[#F4F4F3] dark:hover:bg-[#1E222D]'
              : 'border-[#18181B] dark:border-[#3F5E78] bg-[#18181B] dark:bg-[#3F5E78] text-white hover:opacity-90'
          }`}
        >
          {savedToast ? (
            <>
              <Check className="w-3 h-3 cadence-check-pop" strokeWidth={2.5} />
              <span>Saved</span>
            </>
          ) : todayEntry ? (
            <span>Save</span>
          ) : (
            <span>Log day</span>
          )}
        </button>
      </div>
    </section>
  );
}
