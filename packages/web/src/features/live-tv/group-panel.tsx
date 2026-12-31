import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import {
  BiFolder,
  BiHeart,
  BiHistory,
  BiListUl,
  BiSliderAlt,
  BiStar,
} from 'react-icons/bi';
import { cn } from '@aiostreams/ui/core/styling';
import { focusOn, move, runAction } from '@/lib/input';
import { ALL, FAVOURITES, RECENT, type ChannelGroup } from './live-tv';

const iconOf = (id: string) =>
  id === FAVOURITES
    ? BiHeart
    : id === RECENT
      ? BiHistory
      : id === ALL
        ? BiListUl
        : id.startsWith('own:')
          ? BiStar
          : BiFolder;

/** The groups beside the guide, which Left from it opens. */
export function GroupPanel({
  groups,
  value,
  onPick,
  onClose,
  onArrange,
  big = false,
  className,
}: {
  groups: ChannelGroup[];
  value: string;
  onPick(id: string): void;
  onClose(): void;
  onArrange?: () => void;
  big?: boolean;
  className?: string;
}) {
  const list = React.useRef<HTMLDivElement>(null);
  const [active, setActive] = React.useState(() =>
    Math.max(
      0,
      groups.findIndex((g) => g.id === value)
    )
  );
  const last = groups.length - (onArrange ? 0 : 1);
  React.useEffect(() => {
    if (list.current) focusOn(list.current);
  }, []);
  React.useLayoutEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    if (!box || !row) return;
    // Only the list: scrolled into view, it would take the page along.
    const { offsetTop: top, offsetHeight: height } = row;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (top + height > box.scrollTop + box.clientHeight)
      box.scrollTop = top + height - box.clientHeight;
  }, [active]);
  const press = (index: number) => {
    if (index === groups.length) onArrange?.();
    else if (groups[index]) onPick(groups[index].id);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    switch (e.key) {
      case 'ArrowDown':
        setActive((i) => Math.min(last, i + 1));
        break;
      case 'ArrowUp':
        setActive((i) => Math.max(0, i - 1));
        break;
      case 'PageDown':
        setActive((i) => Math.min(last, i + 8));
        break;
      case 'PageUp':
        setActive((i) => Math.max(0, i - 8));
        break;
      case 'ArrowRight':
        if (active < groups.length) press(active);
        else onClose();
        break;
      case 'ArrowLeft':
        // The key that opened the groups, still held, stays in them.
        if (!e.repeat) move('left');
        break;
      case 'Enter':
      case ' ':
        press(active);
        break;
      case 'Escape':
        runAction('back');
        break;
      default:
        return;
    }
    e.preventDefault();
  };
  const row = (
    index: number,
    Icon: React.ElementType,
    label: React.ReactNode
  ) => (
    <div
      key={index}
      id={`live-group-${index}`}
      role="option"
      aria-selected={groups[index]?.id === value}
      data-ui="live-group"
      data-index={index}
      data-active={index === active || undefined}
      data-focus-frame={index === active || undefined}
      onClick={() => press(index)}
      className={cn(
        'flex cursor-pointer items-center gap-3 rounded-lg px-3',
        big ? 'h-12 text-base' : 'h-10 text-sm',
        index === active ? 'bg-white text-black' : 'hover:bg-white/10',
        groups[index]?.id === value && 'font-semibold'
      )}
    >
      <Icon
        className={cn('flex-none', big ? 'size-5' : 'size-4')}
        aria-hidden
      />
      <span className="truncate">{label}</span>
    </div>
  );
  return (
    <div
      ref={list}
      data-ui="live-groups"
      role="listbox"
      tabIndex={0}
      data-focus="own"
      aria-label={t`Groups`}
      aria-activedescendant={`live-group-${active}`}
      onKeyDown={onKeyDown}
      className={cn(
        'over-art relative overflow-y-auto overscroll-contain rounded-xl bg-[--background] p-1 [scrollbar-width:thin]',
        className
      )}
    >
      {groups.map((g, i) => row(i, iconOf(g.id), g.name))}
      {onArrange &&
        row(groups.length, BiSliderAlt, <Trans>Arrange channels</Trans>)}
    </div>
  );
}
