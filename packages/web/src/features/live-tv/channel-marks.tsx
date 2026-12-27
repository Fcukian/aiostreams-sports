import { t } from '@lingui/core/macro';
import { BiHistory } from 'react-icons/bi';
import { cn } from '@aiostreams/ui/core/styling';
import type { StationMarks } from '@aiostreams/core';
import type { BaseItemDto } from '@/lib/jellyfin/types';

export const marksOf = (channel: BaseItemDto): StationMarks =>
  (channel as { aiostreams?: StationMarks }).aiostreams ?? {};

/**
 * A quality as a small badge: solid once the picture was seen to be that,
 * an outline while only the channel's name says so.
 */
export function QualityBadge({
  quality,
  measured = false,
  inverted = false,
}: {
  quality: string;
  measured?: boolean;
  /** On a light row. */
  inverted?: boolean;
}) {
  const label = measured
    ? t`${quality}, checked`
    : t`${quality}, by its name only`;
  return (
    <span
      data-ui="quality-badge"
      data-measured={measured || undefined}
      title={label}
      aria-label={label}
      className={cn(
        'flex-none rounded border px-1 text-[0.625rem] font-bold leading-4 tracking-wide',
        measured
          ? inverted
            ? 'border-transparent bg-black/80 text-white'
            : 'border-transparent bg-white/85 text-black'
          : inverted
            ? 'border-black/40 text-black/70'
            : 'border-white/30 text-gray-300'
      )}
    >
      {quality}
    </span>
  );
}

/** After a channel's name, in a line: whether its programmes can be played back, its sound, quality and frame rate. */
export function ChannelMarks({
  channel,
  brief = false,
  inverted,
  className,
}: {
  channel: BaseItemDto;
  /** Only its quality, where a row is short on width. */
  brief?: boolean;
  inverted?: boolean;
  className?: string;
}) {
  const marks = marksOf(channel);
  const { quality, measured, fpsMeasured, surroundMeasured } = marks;
  const { catchup, fps, surround } = brief ? ({} as StationMarks) : marks;
  if (!quality && !catchup && !fps && !surround) return null;
  return (
    <span
      data-ui="channel-marks"
      className={cn('ms-auto flex flex-none items-center gap-1', className)}
    >
      {catchup && (
        <span
          data-ui="catchup-mark"
          title={t`Catch-up`}
          aria-label={t`Catch-up`}
          className="flex size-4 items-center justify-center rounded-full bg-white/15 text-[0.7rem]"
        >
          <BiHistory aria-hidden />
        </span>
      )}
      {surround && (
        <QualityBadge
          quality="5.1"
          measured={surroundMeasured}
          inverted={inverted}
        />
      )}
      {quality && (
        <QualityBadge
          quality={quality}
          measured={measured}
          inverted={inverted}
        />
      )}
      {!!fps && (
        <QualityBadge
          quality={t`${fps}fps`}
          measured={fpsMeasured}
          inverted={inverted}
        />
      )}
    </span>
  );
}
