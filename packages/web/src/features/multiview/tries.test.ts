import { expect, it } from 'vitest';
import { apart, FIRST, nextTry, type Try } from './tries';

/* eslint-disable lingui/no-unlocalized-strings -- names for tests */
it('puts no two games on one channel where there is another', () => {
  expect(
    apart([['main', 'ultra'], ['main', 'tnt'], ['main']], (c) => c)
  ).toEqual([['main', 'ultra'], ['tnt', 'main'], ['main']]);
});

const has = { played: false, copies: 2, channels: 2 };
const run = (link: boolean) => {
  const all: Try[] = [FIRST];
  while (!all.at(-1)!.over) all.push(nextTry(all.at(-1)!, { ...has, link }));
  return all;
};

it('tries each twice, then its next copy, then the next channel', () => {
  expect(run(true).map((t) => [t.channel, t.copy, t.again])).toEqual([
    [0, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
    [0, 1, 1],
    [1, 0, 0],
    [1, 0, 1],
    [1, 1, 0],
    [1, 1, 1],
    [1, 1, 1],
  ]);
});

it('gives up soon where the device is what refuses', () => {
  const all = run(false);
  expect(all).toHaveLength(4);
  expect(all.at(-1)!.over).toBe('device');
});
