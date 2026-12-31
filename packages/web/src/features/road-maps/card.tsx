import { t } from '@lingui/core/macro';
import React from 'react';
import { cn } from '@aiostreams/ui/core/styling';
import { BiCheck } from 'react-icons/bi';
import { CachedImage } from '@/components/cached-image';
import { Emblem } from './emblem';
import { light, shade, type RoadCard } from './road';
import { stopName, useRoadLogo } from './use-roads';

const WINDS = 'M0 24C24 32 44 24 66 15S108 2 128 13s22 13 32 12';

function whereTo(road: RoadCard): string {
  const title = road.Next ? stopName(road.Next) : '';
  if (road.State === 'done' || !title) return t`All watched`;
  if (road.State === 'continue') return t`Continue: ${title}`;
  if (road.State === 'next') return t`Up next: ${title}`;
  return t`Starts with: ${title}`;
}

/** True from when it first comes near the screen. */
function useNear(ref: React.RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = React.useState(false);
  React.useEffect(() => {
    if (near || !ref.current) return;
    const seen = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setNear(true),
      { rootMargin: '300px' }
    );
    seen.observe(ref.current);
    return () => seen.disconnect();
  }, [near, ref]);
  return near;
}

/** A franchise as a poster, and how far along its road the user is. */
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
  const { Accent: accent, Seen: seen, Of: of, Name: name } = road;
  const button = React.useRef<HTMLButtonElement>(null);
  const logo = useRoadLogo(road, useNear(button));
  const [broken, setBroken] = React.useState<string>();
  const share = of ? (100 * seen) / of : 0;
  const bright = light(accent);
  return (
    <button
      ref={button}
      type="button"
      data-ui="road-card"
      data-state={road.State}
      data-focus="own"
      aria-pressed={picked}
      aria-label={`${name}, ${whereTo(road)}`}
      onClick={onOpen}
      className={cn(
        'block w-full transition-opacity',
        picked === false && 'opacity-50'
      )}
    >
      <span
        data-focus-frame
        className="relative block aspect-[2/3] w-full overflow-hidden rounded-xl ring-1 ring-white/10"
        style={{
          // eslint-disable-next-line lingui/no-unlocalized-strings -- CSS
          background: `radial-gradient(circle at 50% 18%, ${shade(accent, 0.62)}, ${shade(accent, 0.12)} 68%)`,
        }}
      >
        <span className="absolute inset-x-0 top-[7%] flex h-[26%] justify-center">
          <Emblem name={road.Emblem} accent={bright} className="h-full" />
        </span>
        <span className="absolute inset-x-[7%] top-[38%] flex h-[25%] items-center justify-center">
          {logo && logo !== broken ? (
            <CachedImage
              src={logo}
              alt=""
              onError={() => setBroken(logo)}
              className="max-h-full max-w-full object-contain"
            />
          ) : (
            <span className="line-clamp-3 text-center text-[1.05rem] font-extrabold leading-tight tracking-tight text-white">
              {name}
            </span>
          )}
        </span>
        <span
          className="absolute left-1/2 top-[68%] h-0.5 w-1/5 -translate-x-1/2 rounded-full"
          style={{ backgroundColor: bright }}
        />
        <span className="absolute inset-x-0 top-[72%] text-center text-[0.72rem] font-bold uppercase tracking-wide text-gray-100">
          {seen ? t`${seen} of ${of} watched` : t`${of} titles`}
        </span>
        <svg
          viewBox="0 0 160 34"
          aria-hidden
          className="absolute inset-x-0 bottom-[2%] w-full rtl:-scale-x-100"
          fill="none"
        >
          <path
            d={WINDS}
            stroke="#fff"
            strokeOpacity={0.28}
            strokeWidth={2.5}
            strokeDasharray="5 3"
          />
          {share > 0 && (
            <path
              d={WINDS}
              pathLength={100}
              stroke={bright}
              strokeWidth={3}
              strokeDasharray={`${share} 200`}
            />
          )}
        </svg>
        {picked && (
          <span className="absolute end-2 top-2 flex size-7 items-center justify-center rounded-full bg-white text-xl text-gray-950">
            <BiCheck />
          </span>
        )}
      </span>
    </button>
  );
}
