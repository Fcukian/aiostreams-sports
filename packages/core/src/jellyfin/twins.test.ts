import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Programme } from './livetv.js';

vi.mock('../db/repositories/jellyfin.js', () => ({ JellyfinRepository: {} }));
vi.mock('../utils/cache.js', () => ({
  Cache: {
    getInstance: () => ({ get: async () => undefined, set: async () => {} }),
  },
}));
vi.mock('../utils/index.js', () => ({
  createLogger: () => ({ warn() {} }),
  appConfig: { mediaInfo: { ffprobePath: 'ffprobe' } },
}));
vi.mock('./library.js', () => ({}));
vi.mock('./livetv.js', () => ({ catchupDaysOf: () => 0 }));

let t: typeof import('./twins.js');
let s: typeof import('./stations.js');
let l: typeof import('./live-layout.js');
let read: typeof import('./channel-names.js').readChannelName;
beforeAll(async () => {
  t = await import('./twins.js');
  s = await import('./stations.js');
  l = await import('./live-layout.js');
  read = (await import('./channel-names.js')).readChannelName;
});

const HOUR = 3_600_000;
const guide = (titles: string[], shift = 0) =>
  titles.map((title, i) => ({
    title,
    start: i * 2 * HOUR + shift,
    end: (i + 1) * 2 * HOUR + shift,
  })) as Programme[];
const DAY = ['Football', 'Darts', 'NFL', 'News', 'Golf', 'Boxing'];

describe('two guides', () => {
  it('are one where the programmes are, however written', () => {
    expect(t.sameGuide(guide(DAY), guide(DAY.map((d) => `${d}!`)))).toBe(true);
    expect(t.sameGuide(guide(DAY), guide(DAY, 60_000))).toBe(true);
  });
  it('part over other programmes, or the same an hour on', () => {
    expect(t.sameGuide(guide(DAY), guide([...DAY].reverse()))).toBe(false);
    expect(t.sameGuide(guide(DAY), guide(DAY, HOUR))).toBe(false);
  });
  it('say nothing without enough to go by', () => {
    expect(t.sameGuide(guide(DAY), [])).toBeNull();
    expect(t.sameGuide(guide(['A', 'B']), guide(['A', 'B']))).toBeNull();
    const blank = guide(DAY.map(() => 'No information'));
    expect(t.sameGuide(blank, blank)).toBeNull();
    // Alike but for a programme or two.
    const other = [...DAY.slice(0, 4), 'X', 'Y'];
    expect(t.sameGuide(guide(DAY), guide(other))).toBeNull();
  });
});

const NAMES = [
  'UK: Main Event FHD2',
  'UK: Main Event UHD',
  'Main Event UHD3',
  'UK: Main Event ROI',
  'UK: Premier FHD',
  'US: News HD',
  'UK: News HD',
  'News FHD2',
  'UK: Sports UHD 1',
];
const channels = NAMES.map((name, i) => ({
  meta: { type: 'tv', id: `${i}`, name },
  number: `${i}`,
})) as never;
const known = (ids: number[], same = true) => ({
  rev: 'x',
  channels: Object.fromEntries(
    ids.map((i) => [`tv|${i}`, { as: 'tv|uk|mainevent', same, at: 0 }])
  ),
});
const build = (layout = l.NO_LAYOUT, twins = t.NO_TWINS) =>
  s.buildStations(channels, layout, { rev: '', at: 0, channels: {} }, 0, twins);
const names = (st?: { copies: { listed: { meta: { name?: string } } }[] }) =>
  st!.copies.map((c) => c.listed.meta.name);

describe('copies named otherwise', () => {
  it('hint at one station, or at several where the name has no country', () => {
    const { hints } = t.hintsAmong(channels);
    expect(hints.map((h) => [h.key, h.stations])).toEqual([
      ['tv|0', ['tv|uk|mainevent']],
      ['tv|2', ['tv|uk|mainevent']],
      ['tv|3', ['tv|uk|mainevent']],
      ['tv|7', ['tv|us|news', 'tv|uk|news']],
    ]);
  });
  it('join it only once the guide agrees, under its own name', () => {
    expect(names(build().get('tv|1'))).toEqual(['UK: Main Event UHD']);
    const joined = build(undefined, known([0, 2, 3]));
    const station = joined.get('tv|0')!;
    expect([station.key, station.name]).toEqual(['tv|1', 'UK: Main Event']);
    expect(names(station)).toEqual([
      'UK: Main Event UHD',
      'Main Event UHD3',
      'UK: Main Event FHD2',
      'UK: Main Event ROI',
    ]);
    expect(build(undefined, known([0], false)).get('tv|0')!.key).toBe('tv|0');
  });
  it('join by hand, and leave the same way', () => {
    const joined = l.applyLayoutEdit(l.NO_LAYOUT, {
      op: 'alike',
      channel: 'tv|4',
      to: 'tv|1',
      alike: true,
    });
    expect(build(joined).get('tv|4')!.key).toBe('tv|1');
    const left = l.applyLayoutEdit(joined, {
      op: 'separate',
      channel: 'tv|4',
      apart: true,
    });
    expect(build(left).get('tv|4')!.key).toBe('tv|4');
    const apart = l.applyLayoutEdit(l.NO_LAYOUT, {
      op: 'separate',
      channel: 'tv|0',
      apart: true,
    });
    expect(build(apart, known([0])).get('tv|0')!.key).toBe('tv|0');
  });
});

describe('names', () => {
  const alike = (a: string, b: string) => t.namesAlike(read(a), read(b));
  it('may be one written another way', () => {
    expect(alike('UK: Sky Sports F1', 'UK: Sky Sport F1')).toBe(true);
    expect(alike('UK: Comedy Central', 'Comedy Central HD')).toBe(true);
    expect(alike('UK: Sky Cinema Action', 'UK: Cinema Action')).toBe(true);
  });
  it('are not over a region, a number, an hour or a country', () => {
    expect(alike('UK: BBC One', 'UK: BBC One Scotland')).toBe(false);
    expect(alike('UK: BBC One London', 'UK: BBC One Wales')).toBe(false);
    expect(alike('UK: TNT Sports 1', 'UK: TNT Sports 2')).toBe(false);
    expect(alike('UK: Film4', 'UK: Film4 +1')).toBe(false);
    expect(alike('UK: Discovery', 'US: Discovery')).toBe(false);
  });
});
