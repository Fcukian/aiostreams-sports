import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { tvLayout } from '@/lib/device';
import { focusOn, keyboardFocus, useAction } from '@/lib/input';
import { TubeCard } from './card';
import { FilterChipButton } from './filters';
import { useChannelVideos } from './lists';
import type { TubeChannel, TubeItem } from './parse';
import { restOf, useQueued } from './run';

const PLAYER = '[data-ui=player-controls]';

/**
 * A remote's Down over a video: others like it in a row at the foot of the
 * picture, which plays on above.
 */
export function Recommended({
  id,
  items: like,
  forYou,
  channel,
  onPlay,
}: {
  id: string;
  /** Like the video, whoever is watching. */
  items: TubeItem[];
  forYou: TubeItem[];
  channel?: TubeChannel;
  onPlay(item: TubeItem): void;
}) {
  const [open, setOpen] = React.useState(false);
  const [from, setFrom] = React.useState('all');
  const videos = useChannelVideos(channel?.id, open && from === 'channel');
  const queue = useQueued().filter((item) => item.id !== id);
  const rest = restOf(id);
  const name = channel?.name ?? '';
  const groups = [
    { value: 'all', label: t`All`, items: like },
    ...(queue.length
      ? [{ value: 'queue', label: t`Queue`, items: queue }]
      : []),
    ...(rest.length
      ? [{ value: 'playlist', label: t`From this playlist`, items: rest }]
      : []),
    ...(channel
      ? [
          {
            value: 'channel',
            label: t`From ${name}`,
            items: (videos.data ?? []).filter((item) => item.id !== id),
          },
        ]
      : []),
    ...(forYou.length
      ? [{ value: 'you', label: t`For you`, items: forYou }]
      : []),
  ];
  const group = groups.find(({ value }) => value === from) ?? groups[0];
  const { items } = group;
  const row = React.useRef<HTMLDivElement>(null);
  const offered = tvLayout() && groups.some((g) => g.items.length > 0);
  const shown = open && offered;
  const close = () => {
    const el = keyboardFocus();
    if (el && row.current?.contains(el)) el.blur();
    setOpen(false);
  };
  // With the controls hidden Down is the volume's, which the player has for them.
  useAction(
    'player.volumeDown',
    () => {
      if (keyboardFocus() || document.querySelector(`${PLAYER}[data-visible]`))
        return false;
      setOpen(true);
    },
    offered && !open
  );
  // With them up, it is below their buttons.
  useAction(
    'nav.down',
    () => {
      if (!keyboardFocus()?.matches(`${PLAYER} [data-ui=player-button]`))
        return false;
      if (!keyboardFocus()?.closest('[data-ui=player-bottom-bar]'))
        return false;
      setOpen(true);
    },
    offered && !open
  );
  useAction(
    'nav.up',
    () => {
      // From the videos up to what they are narrowed to, and from there away.
      if (keyboardFocus()?.matches('[data-ui=tube-card]')) return false;
      close();
    },
    shown
  );
  React.useEffect(() => {
    if (!shown) return;
    const first =
      row.current?.querySelector<HTMLElement>('[data-ui=tube-card]') ??
      row.current?.querySelector<HTMLElement>('button');
    if (first) focusOn(first);
  }, [shown]);
  if (!shown) return null;
  return (
    <div
      ref={row}
      role="dialog"
      aria-modal
      aria-label={t`Recommended`}
      data-state="open"
      data-ui="tube-recommended"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        close();
      }}
      className="fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black from-75% to-transparent pb-6 pt-14 [animation:fade-in_200ms_ease-out]"
    >
      <div data-nav-group className="flex items-center gap-2 px-10">
        <h2 className="me-3 text-lg font-semibold">
          <Trans>Recommended</Trans>
        </h2>
        {groups.length > 1 &&
          groups.map(({ value, label }) => (
            <FilterChipButton
              key={value}
              on={value === group.value}
              onClick={() => setFrom(value)}
            >
              {label}
            </FilterChipButton>
          ))}
      </div>
      <div
        data-nav-group
        data-nav-row
        className="flex gap-4 overflow-x-auto px-10 py-3 [scrollbar-width:none]"
      >
        {!items.length && (
          <p className="flex aspect-video h-44 items-center text-[--muted]">
            {videos.isLoading ? t`Loading…` : t`There is nothing here yet.`}
          </p>
        )}
        {items.map((item) => (
          <div key={item.id} className="w-56 flex-none">
            <TubeCard
              item={item}
              onOpen={() => {
                close();
                onPlay(item);
              }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
