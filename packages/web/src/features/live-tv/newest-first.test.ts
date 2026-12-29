/* eslint-disable lingui/no-unlocalized-strings -- names to read */
import { expect, it } from 'vitest';
import { newestFirst } from './newest-first';

it('runs the one hurried, then the one asked for last', async () => {
  const queue = newestFirst(1);
  const order: number[] = [];
  const work = (n: number) => () => {
    order.push(n);
    return n === 2 ? Promise.reject(new Error()) : Promise.resolve(n);
  };
  const all = [1, 2, 3, 4].map((n) => queue.run(String(n), work(n)));
  queue.hurry('2');
  await Promise.allSettled(all);
  expect(order).toEqual([1, 2, 4, 3]);
});
