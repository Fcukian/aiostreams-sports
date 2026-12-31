import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import {
  LuChevronDown,
  LuEllipsisVertical,
  LuListPlus,
  LuMaximize,
} from 'react-icons/lu';
import { Button } from '@aiostreams/ui/button';
import { LoadingSpinner } from '@aiostreams/ui/loading-spinner';
import { Modal } from '@aiostreams/ui/modal';
import { TextInput } from '@aiostreams/ui/text-input';
import { cn } from '@aiostreams/ui/core/styling';
import { pageDrawsWindowButtons } from '@/components/shell/window-controls';
import { PillTabs } from '@/components/pill-tabs';
import { currentHost } from '@/lib/hosts';
import { topDialog } from '@/lib/input/focus';
import { useLatest } from '@/hooks/use-latest';
import { askMusic } from '@/features/youtube/account';
import { goBackInApp, navigate, to } from '@/lib/paths';
import { usePlayhead } from '@/lib/playback/playhead';
import { isMusic, usePlayback } from '@/lib/playback/session';
import type { PlayerController } from '@/lib/playback/controller';
import { RoundButton, SongTime, Transport } from './controls';
import { fitsTimes, lineAt, lyricsOf, secondsOf, type Lyrics } from './lyrics';
import { useMusicLibrary } from './library';
import { openSongMenu } from './menu';
import { Rows } from './cards';
import { Art, Heart, largePicture, SongRow } from './parts';
import { parseMusic, relatedPage, type MusicItem } from './parse';
import {
  canWatch,
  setWatching,
  useMusicPlayer,
  useVideoOf,
  useWatching,
  videoPlace,
} from './player';
import { moveTo, useQueue } from './queue';
import { SleepButton } from './sleep';

const SIDES = ['lyrics', 'queue', 'related'] as const;
type Side = (typeof SIDES)[number];
/** Following the song stops this long for whoever scrolls the words. */
const READING_MS = 4_000;
/** Lines are read a moment before they are sung. */
const EARLY_MS = 250;

/** The song that plays, over the whole app, as a phone's music app has it. */
export function NowPlaying() {
  const queue = useQueue();
  const on = isMusic(usePlayback()) && !!queue;
  const leave = () => goBackInApp(to.music());
  React.useEffect(() => {
    // Nothing plays any more, or never did, as after a reload.
    if (!on) leave();
  }, [on]);
  if (!on) return null;
  return createPortal(
    <Screen song={queue.songs[queue.at]} onLeave={leave} />,
    document.body
  );
}

function Screen({ song, onLeave }: { song: MusicItem; onLeave(): void }) {
  const [side, setSide] = React.useState<Side>('lyrics');
  const [full, setFull] = React.useState(false);
  const player = useMusicPlayer();
  const { signedIn } = useMusicLibrary();
  const root = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const before = document.activeElement;
    root.current!.querySelector<HTMLElement>('[data-nav-start]')?.focus();
    return () => (before as HTMLElement | null)?.focus?.();
  }, []);
  const watch = useWatching() && canWatch();
  const clip = useVideoOf(song, watch);
  const noClip =
    watch && !song.clip && !song.video && clip.isSuccess && !clip.data;
  const showsClip = watch && !noClip;
  React.useEffect(() => {
    if (!showsClip) setFull(false);
  }, [showsClip]);
  // Back comes as Escape to whatever dialog is on top, as this counts as one.
  // Caught first, as a menu over it closes before the press gets here.
  const back = useLatest(() => (full ? setFull(false) : onLeave()));
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || topDialog() !== root.current) return;
      e.preventDefault();
      e.stopPropagation();
      back.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [back]);
  useFullVideo(full, player, () => setFull(false));
  const cover = largePicture(song.picture);
  const { by, album } = song;
  const leaveFor = (list: string) =>
    navigate(to.music(undefined, { list }), { replace: true });
  return (
    <div
      ref={root}
      role="dialog"
      aria-modal
      aria-label={t`Now playing`}
      data-state="open"
      data-ui="now-playing"
      className={cn(
        'fixed inset-0 z-50 flex flex-col overflow-hidden bg-gray-950 pb-[max(1rem,env(safe-area-inset-bottom))]',
        // Below the window's own buttons, where the page has them.
        pageDrawsWindowButtons()
          ? 'pt-11'
          : 'pt-[max(1rem,env(safe-area-inset-top))]'
      )}
    >
      {/* A cover of a few pixels blurs itself, which costs a TV nothing. */}
      {song.picture && (
        <img
          src={song.picture.replace(/=w\d+-h\d+/, '=w32-h32')}
          alt=""
          referrerPolicy="no-referrer"
          className="absolute inset-0 size-full scale-110 object-cover opacity-40 blur-2xl [[data-tv]_&]:blur-none"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/30 to-black/80" />
      <div className="relative flex flex-none items-center justify-between gap-4 px-6">
        <RoundButton label={t`Close`} onClick={onLeave}>
          <LuChevronDown />
        </RoundButton>
        {canWatch() && (
          <PillTabs
            name="music-mode"
            pick="press"
            options={[
              { value: 'song', label: t`Song` },
              { value: 'video', label: t`Video` },
            ]}
            value={watch ? 'video' : 'song'}
            onChange={(next) => setWatching(next === 'video')}
          />
        )}
        <div className="flex">
          <SleepButton />
          <RoundButton label={t`More`} onClick={() => openSongMenu({ song })}>
            <LuEllipsisVertical />
          </RoundButton>
        </div>
      </div>
      <div className="relative mx-auto flex min-h-0 w-full max-w-7xl flex-1 flex-col gap-6 px-6 pt-4 lg:flex-row lg:gap-12">
        <div
          className={cn(
            'mx-auto flex w-full flex-none flex-col justify-center gap-4 lg:mx-0',
            showsClip ? 'max-w-2xl lg:w-3/5' : 'max-w-md lg:w-2/5'
          )}
        >
          {showsClip ? (
            <Clip full={full}>
              {cover && (
                <img
                  src={cover}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 size-full object-contain opacity-40"
                />
              )}
              <LoadingSpinner className="relative size-8" />
            </Clip>
          ) : (
            <Art
              item={{ ...song, picture: cover }}
              className="mx-auto w-full max-w-[min(100%,46vh)] rounded-xl shadow-2xl max-lg:max-w-[min(60vw,30vh)]"
            />
          )}
          {noClip && (
            <p className="text-center text-sm text-[--muted]">
              <Trans>This song has no video.</Trans>
            </p>
          )}
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <h1
                data-ui="now-playing-title"
                className="line-clamp-2 text-2xl font-bold"
              >
                {song.title}
              </h1>
              {by ? (
                <button
                  type="button"
                  className="max-w-full truncate rounded text-[--muted] hover:text-white hover:underline focus-visible:text-white"
                  onClick={() => leaveFor(by.id)}
                >
                  {song.lines[0] ?? by.name}
                </button>
              ) : (
                <p className="truncate text-[--muted]">{song.lines[0]}</p>
              )}
              {album && (
                <button
                  type="button"
                  className="block max-w-full truncate rounded text-sm text-[--muted] hover:text-white hover:underline focus-visible:text-white"
                  onClick={() => leaveFor(album.id)}
                >
                  {album.name}
                </button>
              )}
            </div>
            {showsClip && (
              <RoundButton label={t`Full screen`} onClick={() => setFull(true)}>
                <LuMaximize />
              </RoundButton>
            )}
            {signedIn && (
              <RoundButton
                label={t`Add to playlist`}
                onClick={() => openSongMenu({ song, adding: true })}
              >
                <LuListPlus />
              </RoundButton>
            )}
            <Heart song={song} />
          </div>
          <SongTime />
          <Transport large />
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4">
          <PillTabs
            name="music-side"
            pick="press"
            options={[
              { value: 'lyrics', label: t`Lyrics` },
              { value: 'queue', label: t`Up next` },
              { value: 'related', label: t`Related` },
            ]}
            value={side}
            onChange={(next) => setSide(next as Side)}
          />
          {side === 'lyrics' ? (
            <Words key={song.id} song={song} player={player} />
          ) : side === 'queue' ? (
            <UpNext />
          ) : (
            <Related key={song.id} song={song} />
          )}
        </div>
      </div>
    </div>
  );
}

/** The app's player draws over this. */
function Clip({
  full,
  children,
}: {
  full: boolean;
  children: React.ReactNode;
}) {
  const box = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    videoPlace.set({ el: box.current!, full });
    return () => videoPlace.set(null);
  }, [full]);
  return (
    <div
      ref={box}
      data-ui="music-clip"
      className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-xl bg-black"
    >
      {children}
    </div>
  );
}

/** Nothing shows over a clip this size, so keys and presses do for buttons. */
function useFullVideo(
  on: boolean,
  player: PlayerController | null,
  leave: () => void
) {
  const latest = React.useRef({ player, leave });
  latest.current = { player, leave };
  React.useEffect(() => {
    if (!on) return;
    // The window too, where the app is in one.
    const { player } = latest.current;
    const widened = !!player?.toggleFullscreen && !player.state.fullscreen;
    if (widened) player.toggleFullscreen!();
    const unlisten = currentHost().videoFrame?.((m) => {
      if (!('x' in m) && m.event === 'tap') latest.current.leave();
    });
    const onKey = (e: KeyboardEvent) => {
      const { player } = latest.current;
      const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (e.key === 'Enter' || e.key === ' ') player?.togglePlay();
      else if (by)
        player?.seek(Math.max(0, player.playhead.positionMs + by * 10_000));
      else if (!/^Arrow/.test(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      unlisten?.();
      const { player } = latest.current;
      if (widened && player?.state.fullscreen) player.toggleFullscreen?.();
    };
  }, [on]);
}

function UpNext() {
  const queue = useQueue();
  const { signedIn, keepAll } = useMusicLibrary();
  const [name, setName] = React.useState('');
  const [naming, setNaming] = React.useState(false);
  if (!queue) return null;
  const save = () => {
    const title = name.trim();
    if (!title) return;
    setNaming(false);
    setName('');
    void keepAll(title, queue.songs);
  };
  return (
    <div
      data-ui="music-queue"
      className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 [scrollbar-width:thin]"
    >
      {signedIn && (
        <Button
          size="sm"
          intent="gray-subtle"
          className="mb-2 rounded-full"
          leftIcon={<LuListPlus />}
          onClick={() => setNaming(true)}
        >
          <Trans>Save as a playlist</Trans>
        </Button>
      )}
      <Modal
        data-ui="dialog"
        data-name="keep-queue"
        open={naming}
        onOpenChange={setNaming}
        title={t`Save as a playlist`}
        contentClass="max-w-md"
      >
        <div className="flex gap-2">
          <TextInput
            autoFocus
            value={name}
            onValueChange={setName}
            placeholder={t`Name`}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
          <Button
            intent="white"
            className="flex-none rounded-full"
            disabled={!name.trim()}
            onClick={save}
          >
            <Trans>Save</Trans>
          </Button>
        </div>
      </Modal>
      {queue.songs.slice(queue.at).map((song, i) => (
        <SongRow
          key={song.id}
          song={song}
          playing={!i}
          queued
          onPlay={() => i && moveTo(queue.at + i)}
        />
      ))}
    </div>
  );
}

/** What YouTube Music would have someone who plays this look at next. */
function Related({ song }: { song: MusicItem }) {
  const related = useQuery({
    queryKey: ['youtube-related', song.id],
    queryFn: async () => {
      const page = relatedPage(await askMusic('next', { videoId: song.id }));
      if (!page) return [];
      return parseMusic(await askMusic('browse', { browseId: page })).rows;
    },
    enabled: !!song.released,
    staleTime: Infinity,
    retry: 1,
  });
  const rows = related.data?.filter((row) => row.title) ?? [];
  if (!rows.length)
    return (
      <p className="text-lg text-[--muted]">
        {related.isPending
          ? t`Finding more like this…`
          : t`Nothing related was found.`}
      </p>
    );
  return (
    <div
      data-ui="music-related"
      className="min-h-0 flex-1 space-y-8 overflow-y-auto pb-8 pe-4 lg:pe-10 [scrollbar-width:none]"
    >
      <Rows rows={rows} name="related" replace />
    </div>
  );
}

function Words({
  song,
  player,
}: {
  song: MusicItem;
  player: PlayerController | null;
}) {
  const listed = secondsOf(song.length);
  const durationMs = player?.state.durationMs ?? 0;
  const playing = durationMs ? durationMs / 1000 : undefined;
  const seconds = listed ?? playing;
  const lyrics = useQuery({
    queryKey: ['youtube-lyrics', song.id],
    queryFn: () => lyricsOf(song, seconds),
    // The song's own, once a clip is swapped for it.
    enabled: !!song.released && !!seconds,
    staleTime: Infinity,
    retry: 1,
  });
  if (lyrics.data)
    return (
      <Lines
        lines={lyrics.data.lines}
        timed={fitsTimes(lyrics.data, playing)}
        player={player}
      />
    );
  return (
    <p className="text-lg text-[--muted]">
      {lyrics.isPending
        ? t`Finding the lyrics…`
        : t`No lyrics were found for this song.`}
    </p>
  );
}

function Lines({
  lines,
  timed,
  player,
}: Pick<Lyrics, 'lines' | 'timed'> & {
  player: PlayerController | null;
}) {
  const box = React.useRef<HTMLDivElement>(null);
  const reading = React.useRef(0);
  const [at, setAt] = React.useState(-1);
  const playhead = player?.playhead;
  React.useEffect(() => {
    if (!timed || !playhead) return;
    const follow = () => setAt(lineAt(lines, playhead.positionMs + EARLY_MS));
    follow();
    return playhead.subscribe(follow);
  }, [timed, playhead, lines]);
  React.useEffect(() => {
    const el = box.current;
    const line = el?.children[Math.max(0, at)] as HTMLElement | undefined;
    if (!timed || !el || !line || Date.now() < reading.current) return;
    el.scrollTo({
      top: line.offsetTop - el.clientHeight * 0.35,
      behavior: 'smooth',
    });
  }, [at, timed]);
  const read = () => (reading.current = Date.now() + READING_MS);
  return (
    <div
      ref={box}
      data-ui="music-lyrics"
      data-timed={timed || undefined}
      // One stop for a remote, which scrolls it with up and down.
      tabIndex={0}
      onWheel={read}
      onTouchMove={read}
      onKeyDown={(e) => {
        const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        const el = box.current!;
        const room = el.scrollHeight - el.clientHeight - el.scrollTop;
        if (!by || (by < 0 ? el.scrollTop < 1 : room < 1)) return;
        read();
        el.scrollBy({ top: by * 120, behavior: 'smooth' });
        e.preventDefault();
        e.stopPropagation();
      }}
      className="relative min-h-0 flex-1 overflow-y-auto rounded-lg pb-[40vh] pt-8 [mask-image:linear-gradient(transparent,black_8%,black_85%,transparent)] [scrollbar-width:none]"
    >
      {lines.map((line, i) => (
        <p
          key={i}
          data-now={i === at || undefined}
          onClick={() =>
            timed && line.ms !== undefined && player?.seek(line.ms)
          }
          className={cn(
            'py-1.5 font-semibold transition-colors duration-300',
            timed
              ? 'cursor-pointer text-2xl leading-snug hover:text-white/80'
              : 'text-lg',
            !timed || i === at ? 'text-white' : 'text-white/35'
          )}
        >
          {line.text || '♪'}
        </p>
      ))}
    </div>
  );
}
