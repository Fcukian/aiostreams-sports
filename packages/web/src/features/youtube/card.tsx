import { t } from '@lingui/core/macro';
import { BiListUl } from 'react-icons/bi';
import { cn } from '@aiostreams/ui/core/styling';
import { useHold } from '@/hooks/use-hold';
import { useSession } from '@/lib/jellyfin/session';
import { shareOf, useWatched } from './history';
import { openTubeMenu } from './menu';
import { isNew } from './fresh';
import type { TubeItem } from './parse';

/** A video, playlist or channel; held or right-clicked, a video opens its menu. */
export function TubeCard({
  item,
  playlist,
  among,
  history,
  onOpen,
}: {
  item: TubeItem;
  /** The playlist it is listed in. */
  playlist?: string;
  /** All of that playlist, in order. */
  among?: TubeItem[];
  /** Listed in the account's history, which it can be taken off. */
  history?: boolean;
  onOpen(): void;
}) {
  const left = useWatched(useSession().user.Id!)[item.id];
  const watched = left ? shareOf(left) : item.watched;
  const menu =
    item.kind === 'video'
      ? () => openTubeMenu({ item, playlist, among, history })
      : undefined;
  const hold = useHold(menu);
  const round = item.kind === 'channel';
  const mark = item.live ? t`Live` : item.short ? t`Short` : item.length;
  return (
    <button
      type="button"
      data-ui="tube-card"
      data-name={item.id}
      onClick={onOpen}
      {...hold}
      // A mouse's right button as well as a remote's held Select.
      onContextMenu={(e) => {
        if (!menu) return;
        e.preventDefault();
        menu();
      }}
      className="group block w-full text-start"
    >
      <span
        data-focus-frame
        className="relative block aspect-video overflow-hidden rounded-xl bg-white/5"
      >
        {item.picture ? (
          <img
            src={item.picture}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className={cn(
              'size-full object-cover',
              round && 'mx-auto aspect-square w-auto rounded-full p-3',
              item.short && 'object-contain'
            )}
          />
        ) : (
          <BiListUl className="m-auto mt-[12%] size-12 text-[--muted]" />
        )}
        {mark && (
          <span
            className={cn(
              'absolute bottom-2 end-2 rounded px-1.5 py-0.5 text-xs font-semibold text-white',
              item.live ? 'bg-red-600' : 'bg-black/80'
            )}
          >
            {mark}
          </span>
        )}
        {isNew(item) && !watched && (
          <span
            data-ui="tube-new"
            className="absolute start-2 top-2 rounded bg-white px-1.5 py-0.5 text-xs font-semibold text-black"
          >
            {t`New`}
          </span>
        )}
        {!!watched && (
          <span className="absolute inset-x-0 bottom-0 h-1 bg-white/30">
            <span
              className="block h-full bg-red-600"
              style={{ width: `${Math.min(100, watched)}%` }}
            />
          </span>
        )}
      </span>
      <span className="mt-2 line-clamp-2 text-sm font-medium">
        {item.title}
      </span>
      {item.lines.slice(0, 2).map((line) => (
        <span key={line} className="block truncate text-xs text-[--muted]">
          {line}
        </span>
      ))}
    </button>
  );
}
