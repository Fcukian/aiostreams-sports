import { t } from '@lingui/core/macro';
import { cn } from '@aiostreams/ui/core/styling';
import { BiCheck } from 'react-icons/bi';
import { Emblem } from './emblem';
import { shade, type RoadCard } from './road';
import { stopName } from './use-roads';

const WINDS = 'M-6 44C40 66 70 6 128 22s74 44 146 4';

function whereTo(road: RoadCard): string {
  const title = road.Next ? stopName(road.Next) : '';
  if (road.State === 'done' || !title) return t`All watched`;
  if (road.State === 'continue') return t`Continue: ${title}`;
  if (road.State === 'next') return t`Up next: ${title}`;
  return t`Starts with: ${title}`;
}

/** A franchise, and how far along its road the user is. */
export function RoadTile({
  road,
  onOpen,
  picked,
}: {
  road: RoadCard;
  onOpen(): void;
  /** While choosing which go on Home: whether this one does. */
  picked?: boolean;
}) {
  const { Accent: accent, Seen: seen, Of: of } = road;
  return (
    <button
      type="button"
      data-ui="road-card"
      data-state={road.State}
      data-focus="own"
      aria-pressed={picked}
      onClick={onOpen}
      className={cn(
        'block w-full text-start transition-opacity',
        picked === false && 'opacity-50'
      )}
    >
      <span
        data-focus-frame
        className="relative flex h-44 w-full flex-col overflow-hidden rounded-xl px-5 py-4 ring-1 ring-white/5"
        style={{ backgroundColor: shade(accent, 0.2) }}
      >
        <svg
          viewBox="0 0 268 62"
          aria-hidden
          className="absolute end-0 top-3 h-[3.75rem] w-[16rem] rtl:-scale-x-100"
          fill="none"
        >
          <path d={WINDS} stroke="#000" strokeOpacity={0.35} strokeWidth={16} />
          <path
            d={WINDS}
            stroke={accent}
            strokeOpacity={0.6}
            strokeWidth={2}
            strokeDasharray="9 9"
          />
        </svg>
        <span
          className="relative flex size-12 items-center justify-center rounded-full bg-gray-950"
          style={{ boxShadow: `0 0 0 2px ${accent}` }}
        >
          <Emblem name={road.Emblem} accent={accent} className="size-7" />
        </span>
        {picked && (
          <span className="absolute end-3 top-3 flex size-8 items-center justify-center rounded-full bg-white text-2xl text-gray-950">
            <BiCheck />
          </span>
        )}
        <span className="mt-auto truncate text-lg font-bold text-white">
          {road.Name}
        </span>
        <span className="truncate text-sm text-gray-200">{whereTo(road)}</span>
        <span className="mt-2.5 flex items-center gap-3">
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/20">
            <span
              className="block h-full rounded-full"
              style={{
                width: `${of ? (100 * seen) / of : 0}%`,
                backgroundColor: accent,
              }}
            />
          </span>
          <span className="flex-none text-xs tabular-nums text-gray-200">
            {t`${seen} of ${of}`}
          </span>
        </span>
      </span>
    </button>
  );
}
