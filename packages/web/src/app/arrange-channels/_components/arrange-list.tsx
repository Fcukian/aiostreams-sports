import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiHide, BiMenu, BiShow } from 'react-icons/bi';
import { cn } from '@aiostreams/ui/core/styling';
import { CachedImage } from '@/components/cached-image';
import { tvLayout } from '@/lib/device';
import { runAction, usingKeys } from '@/lib/input';

const ROW = 52;
const OVERSCAN = 6;
const EDGE_ROWS = 2;
/** How near the edge, and how often a step past it. */
const EDGE = 20;
const EDGE_MS = 80;

export interface ArrangeRow {
  id: string;
  name: string;
  hidden: boolean;
  note?: string;
  logo?: string;
  /** Shown before the note. */
  marks?: React.ReactNode;
}

/**
 * Rows to hide, show and move. The list keeps focus itself: a press hides or
 * shows, or on a TV asks which, a held one opens a row's options, and a row picked up follows Up and
 * Down until a press drops it.
 */
export function ArrangeList({
  rows,
  label,
  current,
  canHide = true,
  canMove = true,
  carry,
  onCarried,
  onActive,
  onToggle,
  onMove,
  onOptions,
  onSide,
  onNearEnd,
  onLeaveUp,
  className,
}: {
  rows: ArrangeRow[];
  label: string;
  /** The row whose contents show beside the list. */
  current?: string;
  canHide?: boolean;
  canMove?: boolean;
  /** A row to pick up, as chosen from its options. */
  carry?: string;
  onCarried(): void;
  onActive?(row: ArrangeRow): void;
  onToggle(row: ArrangeRow): void;
  /** Resolves once `rows` have the new order. */
  onMove(row: ArrangeRow, to: number): Promise<unknown>;
  onOptions(row: ArrangeRow): void;
  onSide(direction: 'left' | 'right'): void;
  onNearEnd?(): void;
  onLeaveUp(): void;
  className?: string;
}) {
  const scroller = React.useRef<HTMLDivElement>(null);
  const [view, setView] = React.useState({ top: 0, height: 0 });
  const [active, setActive] = React.useState(0);
  const [moving, setMoving] = React.useState<{
    id: string;
    to: number;
    /** Dropped, and shown there until the server's order comes. */
    dropped?: boolean;
  } | null>(null);

  const shown = React.useMemo(() => {
    if (!moving) return rows;
    const row = rows.find((r) => r.id === moving.id);
    if (!row) return rows;
    const rest = rows.filter((r) => r !== row);
    rest.splice(moving.to, 0, row);
    return rest;
  }, [rows, moving]);
  const at = Math.min(active, shown.length - 1);
  const held = !!moving && !moving.dropped;

  const pickUp = (id: string) => {
    const from = rows.findIndex((r) => r.id === id);
    if (from < 0) return;
    setMoving({ id, to: from });
    setActive(from);
  };
  React.useEffect(() => {
    if (!carry || !rows.some((r) => r.id === carry)) return;
    pickUp(carry);
    scroller.current?.focus({ preventScroll: true });
    onCarried();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each row picked up
  }, [carry, rows]);

  /** By the pointer, which scrolls the list itself. */
  const dragging = React.useRef(false);
  const drop = async (id: string, to: number) => {
    const row = rows.find((r) => r.id === id);
    if (!row || rows[to] === row) return setMoving(null);
    setActive(to);
    setMoving({ id, to, dropped: true });
    await onMove(row, to);
    setMoving(null);
  };

  React.useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () =>
      setView((v) =>
        v.top === el.scrollTop && v.height === el.clientHeight
          ? v
          : { top: el.scrollTop, height: el.clientHeight }
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener('scroll', measure, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', measure);
    };
  }, []);
  React.useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !el.clientHeight || dragging.current) return;
    const top = at * ROW;
    const margin = EDGE_ROWS * ROW;
    if (top - margin < el.scrollTop) el.scrollTop = Math.max(0, top - margin);
    else if (top + ROW + margin > el.scrollTop + el.clientHeight)
      el.scrollTop = top + ROW + margin - el.clientHeight;
  }, [at]);

  const first = Math.max(0, Math.floor(view.top / ROW) - OVERSCAN);
  const last = Math.min(
    shown.length - 1,
    Math.ceil((view.top + view.height) / ROW) + OVERSCAN
  );
  const nearEnd = React.useRef(onNearEnd);
  nearEnd.current = onNearEnd;
  React.useEffect(() => {
    if (Math.max(last, at) >= shown.length - 20) nearEnd.current?.();
  }, [last, at, shown.length]);

  const go = (index: number) => {
    const next = Math.max(0, Math.min(shown.length - 1, index));
    setActive(next);
    if (held) setMoving({ id: moving.id, to: next });
    else if (shown[next]) onActive?.(shown[next]);
  };
  const press = (row: ArrangeRow | undefined) => {
    if (held) void drop(moving.id, row ? shown.indexOf(row) : moving.to);
    // With a remote, a press says what can be done, as a hold is easily missed.
    else if (row && usingKeys() && tvLayout()) onOptions(row);
    else if (row && canHide) onToggle(row);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const page = Math.max(1, Math.floor(view.height / ROW) - 1);
    switch (e.key) {
      case 'ArrowDown':
        go(at + 1);
        break;
      case 'ArrowUp':
        if (at > 0) go(at - 1);
        else if (!held) onLeaveUp();
        break;
      case 'PageDown':
        go(at + page);
        break;
      case 'PageUp':
        go(at - page);
        break;
      case 'Home':
        go(0);
        break;
      case 'ArrowLeft':
      case 'ArrowRight':
        if (!held) onSide(e.key === 'ArrowLeft' ? 'left' : 'right');
        break;
      case 'Enter':
      case ' ':
        press(shown[at]);
        break;
      case 'Escape':
        if (held) setMoving(null);
        else runAction('back');
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  };
  const indexAt = (clientY: number) => {
    const box = scroller.current!.getBoundingClientRect();
    const y = clientY - box.top + scroller.current!.scrollTop;
    return Math.max(0, Math.min(shown.length - 1, Math.floor(y / ROW)));
  };

  const latest = React.useRef({ indexAt, drop });
  latest.current = { indexAt, drop };
  /** Follows the pointer wherever it goes until it lets go, as rows change under it. */
  const drag = (id: string, index: number, pointerId: number) => {
    let y = NaN;
    let to = index;
    dragging.current = true;
    setActive(index);
    setMoving({ id, to });
    const follow = () => {
      if (Number.isNaN(y)) return;
      const next = latest.current.indexAt(y);
      if (next === to) return;
      to = next;
      setMoving({ id, to });
      setActive(to);
    };
    // Held at an edge, the list goes on past it.
    const timer = setInterval(() => {
      const el = scroller.current;
      if (!el || Number.isNaN(y)) return;
      const box = el.getBoundingClientRect();
      const by = y < box.top + EDGE ? -1 : y > box.bottom - EDGE ? 1 : 0;
      if (!by) return;
      el.scrollTop += by * ROW;
      follow();
    }, EDGE_MS);
    const onMoved = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      y = e.clientY;
      follow();
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      dragging.current = false;
      clearInterval(timer);
      window.removeEventListener('pointermove', onMoved);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      // Letting go off the handle is a click on the row, which would hide it.
      const swallow = (click: MouseEvent) => click.stopPropagation();
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true));
      if (e.type === 'pointerup') void latest.current.drop(id, to);
      else setMoving(null);
    };
    window.addEventListener('pointermove', onMoved);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };
  /** Where the mouse last was, as a list that scrolls under it moves it too. */
  const mouse = React.useRef(NaN);

  return (
    <div
      ref={scroller}
      data-ui="arrange-list"
      data-moving={held || undefined}
      role="listbox"
      tabIndex={0}
      data-focus="own"
      data-holds
      aria-label={label}
      aria-activedescendant={shown[at] && `arrange-${shown[at].id}`}
      onKeyDown={onKeyDown}
      onPointerMove={(e) => {
        const { clientY, buttons, pointerType } = e;
        const still = clientY === mouse.current;
        mouse.current = clientY;
        // Picked up from its options, it follows the mouse until a click.
        if (held && !still && !buttons && pointerType === 'mouse')
          go(indexAt(clientY));
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (held) return;
        const row = (e.target as Element).closest<HTMLElement>('[data-index]');
        const index = row ? Number(row.dataset.index) : at;
        setActive(index);
        if (shown[index]) onOptions(shown[index]);
      }}
      className={cn(
        'over-art relative overflow-y-auto overscroll-contain rounded-xl bg-[--background] [scrollbar-width:thin]',
        className
      )}
    >
      <div className="relative" style={{ height: shown.length * ROW }}>
        {shown.slice(first, last + 1).map((row, i) => {
          const index = first + i;
          const carried = moving?.id === row.id;
          const Eye = row.hidden ? BiHide : BiShow;
          return (
            <div
              key={row.id}
              id={`arrange-${row.id}`}
              role="option"
              aria-selected={index === at}
              data-ui="arrange-row"
              data-index={index}
              data-hidden={row.hidden || undefined}
              data-active={index === at || undefined}
              className="absolute inset-x-0 px-1 py-0.5"
              style={{ top: index * ROW, height: ROW }}
            >
              <div
                data-focus-frame={index === at || undefined}
                onClick={() => {
                  setActive(index);
                  if (!held) onActive?.(row);
                  press(row);
                }}
                className={cn(
                  'flex h-full cursor-pointer items-center gap-3 rounded-lg px-3 text-sm',
                  carried
                    ? 'bg-white text-black'
                    : index === at
                      ? 'bg-white/15'
                      : row.id === current
                        ? 'bg-white/[0.07]'
                        : 'hover:bg-white/5'
                )}
              >
                {canHide && (
                  <Eye
                    className={cn(
                      'size-5 flex-none',
                      row.hidden && !carried && 'text-[--muted]'
                    )}
                    aria-label={row.hidden ? t`Hidden` : t`Shown`}
                  />
                )}
                {row.logo && (
                  <CachedImage
                    src={row.logo}
                    alt=""
                    className="h-8 w-12 flex-none object-contain"
                  />
                )}
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate font-medium',
                    row.hidden && !carried && 'text-[--muted] line-through'
                  )}
                >
                  {row.name}
                </span>
                {!carried && row.marks}
                {carried ? (
                  <span className="flex-none text-xs font-semibold">
                    {!held ? (
                      <Trans>Saving</Trans>
                    ) : tvLayout() ? (
                      <Trans>OK to drop</Trans>
                    ) : (
                      <Trans>Moving</Trans>
                    )}
                  </span>
                ) : (
                  row.note && (
                    <span className="flex-none text-xs tabular-nums text-[--muted]">
                      {row.note}
                    </span>
                  )
                )}
                {canMove && (
                  <span
                    data-ui="arrange-handle"
                    title={t`Drag to move`}
                    className="-me-2 flex h-full w-9 flex-none cursor-grab touch-none items-center justify-center"
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => {
                      if (moving || e.button) return;
                      e.preventDefault();
                      drag(row.id, index, e.pointerId);
                    }}
                  >
                    <BiMenu className="size-5" aria-hidden />
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
