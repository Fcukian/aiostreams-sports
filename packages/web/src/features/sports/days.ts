import { t } from '@lingui/core/macro';
import { dayLabel } from '@/lib/format';

/** What a week of games is, around today. */
export const DAYS_BACK = 1;
export const DAYS_AHEAD = 6;

/** Midnight that many days from today, in the viewer's own time. */
export function dayAt(offset: number): number {
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  return day.setDate(day.getDate() + offset);
}

export function dayName(offset: number): string {
  if (offset === 0) return t`Today`;
  if (offset === 1) return t`Tomorrow`;
  if (offset === -1) return t`Yesterday`;
  return dayLabel(new Date(dayAt(offset)).toISOString());
}

/** Days from today, by the calendar. */
export const dayOffset = (at: number) =>
  Math.round((new Date(at).setHours(0, 0, 0, 0) - dayAt(0)) / 86_400_000);
