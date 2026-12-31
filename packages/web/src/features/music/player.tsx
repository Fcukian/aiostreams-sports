import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { currentHost, type YouTubeStream } from '@/lib/hosts';
import { asMade } from '@/lib/playback/original-audio';
import { useSession } from '@/lib/jellyfin/session';
import {
  usePlaybackPrefs,
  type PlaybackPrefs,
} from '@/lib/jellyfin/user-config';
import type { BaseItemDto, SourceInfo } from '@/lib/jellyfin/types';
import { createLive, useLive } from '@/lib/live-value';
import type { PlayerController } from '@/lib/playback/controller';
import type { EngineFactory, VideoFrame } from '@/lib/playback/engine';
import { useNowPlaying } from '@/lib/playback/now-playing';
import { canPlayOn, isMusic, usePlayback } from '@/lib/playback/session';
import { usePlayer } from '@/lib/playback/use-player';
import { useLatest } from '@/hooks/use-latest';
import { ListMenu } from './list-menu';
import { SongMenu, useSongMenuOpen } from './menu';
import type { MusicItem } from './parse';
import { report, useTellsYouTube } from '@/features/youtube/history';
import { useTubeAccount } from '@/features/youtube/account';
import { useSleepStop } from '@/lib/playback/sleep';
import { notePlay } from './plays';
import {
  queueNow,
  songOver,
  step,
  stopMusic,
  swapSong,
  useQueue,
} from './queue';
import { released, videoOf } from './songs';

/*
 * Plays the queue, whatever page is open. It shows nothing itself: the bar and
 * the Now Playing screen draw it, and give a clip its place where one is watched.
 */

const playing = createLive<PlayerController | null>(null);
/** Null while a song loads. */
export const useMusicPlayer = () => useLive(playing);

const watching = createLive(false);
export const useWatching = () => useLive(watching);
export const setWatching = (on: boolean) => watching.set(on);
/** The app's own player has to draw a clip inside a page. */
export const canWatch = canPlayOn;

/** Where the clip goes; `full` covers everything. */
export const videoPlace = createLive<{
  el: HTMLElement;
  full: boolean;
} | null>(null);

const FRESH_MS = 60 * 60_000;
const NEXT_MS = 8_000;
/** One that was skipped sooner isn't one that was liked. */
const HEARD_MS = 30_000;
/** Streams found, for a song that is played again and the one that comes next. */
const found = new Map<
  string,
  { at: number; stream: Promise<YouTubeStream | null> }
>();

function streamOf(id: string): Promise<YouTubeStream | null> {
  const known = found.get(id);
  if (known && Date.now() - known.at < FRESH_MS) return known.stream;
  const stream = (
    currentHost().resolveYouTube?.(id) ?? Promise.resolve(null)
  ).catch(() => null);
  found.set(id, { at: Date.now(), stream });
  if (found.size > 50) found.delete(found.keys().next().value!);
  return stream;
}

export const useVideoOf = (song: MusicItem | undefined, wanted: boolean) =>
  useQuery({
    queryKey: ['youtube-clip', song?.id],
    queryFn: () => videoOf(song!),
    // A clip that was picked is there already.
    enabled: wanted && !!song?.released && !song.clip,
    staleTime: Infinity,
    retry: 1,
  });

export function MusicHost() {
  const playback = usePlayback();
  const queue = useQueue();
  const on = isMusic(playback) && !!queue;
  React.useEffect(() => {
    if (!on) playing.set(null);
  }, [on]);
  return (
    <>
      {on && 'request' in playback! && (
        <Song key={playback.request} song={queue.songs[queue.at]} />
      )}
      <SongMenu />
      <ListMenu />
    </>
  );
}

/** Puts the song itself in the queue, in place of a clip or a chart's name. */
async function settle(song: MusicItem): Promise<MusicItem | null> {
  if (song.released) return song;
  const found = await released(song);
  if (found) swapSong(song.id, found);
  return found;
}

function Song({ song }: { song: MusicItem }) {
  const watch = useWatching() && canWatch();
  const clip = useVideoOf(song, watch);
  const at = React.useRef(0);
  const [id, setId] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (song.released) return;
    let over = false;
    void settle(song).then((found) => !found && !over && songOver(true));
    return () => {
      over = true;
    };
  }, [song]);
  // What plays goes on until its clip, or its song, is found.
  const own = song.released ? song.id : null;
  const wanted = !watch
    ? own
    : (song.clip ??
      (song.video ? song.id : clip.isLoading ? null : (clip.data ?? own)));
  React.useEffect(() => {
    if (wanted) setId(wanted);
  }, [wanted]);
  const [stream, setStream] = React.useState<YouTubeStream & { id: string }>();
  React.useEffect(() => {
    if (!id) return;
    let over = false;
    void streamOf(id).then((found) => {
      if (over) return;
      if (found) setStream({ ...found, id });
      // A clip that won't open leaves the song playing.
      else if (id === song.id) songOver(true);
      else setWatching(false);
    });
    return () => {
      over = true;
    };
  }, [id, song.id]);
  React.useEffect(() => {
    playing.set(null);
    const timer = setTimeout(() => {
      const queue = queueNow();
      const next = queue?.songs[queue.at + 1];
      if (next) void settle(next).then((found) => found && streamOf(found.id));
    }, NEXT_MS);
    return () => clearTimeout(timer);
  }, []);
  const { prefs, isLoading } = usePlaybackPrefs();
  const language = stream?.originalLanguage;
  const played = React.useMemo(
    () => asMade(prefs, language, navigator.language),
    [prefs, language]
  );
  if (!stream || isLoading) return null;
  return (
    <Playing
      key={stream.id}
      song={song}
      id={stream.id}
      url={stream.url}
      at={at}
      prefs={played}
      watch={watch}
    />
  );
}

/** Out of sight, where a song's still picture stays. */
const NOWHERE: VideoFrame = {
  x: 0,
  y: 0,
  width: 160,
  height: 90,
  draggable: false,
  hidden: true,
  animate: false,
  radius: 0,
  bottomRadius: 0,
  subtitles: false,
};
const RADIUS = 12;

function usePlacedFrame(shown: boolean): VideoFrame {
  const place = useLive(videoPlace);
  const [frame, setFrame] = React.useState(NOWHERE);
  React.useLayoutEffect(() => {
    if (!shown || !place) return setFrame(NOWHERE);
    const { el, full } = place;
    const measure = () => {
      const box = el.getBoundingClientRect();
      const next = {
        ...NOWHERE,
        hidden: false,
        x: full ? 0 : box.left,
        y: full ? 0 : box.top,
        width: full ? innerWidth : box.width,
        height: full ? innerHeight : box.height,
        radius: full ? 0 : RADIUS,
        bottomRadius: full ? 0 : RADIUS,
      };
      setFrame((last) =>
        JSON.stringify(last) === JSON.stringify(next) ? last : next
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener('resize', measure);
    document.addEventListener('scroll', measure, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      document.removeEventListener('scroll', measure, true);
    };
  }, [place, shown]);
  return frame;
}

function Playing({
  song,
  id,
  url,
  at,
  prefs,
  watch,
}: {
  song: MusicItem;
  id: string;
  url: string;
  at: React.RefObject<number>;
  prefs: PlaybackPrefs;
  watch: boolean;
}) {
  const { client, user } = useSession();
  const [engines] = React.useState((): EngineFactory[] => [
    currentHost().player!,
  ]);
  const [startMs] = React.useState(at.current);
  // No id, as it is nothing of the server's.
  const item = React.useMemo(
    (): BaseItemDto => ({ Id: '', Name: song.title, Type: 'Audio' }),
    [song.title]
  );
  const source = React.useMemo(
    (): SourceInfo => ({ Name: song.title }),
    [song]
  );
  const player = usePlayer(engines, {
    client,
    item,
    source,
    url,
    startMs,
    onEnded: () => songOver(false),
    prefs,
    thumbnails: false,
  });
  React.useEffect(() => playing.set(player));
  const { playhead } = player;
  React.useEffect(
    () => playhead.subscribe(() => (at.current = playhead.positionMs)),
    [playhead, at]
  );
  useSleepStop(stopMusic);
  const noted = React.useRef(false);
  const userId = user.Id!;
  const signedIn = !!useTubeAccount().data;
  const tells = useTellsYouTube(userId) && signedIn;
  const lengthMs = useLatest(player.state.durationMs);
  React.useEffect(() => {
    if (!tells) return;
    const told = report(client, userId, id);
    const stop = playhead.subscribe(() =>
      told.playing(playhead.positionMs, lengthMs.current)
    );
    return () => {
      stop();
      told.stop();
    };
  }, [tells, client, userId, id, playhead, lengthMs]);
  React.useEffect(
    () =>
      playhead.subscribe(() => {
        if (noted.current || playhead.positionMs < HEARD_MS) return;
        const now = queueNow();
        const playing = now?.songs[now.at];
        if (!playing?.released) return;
        noted.current = true;
        notePlay(userId, playing);
      }),
    [playhead, userId]
  );
  const { error, started } = player.state;
  React.useEffect(() => {
    if (!error) return;
    // Its link may have run out.
    found.delete(id);
    if (id === song.id) songOver(true);
    else setWatching(false);
  }, [error, id, song.id]);
  useNowPlaying(item, player, {
    onStop: stopMusic,
    onNext: () => step(1),
    onPrevious: () => previous(player),
    song: {
      artist: song.by?.name ?? song.lines[0] ?? '',
      artwork: song.picture ?? null,
    },
  });
  const covered = useSongMenuOpen();
  const frame = usePlacedFrame(watch && started && !covered);
  const latest = useLatest(player.setFrame);
  React.useEffect(() => latest.current?.(frame), [frame, latest]);
  React.useEffect(() => () => latest.current?.(null), [latest]);
  return null;
}

const AGAIN_MS = 4_000;

/** The song before, or this one from its start once it is under way. */
export function previous(player: PlayerController | null): void {
  if (player && player.playhead.positionMs > AGAIN_MS) player.seek(0);
  else step(-1);
}
