import React from 'react';
import { useSession } from '@/lib/jellyfin/session';
import { kept, union, useKept } from '@/lib/kept';
import { useFollows, useGames, type SportsGame } from './sports';

/** A game whose score stays on the picture. */
interface Pin {
  id: string;
  league: string;
  start: number;
  /** When it was first seen over. */
  over?: number;
}

const MOST_PINS = 3;
const HOUR = 3_600_000;
/** Its final score is worth a look, then it makes room. */
const OVER_MS = 2 * 60_000;
const LONGEST_MS = 12 * HOUR;

const stored = kept<Pin[]>(
  'sports-pins',
  'aiostreams-web-sports-pins',
  (here, there) => union(there, here, (pin) => pin.id).slice(-MOST_PINS)
);

const keptPins = (pins: Pin[], now: number): Pin[] =>
  pins.filter(
    (pin) =>
      now - pin.start < LONGEST_MS && !(pin.over && now - pin.over > OVER_MS)
  );

const pinsOf = (userId: string) =>
  keptPins(stored.get(userId) ?? [], Date.now());

export function usePins() {
  const { user } = useSession();
  const userId = user.Id!;
  const pins = useKept(stored, userId, pinsOf);
  const change = (edit: (pins: Pin[]) => Pin[]) =>
    stored.change(userId, (now) => {
      const next = edit(now ?? []);
      return next.length ? next : undefined;
    });
  return {
    pins,
    change,
    pinned: (id: string | undefined) => pins.some((pin) => pin.id === id),
    /** True when it now is; the oldest makes room for a fourth. */
    toggle({ id, league, start }: SportsGame): boolean {
      const on = !pins.some((pin) => pin.id === id);
      change((now) =>
        [
          ...now.filter((pin) => pin.id !== id),
          ...(on ? [{ id, league, start }] : []),
        ].slice(-MOST_PINS)
      );
      return on;
    },
  };
}

/** The pinned games being played, read again as the scores move. */
export function usePinnedGames(): SportsGame[] {
  const { pins, change } = usePins();
  const { follows } = useFollows();
  const starts = pins.map((pin) => pin.start);
  const [from, to] = pins.length
    ? [Math.min(...starts) - HOUR, Math.max(...starts) + 24 * HOUR]
    : [0, 0];
  const { data } = useGames(
    follows.hideScores ? [] : [...new Set(pins.map((pin) => pin.league))],
    from,
    to
  );
  const games = pins.flatMap(
    (pin) => data?.games.find((game) => game.id === pin.id) ?? []
  );
  const latest = React.useRef({ pins, games, change });
  latest.current = { pins, games, change };
  const any = pins.length > 0;
  React.useEffect(() => {
    if (!any) return;
    const tidy = () => {
      const { pins, games, change } = latest.current;
      const now = Date.now();
      const tidied = (all: Pin[]) =>
        keptPins(
          all.map((pin) => {
            const game = games.find((g) => g.id === pin.id);
            if (!game) return pin;
            const over = game.state === 'post' || game.off;
            if (over) return pin.over ? pin : { ...pin, over: now };
            const { over: _over, ...playing } = pin;
            return pin.over ? playing : pin;
          }),
          now
        );
      const next = tidied(pins);
      if (next.length !== pins.length || next.some((p, i) => p !== pins[i]))
        change(tidied);
    };
    tidy();
    const timer = setInterval(tidy, 15_000);
    return () => clearInterval(timer);
  }, [any, data]);
  return follows.hideScores ? [] : games.filter((game) => game.state !== 'pre');
}
