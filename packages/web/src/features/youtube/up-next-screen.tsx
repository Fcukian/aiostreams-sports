import React from 'react';
import { Trans } from '@lingui/react/macro';
import { t } from '@lingui/core/macro';
import { useAction } from '@/lib/input';
import { PlayerAction } from '@/features/player/buttons';
import type { TubeItem } from './parse';

/** As YouTube's own app counts. */
const COUNTDOWN_S = 5;

/** At the end of a video: what plays next, by itself unless `waits`. */
export function UpNextScreen({
  item,
  waits,
  onPlay,
  onBack,
}: {
  item: TubeItem;
  waits: boolean;
  onPlay(): void;
  onBack(): void;
}) {
  const [left, setLeft] = React.useState(COUNTDOWN_S);
  const play = React.useRef(onPlay);
  play.current = onPlay;
  useAction('back', onBack);
  React.useEffect(() => {
    if (waits) return;
    const timer = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [waits]);
  React.useEffect(() => {
    if (left <= 0) play.current();
  }, [left]);
  return (
    <div
      data-ui="tube-up-next"
      className="fixed inset-0 z-30 flex items-center justify-center bg-black/90 p-6"
    >
      <div className="w-full max-w-md space-y-5 text-center">
        {item.picture && (
          <img
            src={item.picture}
            alt=""
            referrerPolicy="no-referrer"
            className="aspect-video w-full rounded-xl object-cover"
          />
        )}
        <div className="space-y-1">
          <p className="text-sm font-semibold text-[--muted]">
            <Trans>Up next</Trans>
          </p>
          <p className="line-clamp-2 text-xl font-semibold">{item.title}</p>
          {item.lines.slice(0, 2).map((line) => (
            <p key={line} className="truncate text-sm text-[--muted]">
              {line}
            </p>
          ))}
        </div>
        <div className="flex justify-center gap-2">
          <PlayerAction
            primary
            data-ui="tube-up-next-action"
            data-name="play"
            autoFocus
            onClick={onPlay}
          >
            {waits ? t`Play now` : t`Play in ${left}s`}
          </PlayerAction>
          <PlayerAction
            data-ui="tube-up-next-action"
            data-name="back"
            onClick={onBack}
          >
            <Trans>Back</Trans>
          </PlayerAction>
        </div>
      </div>
    </div>
  );
}
