import { t } from '@lingui/core/macro';
import React from 'react';
import { LuVolume2, LuVolumeX, LuX } from 'react-icons/lu';
import { cn } from '@aiostreams/ui/core/styling';
import { tvLayout } from '@/lib/device';
import { navigate, to } from '@/lib/paths';
import { isMusic, usePlayback } from '@/lib/playback/session';
import { RoundButton, SongTime, Transport } from './controls';
import { Art, Heart, Slider } from './parts';
import { useMusicPlayer } from './player';
import { stopMusic, useQueue } from './queue';

export const openNowPlaying = () => navigate(to.music('playing'));

/** What plays, along the bottom of every page; on a TV, atop Music's own. */
export function MusicBar() {
  const queue = useQueue();
  const playback = usePlayback();
  const player = useMusicPlayer();
  if (!queue || !isMusic(playback)) return null;
  const song = queue.songs[queue.at];
  const tv = tvLayout();
  return (
    <div
      data-ui="music-bar"
      className={cn(
        'flex items-center gap-4 bg-gray-900/95 px-4 py-2',
        tv
          ? 'rounded-xl'
          : 'sticky bottom-[--nav-bar] z-30 border-t border-white/10 backdrop-blur'
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1 lg:max-w-sm">
        <button
          type="button"
          data-ui="music-open"
          aria-label={t`Now playing`}
          onClick={openNowPlaying}
          className="flex min-w-0 items-center gap-3 rounded-lg p-1 text-start hover:bg-white/5"
        >
          <Art item={song} className="w-12 flex-none" />
          <span className="min-w-0">
            <span className="block truncate font-semibold">{song.title}</span>
            <span className="block truncate text-sm text-[--muted]">
              {song.lines[0]}
            </span>
          </span>
        </button>
        <Heart song={song} className="max-sm:hidden" />
      </div>
      <SongTime className="hidden flex-1 lg:flex" />
      <Transport />
      {player && !tv && (
        <div className="hidden items-center gap-1 xl:flex">
          <RoundButton
            label={player.state.muted ? t`Unmute` : t`Mute`}
            onClick={player.toggleMute}
          >
            {player.state.muted ? <LuVolumeX /> : <LuVolume2 />}
          </RoundButton>
          <Slider
            skip
            className="w-24"
            label={t`Volume`}
            value={player.state.muted ? 0 : player.state.volume}
            max={1}
            step={0.05}
            onChange={player.setVolume}
          />
        </div>
      )}
      <RoundButton label={t`Stop`} onClick={stopMusic}>
        <LuX />
      </RoundButton>
    </div>
  );
}
