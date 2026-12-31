import { expect, it } from 'vitest';
import { channelsWithNew, isNew } from './fresh';
import type { TubeItem } from './parse';

/* eslint-disable lingui/no-unlocalized-strings -- YouTube's words */
const video = (id: string, by: string, when: string): TubeItem => ({
  kind: 'video',
  id,
  title: id,
  lines: [by, `58k views · ${when}`],
});

it.each([
  ['17 hr ago', true],
  ['2 hours ago', true],
  ['5 min ago', true],
  ['1 day ago', false],
  ['3 weeks ago', false],
  ['2 months ago', false],
  ['1 mo ago', false],
])('%s', (when, fresh) => expect(isNew(video('a', 'X', when))).toBe(fresh));

it('names the channels with something new that is unwatched', () => {
  const items = [
    video('a', 'Cats', '2 hr ago'),
    video('b', 'Dogs', '3 hr ago'),
    video('c', 'Fish', '2 days ago'),
  ];
  expect(channelsWithNew(items, (id) => id === 'b')).toEqual(new Set(['Cats']));
});
