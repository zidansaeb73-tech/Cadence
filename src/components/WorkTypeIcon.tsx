import { BookOpen, GraduationCap, PenLine } from 'lucide-react';
import type { StudyWorkType } from '../types';

interface IconProps {
  className?: string;
  color?: string;
}

/**
 * Crisp checkered finish-line flag icon used across the schedule, checklists,
 * and Upcoming deadlines to denote Canvas/academic Submissions.
 */
export function FinishFlagIcon({ className = 'w-3 h-3', color }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
      style={color ? { color } : undefined}
    >
      {/* Flagpole */}
      <path
        d="M2.5 2V14"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* Flag outline */}
      <rect
        x="3.2"
        y="2.4"
        width="10.3"
        height="7.2"
        rx="1"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      {/* Checkered finish pattern (3x2) */}
      <rect x="3.8" y="3" width="3" height="3" fill="currentColor" />
      <rect x="9.8" y="3" width="3" height="3" fill="currentColor" />
      <rect x="6.8" y="6" width="3" height="3" fill="currentColor" />
    </svg>
  );
}

export function WorkTypeIcon({
  workType,
  className = 'w-3 h-3',
  color,
}: {
  workType: StudyWorkType;
  className?: string;
  color?: string;
}) {
  const style = color ? { color } : undefined;
  if (workType === 'submission') {
    return <FinishFlagIcon className={className} color={color} />;
  }
  if (workType === 'assignment') {
    return <PenLine aria-hidden="true" className={className} style={style} strokeWidth={2.2} />;
  }
  if (workType === 'test') {
    return <GraduationCap aria-hidden="true" className={className} style={style} strokeWidth={2.2} />;
  }
  return <BookOpen aria-hidden="true" className={className} style={style} strokeWidth={2.2} />;
}
