import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { tvLayout } from '@/lib/device';
import { focusOn, keyboardFocus, useAction } from '@/lib/input';
import { TubeCard } from './card';
import type { TubeItem } from './parse';

const PLAYER = '[data-ui=player-controls]';

/**
 * A remote's Down over a video: others like it in a row at the foot of the
 * picture, which plays on above.
 */
export function Recommended({
  items,
  onPlay,
}: {
  items: TubeItem[];
  onPlay(item: TubeItem): void;
}) {
  const [open, setOpen] = React.useState(false);
  const row = React.useRef<HTMLDivElement>(null);
  const offered = tvLayout() && items.length > 0;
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
  useAction('nav.up', close, shown);
  React.useEffect(() => {
    if (!shown) return;
    const first = row.current?.querySelector<HTMLElement>('button');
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
      <h2 className="px-10 text-lg font-semibold">
        <Trans>Recommended</Trans>
      </h2>
      <div
        data-nav-group
        data-nav-row
        className="flex gap-4 overflow-x-auto px-10 py-3 [scrollbar-width:none]"
      >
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
