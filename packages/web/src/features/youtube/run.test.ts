import { expect, it } from 'vitest';
import type { TubeItem } from './parse';
import { after, before, begin, lineUp, moveTo, restOf, unqueue } from './run';

/* eslint-disable lingui/no-unlocalized-strings -- names for tests */
const video = (id: string): TubeItem => ({
  kind: 'video',
  id,
  title: id,
  lines: [],
});
const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(video);

it('plays on through a playlist, then what is suggested', () => {
  begin(a, [a, b]);
  expect(after('a', [d])).toBe(b);
  moveTo(b, 'a');
  expect(before('b')).toBe(a);
  expect(after('b', [a, d])).toBe(d);
});

it('goes back to an earlier video and forward again', () => {
  begin(a);
  moveTo(b, 'a');
  moveTo(c, 'b');
  expect(before('c')).toBe(b);
  expect(after('b', [d])).toBe(c);
  expect(before('a')).toBeUndefined();
});

it('repeats nothing that has played', () => {
  begin(a);
  moveTo(b, 'a');
  expect(after('b', [a, b, c])).toBe(c);
  expect(after('b', [a, b])).toBeUndefined();
});

it('plays what was queued before anything else, once', () => {
  begin(a, [a, b]);
  lineUp(c, 'last');
  lineUp(d, 'next');
  expect(after('a', [])).toBe(d);
  moveTo(d, 'a');
  expect(after('d', [])).toBe(c);
  unqueue('c');
  expect(after('a', [])).toBe(b);
  expect(restOf('a')).toEqual([b]);
});
