import React from 'react';
import { createLive, useLive } from '@/lib/live-value';
import { useLatest } from '@/hooks/use-latest';

const MINUTE = 60_000;

/** When what plays is to stop, and which choice that was. */
export interface Sleep {
  pick: string;
  at: number;
}

const sleep = createLive<Sleep | null>(null);
const stops = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

/** Stays set as one title follows another, until it is up or turned off. */
export function sleepAt(next: Sleep | null): void {
  clearTimeout(timer);
  sleep.set(next);
  if (!next) return;
  timer = setTimeout(
    () => {
      sleep.set(null);
      for (const stop of [...stops]) stop();
    },
    Math.max(0, next.at - Date.now())
  );
}

export const useSleep = () => useLive(sleep);

/** Stops this player when the time is up. */
export function useSleepStop(stop: () => void): void {
  const latest = useLatest(stop);
  React.useEffect(() => {
    const run = () => latest.current();
    stops.add(run);
    return () => {
      stops.delete(run);
    };
  }, [latest]);
}

/** Runs a minute ahead, while there is time to turn it off. */
export function useSleepWarning(warn: () => void): void {
  const at = useSleep()?.at;
  const latest = useLatest(warn);
  React.useEffect(() => {
    const left = at === undefined ? 0 : at - Date.now() - MINUTE;
    if (left <= 0) return;
    const timer = setTimeout(() => latest.current(), left);
    return () => clearTimeout(timer);
  }, [at, latest]);
}
