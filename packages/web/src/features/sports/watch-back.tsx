import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { BiFootball, BiPlay, BiTv } from 'react-icons/bi';
import type { GameDetails } from '@aiostreams/core';
import { Skeleton } from '@aiostreams/ui/skeleton';
import { dayLabel, clockTime } from '@/lib/format';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import {
  useGameDetails,
  useReplaysOptions,
  type GameReplay,
  type GameReplays,
  type SportsGame,
} from './sports';

type Video = GameDetails['videos'][number];

/** Shorter than this it is a moment of the game, whatever it is called. */
const LEAST_SECONDS = 60;

/** A run through the whole game, rather than a goal or a dunk of it. */
export const wholeVideo = (videos: Video[] | undefined): Video | undefined =>
  videos?.find(
    (v) => v.kind !== 'clip' && (v.seconds ?? LEAST_SECONDS) >= LEAST_SECONDS
  );

export const onAt = ({ programme, channel }: GameReplay) => {
  const day = dayLabel(programme.StartDate!);
  const time = clockTime(Date.parse(programme.StartDate!));
  return `${channel.Name} · ${day} ${time}`;
};

function Row({
  name,
  title,
  note,
  icon,
  onClick,
}: {
  name: string;
  title: string;
  note: string;
  icon: React.ReactNode;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      data-ui={name}
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-xl bg-white/5 p-3 text-start transition-colors hover:bg-white/10 focus-visible:bg-white/10"
    >
      <span className="flex size-9 flex-none items-center justify-center rounded-full bg-white/10 text-lg">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{title}</span>
        <span className="block truncate text-sm text-[--muted]">{note}</span>
      </span>
      <BiPlay className="size-6 flex-none" aria-hidden />
    </button>
  );
}

/** A finished game to watch: its highlights, the shows it is in, and the whole of it. */
export function WatchBack({
  game,
  hideScores,
  onVideo,
  onProgramme,
}: {
  game: SportsGame;
  hideScores: boolean;
  onVideo(video: Video): void;
  onProgramme(programme: BaseItemDto): void;
}) {
  const { data: details } = useGameDetails(game);
  const options = useReplaysOptions();
  const replays = useQuery(options(game));
  const found: GameReplays | undefined = replays.data;
  const video = wholeVideo(details?.videos);
  if (replays.isLoading && !video)
    return <Skeleton className="h-16 w-full rounded-xl" />;
  if (!video && !found?.shows.length && !found?.matches.length && !found?.next)
    return null;
  const nextName = found?.next?.programme.Name ?? '';
  const nextOn = found?.next ? onAt(found.next) : '';
  return (
    <div data-ui="watch-back" className="space-y-2">
      {video && (
        <Row
          name="watch-highlights"
          title={t`Highlights`}
          note={hideScores ? video.from : `${video.from} · ${video.title}`}
          icon={<BiPlay aria-hidden />}
          onClick={() => onVideo(video)}
        />
      )}
      {found?.shows.map((show) => (
        <Row
          key={show.programme.Id}
          name="watch-show"
          title={show.programme.Name ?? ''}
          note={onAt(show)}
          icon={<BiTv aria-hidden />}
          onClick={() => onProgramme(show.programme)}
        />
      ))}
      {found?.matches.map((match) => (
        <Row
          key={match.programme.Id}
          name="watch-match"
          title={t`Full match`}
          note={onAt(match)}
          icon={<BiFootball aria-hidden />}
          onClick={() => onProgramme(match.programme)}
        />
      ))}
      {found?.next && !found.shows.length && (
        <p className="text-sm text-[--muted]">
          <Trans>
            {nextName} is still to come: {nextOn}
          </Trans>
        </p>
      )}
    </div>
  );
}
