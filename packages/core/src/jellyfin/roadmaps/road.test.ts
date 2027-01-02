import { describe, expect, it } from 'vitest';
import more from './more.json' with { type: 'json' };
import packs from './packs.json' with { type: 'json' };
import {
  along,
  namesake,
  orderOf,
  readMore,
  readRoadMaps,
  seenFrom,
  stateOf,
  stopsAlong,
  withMore,
  type RoadStop,
  type SeenRow,
} from './road.js';

const NOW = Date.UTC(2026, 11, 30);
const row = (over: Partial<SeenRow>): SeenRow => ({
  ids: ['tt1'],
  kind: 'movie',
  season: null,
  episode: null,
  played: true,
  positionMs: 0,
  durationMs: 0,
  at: 1,
  ...over,
});
const film = (n: number): RoadStop => ({
  key: `film-${n}`,
  type: 'movie',
  title: `Film ${n}`,
  imdb: `tt${n}`,
  tmdb: n,
});
const show = (over: Partial<RoadStop> = {}): RoadStop => ({
  key: 'show',
  type: 'tv',
  title: 'Show',
  imdb: 'tt9',
  ...over,
});
const episode = (season: number, number: number, over: Partial<SeenRow> = {}) =>
  row({ ids: ['tt9'], kind: 'episode', season, episode: number, ...over });

describe('the lists shipped', () => {
  const extra = readMore(more);
  const plain = readRoadMaps(packs);
  const maps = plain.map((map) =>
    withMore(
      map,
      extra.find((m) => m.id === map.id)
    )
  );
  it('all read, under ids of their own', () => {
    expect(maps).toHaveLength(packs.length);
    expect(new Set(maps.map((m) => m.id)).size).toBe(maps.length);
  });
  it('name only stops they have, each with an id to find it by', () => {
    for (const map of maps) {
      const keys = new Set(map.nodes.map((n) => n.key));
      expect(keys.size).toBe(map.nodes.length);
      for (const order of Object.values(map.routes))
        expect(order.keys.filter((key) => !keys.has(key))).toEqual([]);
      for (const node of map.nodes)
        expect(
          node.imdb ?? node.tmdb ?? node.tvdb,
          `${map.id} ${node.key}`
        ).toBeTruthy();
    }
  });
  it('are filled in where their source leaves titles out, once', () => {
    for (const one of extra) {
      const before = plain.find((m) => m.id === one.id)!;
      const after = withMore(before, one);
      expect(after.nodes.length).toBe(before.nodes.length + one.nodes.length);
      expect(withMore(after, one)).toEqual(after);
      for (const { after: places } of one.nodes)
        for (const [id, previous] of Object.entries(places))
          expect(['', ...after.routes[id].keys]).toContain(previous);
    }
    const mcu = stopsAlong(
      maps.find((m) => m.id === 'mcu')!,
      'release',
      Date.UTC(2027, 0, 2)
    );
    expect(mcu.find((s) => s.key === 'daredevil-born-again-s3')!.due).toBe(
      Date.UTC(2027, 2, 1)
    );
    const evil = maps.find((m) => m.id === 'evil-dead')!;
    expect(stopsAlong(evil, 'release', NOW).at(-2)!.title).toBe(
      'Evil Dead Burn'
    );
  });
  it('name a logo they have', () => {
    for (const { id, logo, nodes } of maps)
      if (logo)
        expect(
          nodes.map((n) => n.key),
          id
        ).toContain(logo);
  });
  it('end on a finale that is not out yet', () => {
    const mcu = maps.find((m) => m.id === 'mcu')!;
    const last = stopsAlong(mcu, 'release', NOW).at(-1)!;
    expect(last.due).toBeGreaterThan(NOW);
  });
  it('hold back what comes out later', () => {
    const shrek = maps.find((m) => m.id === 'shrek')!;
    const last = (now: number) => stopsAlong(shrek, undefined, now).at(-1)!;
    expect(last(NOW).due).toBe(Date.UTC(2027, 5, 30));
    expect(last(Date.UTC(2027, 6, 1)).due).toBeUndefined();
  });
  it('leave the season out of a title', () => {
    const titles = maps.flatMap((m) =>
      stopsAlong(m, 'release', NOW).map((s) => s.title)
    );
    expect(titles.filter((title) => /\(.*season/i.test(title))).toEqual([]);
    expect(titles).toContain('Avatar: The Last Airbender (Live Action)');
  });
  it('go in the order of the story where they have one', () => {
    const has = (id: string) => orderOf(maps.find((m) => m.id === id)!);
    expect(has('mcu')).toBe('chronological');
    expect(has('doctor-who')).toBe('release');
  });
  it('take their logo from the title with their name', () => {
    const of = (id: string) => namesake(maps.find((m) => m.id === id)!);
    expect(of('hunger-games')).toBeTruthy();
    expect(of('mcu')).toBeUndefined();
  });
  it('fall back to the usual order', () => {
    const mcu = maps.find((m) => m.id === 'mcu')!;
    expect(stopsAlong(mcu, 'toString', NOW)).toEqual(
      stopsAlong(mcu, undefined, NOW)
    );
  });
});

describe('stateOf', () => {
  it('forget a film marked unwatched, whichever of its ids holds the mark', () => {
    const mark = { played: false, at: 5 };
    const of = (...rows: SeenRow[]) =>
      stateOf(film(5), seenFrom(rows), undefined).state;
    const played = row({ ids: ['tmdb:5'], at: 2 });
    expect(of(played)).toBe('seen');
    expect(of(played, row({ ids: ['tt5'], ...mark }))).toBe('none');
    expect(of(row({ ids: ['tt5'], ...mark }), played)).toBe('none');
    // Watched again since.
    expect(
      of(row({ ids: ['tt5'], ...mark }), row({ ids: ['tmdb:5'], at: 9 }))
    ).toBe('seen');
    const ep = (over: Partial<SeenRow>) => episode(1, 1, over);
    const left = seenFrom([
      ep({ at: 2 }),
      ep({ ids: ['tvdb:9', 'tt9'], ...mark }),
      episode(1, 2),
    ]);
    expect([...left.shows.get('tt9')!.episodes.keys()]).toEqual(['1:2']);
  });
  it('knows a film by any of its ids', () => {
    const seen = seenFrom([row({ ids: ['tmdb:5'] })]);
    expect(stateOf(film(5), seen, undefined).state).toBe('seen');
    expect(stateOf(film(6), seen, undefined).state).toBe('none');
  });
  it('says what is left of a film', () => {
    const seen = seenFrom([
      row({ played: false, positionMs: 40, durationMs: 100 }),
    ]);
    expect(stateOf(film(1), seen, undefined)).toMatchObject({
      state: 'part',
      share: 0.4,
      leftMs: 60,
    });
  });
  const aired: [number, number][] = [
    [1, 1],
    [1, 2],
    [2, 1],
    [2, 2],
  ];
  it('counts only the seasons a stop is of', () => {
    const seen = seenFrom([episode(1, 1), episode(1, 2)]);
    expect(stateOf(show({ seasons: [1] }), seen, aired).state).toBe('seen');
    expect(stateOf(show({ seasons: [2] }), seen, aired).state).toBe('none');
    expect(stateOf(show(), seen, aired)).toMatchObject({
      state: 'part',
      share: 0.5,
      episode: { season: 2, episode: 1 },
    });
  });
  it('goes on with an episode part watched', () => {
    const seen = seenFrom([
      episode(1, 1),
      episode(1, 2, { played: false, positionMs: 5, durationMs: 20, at: 2 }),
    ]);
    expect(stateOf(show(), seen, aired)).toMatchObject({
      leftMs: 15,
      episode: { season: 1, episode: 2 },
    });
  });
  it('waits for a season that has not started', () => {
    const next = show({ seasons: [3] });
    expect(stateOf(next, seenFrom([episode(1, 1)]), aired).state).toBe('soon');
  });
  it('goes on after the latest rather than back to a gap', () => {
    const seen = seenFrom([episode(2, 1, { at: 5 })]);
    expect(stateOf(show(), seen, aired).episode).toEqual({
      season: 2,
      episode: 2,
    });
  });
  it('is part watched while the episodes are not known', () => {
    expect(stateOf(show(), seenFrom([episode(1, 1)]), undefined).state).toBe(
      'part'
    );
  });
  it('counts a special, which the count of a show leaves out', () => {
    const special = show({ seasons: [0], episodeRange: { from: 4, to: 4 } });
    expect(stateOf(special, seenFrom([episode(0, 4)]), aired).state).toBe(
      'seen'
    );
  });
  it('keeps to an episode range', () => {
    const half = show({ seasons: [1], episodeRange: { from: 1, to: 1 } });
    expect(stateOf(half, seenFrom([episode(1, 1)]), aired).state).toBe('seen');
  });
});

describe('along', () => {
  const states = (rows: SeenRow[]) =>
    [1, 2, 3].map((n) => stateOf(film(n), seenFrom(rows), undefined));
  it('starts at the beginning', () => {
    expect(along(states([]))).toMatchObject({ state: 'start', next: 0, of: 3 });
  });
  it('passes over what was skipped', () => {
    expect(along(states([row({ ids: ['tt2'] })]))).toMatchObject({
      state: 'next',
      next: 2,
      seen: 1,
    });
  });
  it('comes back to it at the end', () => {
    expect(
      along(
        states([row({ ids: ['tt2'], at: 1 }), row({ ids: ['tt3'], at: 2 })])
      )
    ).toMatchObject({ state: 'next', next: 0 });
  });
  it('is done with everything watched', () => {
    expect(
      along(states([1, 2, 3].map((n) => row({ ids: [`tt${n}`], at: n }))))
    ).toMatchObject({ state: 'done', next: -1, seen: 3 });
  });
});
