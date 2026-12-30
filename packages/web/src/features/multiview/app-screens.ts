import React from 'react';
import { useQueries } from '@tanstack/react-query';
import { useLatest } from '@/hooks/use-latest';
import { tvLayout } from '@/lib/device';
import { currentHost, type MultiviewScreen } from '@/lib/hosts';
import { appLog } from '@/lib/hosts/shell/bridge';
import { usePlaybackInfoOptions } from '@/lib/jellyfin/playback-info';
import { useSession } from '@/lib/jellyfin/session';
import type { BaseItemDto, SourceInfo } from '@/lib/jellyfin/types';
import { marksOf } from '@/features/live-tv/channel-marks';
import { liveHeaders } from '@/lib/playback/engine';
import { everySource } from '@/lib/playback/sources';
import { directUrl, requiredHeaders } from '@/lib/playback/stream';
import type { Rect } from './arrange';
import { FIRST, nextTry, type Try } from './tries';

/** Only the TV app can play more than one at once. */
export const multiviewOffered = (): boolean =>
  tvLayout() && !!currentHost().multiview;

/** Long enough for a slow provider to send its first picture. */
const START_MS = 20_000;
/** Without a picture this long, what was playing is opened again. */
const STALL_MS = 15_000;
/** For a provider to let go of the connection just closed. */
const AGAIN_MS = 2_500;
const PLAYED_MS = 20_000;
const HOLD_MS = 45_000;

/** Several 4K pictures at once are more than most TVs decode, and more than these sizes show. */
const heavy = (source: SourceInfo) =>
  /2160|4k|uhd/i.test(source.aiostreams?.resolution ?? '');
const lightFirst = <T>(list: T[], isHeavy: (one: T) => boolean): T[] => [
  ...list.filter((one) => !isHeavy(one)),
  ...list.filter(isHeavy),
];
export const lightChannels = (channels: BaseItemDto[]): BaseItemDto[] =>
  lightFirst(channels, (c) => marksOf(c).quality === '4K');

export interface Wanted {
  id: string;
  /** The game's channels, the one to play first. */
  channels: BaseItemDto[];
  /** Another starts it over, as a channel is picked by hand. */
  turn: number;
}

export interface Shown {
  state: 'opening' | 'playing' | 'waiting' | 'none' | 'device';
  channel?: BaseItemDto;
  sourceId?: string;
}

interface Running {
  at: Try;
  turn: number;
  /** Times it was opened, which tells one opened again from the last. */
  opens: number;
  /** When its picture came, or 0. */
  since: number;
  waiting: boolean;
}

const fresh = (turn: number): Running => ({
  at: FIRST,
  turn,
  opens: 0,
  since: 0,
  waiting: true,
});

/**
 * Plays `wanted` through the app where `frames` say, the first of them heard.
 * One that fails moves on by itself.
 */
export function useAppScreens(
  wanted: Wanted[],
  frames: Rect[],
  {
    onClosed,
    onStruggling,
  }: { onClosed(): void; /** The device drops frames. */ onStruggling(): void }
): Shown[] {
  const { client } = useSession();
  const optionsOf = usePlaybackInfoOptions();
  const [running, setRunning] = React.useState<Record<string, Running>>({});
  const of = (want: Wanted): Running => {
    const now = running[want.id];
    return now?.turn === want.turn ? now : fresh(want.turn);
  };
  const infos = useQueries({
    queries: wanted.map((want) => {
      const channel = want.channels[of(want).at.channel];
      return {
        ...optionsOf(channel?.Id ?? '', undefined, { full: true }),
        enabled: !!channel,
        retry: 1,
      };
    }),
  });
  const screens = wanted.map((want, i) => {
    const now = of(want);
    const channel = want.channels[now.at.channel];
    const copies = lightFirst(everySource(infos[i].data), heavy);
    const source = copies[now.at.copy];
    return {
      want,
      now,
      channel,
      copies,
      source,
      unread: infos[i].isError || (infos[i].isSuccess && !source),
    };
  });

  const latest = useLatest({ screens, onClosed, onStruggling });
  const tokenOf = (s: (typeof screens)[number]) =>
    `${s.source?.Id}|${s.now.turn}|${s.now.opens}`;
  const tokens = React.useRef(new Map<string, string>());

  const update = React.useCallback(
    (id: string, edit: (now: Running) => Running) =>
      setRunning((all) => {
        const want = latest.current.screens.find((s) => s.want.id === id)?.want;
        if (!want) return all;
        const now = all[id]?.turn === want.turn ? all[id] : fresh(want.turn);
        return { ...all, [id]: edit(now) };
      }),
    [latest]
  );
  // One taken off starts over if it is put back.
  const ids = wanted.map((want) => want.id).join();
  React.useEffect(() => {
    setRunning((all) =>
      Object.fromEntries(
        Object.entries(all).filter(([id]) =>
          latest.current.screens.some((s) => s.want.id === id)
        )
      )
    );
  }, [ids, latest]);

  /** Those about to be opened again, which another failure says nothing new of. */
  const failing = React.useRef(new Set<string>());
  /* eslint-disable lingui/no-unlocalized-strings -- for the log */
  const fail = React.useCallback(
    (id: string, link: boolean, why: string) => {
      const screen = latest.current.screens.find((s) => s.want.id === id);
      if (!screen || screen.now.at.over || failing.current.has(id)) return;
      const { now, copies, want } = screen;
      const played = !!now.since && Date.now() - now.since > PLAYED_MS;
      const at = nextTry(now.at, {
        link,
        played,
        copies: copies.length,
        channels: want.channels.length,
      });
      appLog(
        'warn',
        `multiview: ${why}; ${at.over ? `giving up (${at.over})` : `trying channel ${at.channel + 1}, copy ${at.copy + 1}`}`
      );
      const { turn } = now;
      const run = () => {
        failing.current.delete(id);
        update(id, (was) =>
          was.turn === turn
            ? { ...was, at, opens: was.opens + 1, since: 0, waiting: true }
            : was
        );
      };
      if (at.over) return run();
      failing.current.add(id);
      update(id, (was) => ({ ...was, waiting: true }));
      setTimeout(run, AGAIN_MS);
    },
    [latest, update]
  );

  const sent = screens.flatMap((s, i): MultiviewScreen[] => {
    const frame = frames[i];
    if (!s.source || !frame || s.now.at.over) return [];
    return [
      {
        id: s.want.id,
        token: tokenOf(s),
        url: directUrl(client, s.channel!.Id!, s.source),
        headers: liveHeaders(requiredHeaders(s.source)),
        main: i === 0,
        ...unzoomed(frame),
      },
    ];
  });
  const message = JSON.stringify(sent);
  React.useEffect(() => {
    const list = JSON.parse(message) as MultiviewScreen[];
    tokens.current = new Map(list.map(({ id, token }) => [id, token]));
    currentHost().multiview?.show(list);
  }, [message]);

  const dropping = React.useRef(0);
  React.useEffect(() => {
    const stop = currentHost().multiview?.listen((m) => {
      if (m.event === 'closed') return latest.current.onClosed();
      const id = m.id ?? '';
      if (tokens.current.get(id) !== m.token) return;
      switch (m.event) {
        case 'playing':
          return update(id, (was) => ({
            ...was,
            since: was.since || Date.now(),
            waiting: false,
          }));
        case 'ready':
          return update(id, (was) => ({ ...was, waiting: !was.since }));
        case 'waiting':
          return update(id, (was) => ({ ...was, waiting: true }));
        case 'ended':
          return fail(id, true, 'it ended');
        case 'failed':
          return fail(id, !!m.link, m.error ?? '');
        case 'frames': {
          const { shown = 0, dropped = 0 } = m;
          if (!dropped || dropped < (shown + dropped) * 0.15) {
            dropping.current = 0;
            return;
          }
          appLog(
            'info',
            `multiview: ${dropped} frames dropped, ${shown} shown`
          );
          if (++dropping.current === 6) latest.current.onStruggling();
          return;
        }
      }
    });
    return () => {
      stop?.();
      currentHost().multiview?.show([]);
    };
  }, [latest, update, fail]);

  // One that never starts, or stops without saying so.
  const watched = screens
    .map(
      (s) =>
        `${s.want.id}|${s.now.waiting}|${s.now.since}|${s.unread}|${s.now.turn}|${s.now.opens}`
    )
    .join();
  React.useEffect(() => {
    const timers = latest.current.screens
      .filter((s) => s.now.waiting && !s.now.at.over)
      .map((s) =>
        setTimeout(
          () =>
            fail(
              s.want.id,
              true,
              s.unread ? 'it has no link' : 'nothing came in time'
            ),
          s.unread ? 0 : s.now.since ? STALL_MS : START_MS
        )
      );
    return () => timers.forEach(clearTimeout);
  }, [watched, latest, fail]);

  /* eslint-enable lingui/no-unlocalized-strings */

  // Every connection may be taken, so a quality check waits.
  const several = wanted.length > 1;
  React.useEffect(() => {
    if (!several) return;
    const hold = (on: boolean) =>
      void client
        .post('/AIOStreams/LiveTv/HoldCheck', { Hold: on })
        .catch(() => undefined);
    hold(true);
    const timer = setInterval(() => hold(true), HOLD_MS);
    return () => {
      clearInterval(timer);
      hold(false);
    };
  }, [client, several]);

  return screens.map(({ now, channel, source }) => ({
    state:
      now.at.over ??
      (!now.since ? 'opening' : now.waiting ? 'waiting' : 'playing'),
    channel,
    sourceId: source?.Id ?? undefined,
  }));
}

/** In the app's own measure, as the player's frame is (lib/hosts/shell/player.ts). */
function unzoomed({ x, y, width, height }: Rect): Rect {
  const zoom = window.visualViewport?.scale ?? 1;
  return {
    x: x * zoom,
    y: y * zoom,
    width: width * zoom,
    height: height * zoom,
  };
}
