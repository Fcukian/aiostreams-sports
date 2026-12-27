import React from 'react';
import type { SportsLeague } from '@aiostreams/core';
import { cn } from '@aiostreams/ui/core/styling';
import { CachedImage } from '@/components/cached-image';

/** A league's logo on its colours, or its short name where it has none that loads. */
export function LeagueLogo({
  league,
  fallback,
  className,
}: {
  league: SportsLeague | undefined;
  /** The one its scoreboard gives. */
  fallback?: string;
  className?: string;
}) {
  const [failed, setFailed] = React.useState<string[]>([]);
  const look = league?.look;
  // The scoreboard's is drawn for dark pages, so a white disc takes its other one.
  const light = look?.disc
    ? fallback?.replace('/500-dark/', '/500/')
    : undefined;
  const src = [look?.url, light, fallback].find(
    (url) => url && !failed.includes(url)
  );
  return (
    <span
      aria-hidden
      data-ui="league-logo"
      className={cn(
        'flex size-7 flex-none items-center justify-center overflow-hidden rounded-md bg-white/10 text-[0.5rem] font-bold leading-none text-white',
        className
      )}
      style={
        look?.disc
          ? { background: 'white', color: 'black' }
          : look && {
              background: `linear-gradient(135deg, ${look.from}, ${look.to})`,
            }
      }
    >
      {src ? (
        <CachedImage
          src={src}
          alt=""
          loading="lazy"
          onError={() => setFailed((was) => [...was, src])}
          className={cn(
            'size-[80%] object-contain',
            look?.white && src === look.url && 'brightness-0 invert'
          )}
        />
      ) : (
        (league?.short ?? league?.name ?? '').slice(0, 4)
      )}
    </span>
  );
}
