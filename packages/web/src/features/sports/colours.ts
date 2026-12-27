import type { GameSide, SportsGame } from '@aiostreams/core';

/** What a side's half is painted in, and what reads on it. */
export interface Paint {
  back: string;
  text: string;
}

const LIGHT = '#ffffff';
const DARK = '#0b0c0e';
/** For a side the feed has no colour of. */
const PLAIN = ['#374151', '#64748b'];
/** Any closer, and two halves look like one. */
const APART = 90;

const parts = (hex: string) =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

function brightness(hex: string): number {
  const [r, g, b] = parts(hex).map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** As the eye has it, which tells greens apart best and blues least. */
function apart(a: string, b: string): number {
  const [x, y] = [parts(a), parts(b)];
  const mean = (x[0] + y[0]) / 2;
  const [r, g, bl] = x.map((v, i) => (v - y[i]) ** 2);
  return Math.sqrt(
    (2 + mean / 256) * r + 4 * g + (2 + (255 - mean) / 256) * bl
  );
}

const paint = (back: string): Paint => ({
  back,
  text: brightness(back) > 0.179 ? DARK : LIGHT,
});

const coloursOf = (side: GameSide | undefined, plain: string) => [
  ...[side?.color, side?.altColor].filter((c) => c !== undefined),
  plain,
];

/** Both halves, the away side in its other colour where the first ones clash. */
export function paintsOf({
  home,
  away,
}: Pick<SportsGame, 'home' | 'away'>): [Paint, Paint] {
  const [own] = coloursOf(home, PLAIN[0]);
  const others = coloursOf(away, PLAIN[1]);
  const other =
    others.find((c) => apart(own, c) > APART) ??
    // Nothing but the plain one, and it is as close.
    PLAIN[0];
  return [paint(own), paint(other)];
}
