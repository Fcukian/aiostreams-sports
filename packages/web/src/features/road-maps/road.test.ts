/* eslint-disable lingui/no-unlocalized-strings -- made up titles */
import { describe, expect, it } from 'vitest';
import {
  chaptersOf,
  episodeOf,
  forHome,
  pathThrough,
  reachedOf,
  type RoadCard,
  type Stop,
} from './road';

const card = (over: Partial<RoadCard>): RoadCard => ({
  Id: 'a',
  Name: 'A',
  Category: 'other',
  Popularity: 1,
  Accent: '#ffffff',
  Seen: 0,
  Of: 3,
  State: 'start',
  At: 0,
  ...over,
});
const stop = (over: Partial<Stop>): Stop => ({
  Key: 'k',
  Title: 'T',
  Kind: 'film',
  State: 'none',
  Share: 0,
  ...over,
});

describe('forHome', () => {
  it('puts what is under way first, then what was picked, then the best known', () => {
    const roads = [
      card({ Id: 'known', Popularity: 90 }),
      card({ Id: 'finished', At: 9, State: 'done' }),
      card({ Id: 'older', At: 1, State: 'next' }),
      card({ Id: 'picked' }),
      card({ Id: 'newer', At: 2, State: 'continue' }),
      card({ Id: 'hidden', At: 5, State: 'next' }),
    ];
    expect(
      forHome(roads, { home: { picked: true, hidden: false } }).map((r) => r.Id)
    ).toEqual(['newer', 'older', 'picked', 'known', 'finished']);
  });
});

describe('chaptersOf', () => {
  it('uses the names of the story where each is in one piece', () => {
    const chapters = chaptersOf([
      stop({ Group: 'One', State: 'seen', Year: 2008 }),
      stop({ Group: 'One', Year: 2010 }),
      stop({ Group: 'Two', State: 'soon', Year: 2027 }),
    ]);
    expect(chapters).toMatchObject([
      { name: 'One', from: 0, to: 2, seen: 1, of: 2, years: '2008–2010' },
      { name: 'Two', from: 2, to: 3, seen: 0, of: 0, years: '2027' },
    ]);
  });
  it('goes by tens where an order jumps about', () => {
    const stops = Array.from({ length: 23 }, (_, i) =>
      stop({ Group: i % 2 ? 'One' : 'Two' })
    );
    expect(chaptersOf(stops).map((c) => [c.from, c.to])).toEqual([
      [0, 10],
      [10, 20],
      [20, 23],
    ]);
  });
});

it('colours a road as far as was watched', () => {
  const Stops = [stop({ State: 'seen' }), stop({}), stop({ State: 'soon' })];
  expect(reachedOf({ State: 'start', Next: 0, Stops })).toBe(-1);
  expect(reachedOf({ State: 'next', Next: 1, Stops })).toBe(1);
  expect(reachedOf({ State: 'done', Next: -1, Stops })).toBe(0);
});

it('finds the episode to play', () => {
  const episodes = [
    [0, 1],
    [1, 1],
    [1, 2],
    [2, 1],
  ].map(([s, e]) => ({ ParentIndexNumber: s, IndexNumber: e }));
  expect(episodeOf(stop({ Kind: 'show' }), episodes)).toBe(episodes[1]);
  expect(episodeOf(stop({ Seasons: [2] }), episodes)).toBe(episodes[3]);
  expect(
    episodeOf(stop({ Episode: { Season: 1, Episode: 2 } }), episodes)
  ).toBe(episodes[2]);
});

it('draws through every point', () => {
  expect(
    pathThrough([
      [0, 10],
      [100, 30],
    ])
  ).toBe('M0 10C50 10 50 30 100 30');
});
