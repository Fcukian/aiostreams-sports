export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Arranged {
  /** The main one, then the small ones from the top. */
  screens: Rect[];
  scores?: Rect;
  /** The scores in a line along the bottom, where the small screens leave no room under them. */
  line: boolean;
}

export const MOST_SCREENS = 3;
/** The small screens' share of the width, smallest to largest. */
export const SIZES = [0.2, 0.225, 0.247, 0.275, 0.3, 0.3325];
/** Of `SIZES`, until one is picked. */
export const USUAL_SIZE = 2;

const GAP = 4;
const LINE = 36;
/** What a game takes under the small screens, and the space around them all. */
const ROW = 36;
const ROOM = 8;

/** Where each of `count` goes in `width` by `height`, all of them 16:9. */
export function arrange(
  count: number,
  share: number,
  width: number,
  height: number
): Arranged {
  const tall = (w: number) => (w * 9) / 16;
  if (count < 2)
    return { screens: [{ x: 0, y: 0, width, height }], line: false };
  const small = Math.round(width * share);
  const main = Math.min(width - small - GAP, (height * 16) / 9);
  const top = Math.round((height - tall(main)) / 2);
  const step = tall(small) + GAP;
  const x = width - small;
  const screens = [
    { x: 0, y: top, width: main, height: tall(main) },
    ...Array.from({ length: count - 1 }, (_, i) => ({
      x,
      y: top + i * step,
      width: small,
      height: tall(small),
    })),
  ];
  const under = (count - 1) * step;
  const left = tall(main) - under;
  if (left >= count * ROW + ROOM)
    return {
      screens,
      scores: { x, y: top + under, width: small, height: left },
      line: false,
    };
  return {
    screens,
    scores: { x: 0, y: height - LINE, width, height: LINE },
    line: true,
  };
}
