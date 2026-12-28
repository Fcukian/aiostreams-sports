import React from 'react';
import { cn } from '@aiostreams/ui/core/styling';

/** As `leading-5`. */
const LINE = 20;
/** At a pace to read at, for a line as long as this one's are. */
const PER_LETTER_MS = 55;
const LEAST_MS = 2000;
const MOST_MS = 9000;
/** The first lines are read before anything moves, though not all of a tall box. */
const OPENING_MS = 9000;

/**
 * Text in as many lines as there is room for, which rolls on by itself through
 * the rest, a line at a time, and starts over.
 */
export function RollingText({
  text,
  lines,
  className,
}: {
  text: string;
  lines: number;
  className?: string;
}) {
  const inner = React.useRef<HTMLSpanElement>(null);
  const [all, setAll] = React.useState(0);
  const [at, setAt] = React.useState(0);
  React.useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const measure = () => setAll(Math.round(el.offsetHeight / LINE));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text]);
  React.useEffect(() => setAt(0), [text, all]);
  const last = Math.max(0, all - lines);
  const [still, setStill] = React.useState(false);
  React.useEffect(() => {
    // The page kept behind another needn't roll.
    const change = () => setStill(document.hidden);
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);
  React.useEffect(() => {
    if (!last || still) return;
    const line = Math.min(
      MOST_MS,
      Math.max(LEAST_MS, (text.length / all) * PER_LETTER_MS)
    );
    const rest =
      at === 0 || at === last ? Math.min(OPENING_MS, line * lines) : line;
    const timer = setTimeout(() => setAt(at === last ? 0 : at + 1), rest);
    return () => clearTimeout(timer);
  }, [at, last, still, text, all, lines]);
  return (
    <p
      data-name="overview"
      data-rolls={last > 0 || undefined}
      className={cn(
        'flex-none overflow-hidden text-sm leading-5 text-gray-300',
        className
      )}
      style={{ height: Math.min(all || lines, lines) * LINE }}
    >
      <span
        ref={inner}
        className="block transition-transform duration-700 ease-in-out"
        style={{ transform: `translateY(${-Math.min(at, last) * LINE}px)` }}
      >
        {text}
      </span>
    </p>
  );
}
