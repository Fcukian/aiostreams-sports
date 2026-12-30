import { expect, it } from 'vitest';
import { arrange, SIZES, USUAL_SIZE } from './arrange';

/* eslint-disable lingui/no-unlocalized-strings -- names for tests */
const on = (count: number, size: number) =>
  arrange(count, SIZES[size], 1280, 720);

it('gives one game the whole screen', () => {
  expect(on(1, USUAL_SIZE)).toEqual({
    screens: [{ x: 0, y: 0, width: 1280, height: 720 }],
    line: false,
  });
});

it('keeps the main screen as it is with two games or three', () => {
  const [two, three] = [on(2, USUAL_SIZE), on(3, USUAL_SIZE)];
  expect(two.screens).toEqual(three.screens.slice(0, 2));
  expect([two.line, three.line]).toEqual([false, false]);
});

it('puts the scores along the bottom once nothing is left under the small ones', () => {
  expect(on(3, SIZES.length - 1).line).toBe(true);
  expect(on(2, SIZES.length - 1).line).toBe(false);
});

it('overlaps nothing at any size', () => {
  for (const count of [2, 3])
    for (const size of SIZES.keys()) {
      const { screens, scores } = on(count, size);
      const all = [...screens, scores!];
      for (const a of all) {
        expect(a.y).toBeGreaterThanOrEqual(0);
        expect(a.x + a.width).toBeLessThanOrEqual(1280);
        expect(a.y + a.height).toBeLessThanOrEqual(720.01);
        for (const b of all)
          if (a !== b)
            expect(
              a.x + a.width <= b.x ||
                b.x + b.width <= a.x ||
                a.y + a.height <= b.y + 0.01 ||
                b.y + b.height <= a.y + 0.01
            ).toBe(true);
      }
    }
});
