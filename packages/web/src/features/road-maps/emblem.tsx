import React from 'react';
import { BiMapAlt } from 'react-icons/bi';

/*
 * Shapes from game-icons.net by Lorc, Delapouite and contributors, CC BY 3.0,
 * credited on the road maps page.
 */
let shapes: Record<string, string> | undefined;
let loading: Promise<unknown> | undefined;

function useShapes() {
  const [, redraw] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    if (shapes) return;
    let here = true;
    loading ??= import('./emblems.json').then(
      (file) => {
        shapes = file.default as Record<string, string>;
      },
      () => {
        loading = undefined;
      }
    );
    void loading.then(() => here && redraw());
    return () => {
      here = false;
    };
  }, []);
  return shapes;
}

/** A franchise's emblem in its own colour. */
export function Emblem({
  name,
  accent,
  className,
}: {
  name: string | undefined;
  accent: string;
  className?: string;
}) {
  const found = useShapes();
  const shape = name && found?.[name];
  if (found && !shape)
    return (
      <BiMapAlt aria-hidden className={className} style={{ color: accent }} />
    );
  return (
    <svg viewBox="0 0 512 512" aria-hidden className={className} fill={accent}>
      {shape && <path d={shape} />}
    </svg>
  );
}
