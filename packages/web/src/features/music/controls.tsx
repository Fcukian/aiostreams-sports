import { t } from '@lingui/core/macro';
import React from 'react';
import {
  LuPause,
  LuPlay,
  LuRepeat,
  LuRepeat1,
  LuShuffle,
  LuSkipBack,
  LuSkipForward,
} from 'react-icons/lu';
import { LoadingSpinner } from '@aiostreams/ui/loading-spinner';
import { cn } from '@aiostreams/ui/core/styling';
import { clock } from '@/lib/format';
import { usePlayhead, type Playhead } from '@/lib/playback/playhead';
import type { PlayerController } from '@/lib/playback/controller';
import { secondsOf } from './lyrics';
import { Slider } from './parts';
import { previous, useMusicPlayer } from './player';
import { nextRepeat, step, toggleShuffle, useQueue, useRepeat } from './queue';

const SEEK_MS = 5_000;

export function RoundButton({
  label,
  on,
  onClick,
  className,
  children,
  ...rest
}: {
  label: string;
  on?: boolean;
  onClick(): void;
  className?: string;
  children: React.ReactNode;
} & Pick<React.ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'>) {
  return (
    <button
      type="button"
      data-ui="music-button"
      aria-label={label}
      title={label}
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'flex size-11 flex-none items-center justify-center rounded-full text-xl transition-colors hover:bg-white/10 focus-visible:bg-white/20 disabled:opacity-40',
        on && 'text-brand-300',
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function PlayButton({
  className,
  start,
}: {
  className?: string;
  start?: boolean;
}) {
  const player = useMusicPlayer();
  const waiting = !player?.state.started || player.state.waiting;
  const paused = !!player?.state.paused;
  return (
    <button
      type="button"
      data-ui="music-play"
      data-nav-start={start || undefined}
      aria-label={paused ? t`Play` : t`Pause`}
      onClick={() => player?.togglePlay()}
      className={cn(
        'flex flex-none items-center justify-center rounded-full bg-white text-black transition-transform hover:scale-105',
        className
      )}
    >
      {waiting && !paused ? (
        <LoadingSpinner className="size-6" />
      ) : paused ? (
        <LuPlay className="ms-0.5 fill-current" />
      ) : (
        <LuPause className="fill-current" />
      )}
    </button>
  );
}

export function Transport({ large = false }: { large?: boolean }) {
  const player = useMusicPlayer();
  const queue = useQueue();
  const repeat = useRepeat();
  const repeats = {
    off: t`Repeat`,
    all: t`Repeating all`,
    one: t`Repeating this song`,
  };
  const size = large ? 'size-14 text-3xl' : undefined;
  return (
    <div
      className={cn(
        'flex items-center',
        large ? 'justify-between gap-2' : 'gap-1'
      )}
    >
      <RoundButton
        label={t`Shuffle`}
        on={!!queue?.unshuffled}
        onClick={toggleShuffle}
      >
        <LuShuffle />
      </RoundButton>
      <RoundButton
        label={t`Previous song`}
        className={size}
        onClick={() => previous(player)}
      >
        <LuSkipBack className="fill-current" />
      </RoundButton>
      <PlayButton
        start={large}
        className={large ? 'size-16 text-3xl' : 'size-10 text-xl'}
      />
      <RoundButton
        label={t`Next song`}
        className={size}
        onClick={() => step(1)}
      >
        <LuSkipForward className="fill-current" />
      </RoundButton>
      <RoundButton
        label={repeats[repeat]}
        on={repeat !== 'off'}
        onClick={nextRepeat}
      >
        {repeat === 'one' ? <LuRepeat1 /> : <LuRepeat />}
      </RoundButton>
    </div>
  );
}

const STILL: Playhead = {
  positionMs: 0,
  buffered: [],
  subscribe: () => () => {},
};
/** Where the song is, in the steps a second hand makes. */
const useSeconds = (player: PlayerController | null) =>
  usePlayhead(player?.playhead ?? STILL, (h) =>
    Math.floor(h.positionMs / 1000)
  );

export function SongTime({ className }: { className?: string }) {
  const player = useMusicPlayer();
  const queue = useQueue();
  const seconds = useSeconds(player);
  const total =
    (player?.state.durationMs ?? 0) / 1000 ||
    secondsOf(queue?.songs[queue.at]?.length) ||
    0;
  return (
    <div
      className={cn(
        'flex items-center gap-3 text-xs tabular-nums text-[--muted]',
        className
      )}
    >
      <span className="w-10 text-end">{clock(seconds * 1000)}</span>
      <Slider
        className="min-w-0 flex-1"
        label={t`Seek`}
        value={seconds * 1000}
        max={total * 1000}
        step={SEEK_MS}
        text={clock(seconds * 1000)}
        onChange={(ms) => player?.seek(ms)}
      />
      <span className="w-10">{clock(total * 1000)}</span>
    </div>
  );
}
