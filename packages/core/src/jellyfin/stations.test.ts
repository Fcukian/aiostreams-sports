import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { LayoutEdit, LiveLayout } from './live-layout.js';
import type { LiveQuality } from './stations.js';

const saved = new Map<string, unknown>();
type Whose = { uuid: string; profile: string };
vi.mock('../db/repositories/jellyfin.js', () => ({
  JellyfinRepository: {
    getDisplayPrefs: async (s: Whose) =>
      saved.get(`${s.uuid}|${s.profile}`) ?? null,
    setDisplayPrefs: async (s: Whose, _id: string, _app: string, doc: object) =>
      void saved.set(`${s.uuid}|${s.profile}`, doc),
  },
}));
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
vi.mock('./livetv.js', () => ({
  catchupDaysOf: (m: { days?: number }) => m.days ?? 0,
}));

let m: typeof import('./stations.js');
let l: typeof import('./live-layout.js');
beforeAll(async () => {
  m = await import('./stations.js');
  l = await import('./live-layout.js');
});

const NOW = 1_800_000_000_000;
const NAMES = [
  'UK: BBC One SD',
  'UK: BBC One FHD RAW',
  'UK: BBC One HD 50FPS',
  'UK: BBC One FHD 50FPS',
  'UK: BBC Two HD',
];
const channels = NAMES.map((name, i) => ({
  meta: { type: 'tv', id: `${i}`, name },
  number: `${i}`,
})) as never;
const quality = (channels: LiveQuality['channels']): LiveQuality => ({
  rev: 'q',
  at: 0,
  channels,
});
const order = (
  layout: LiveLayout = l.NO_LAYOUT,
  q = quality({}),
  key = 'tv|0'
) =>
  m
    .buildStations(channels, layout, q, NOW)
    .get(key)!
    .copies.map(
      (c) => c.read.shown && c.listed.meta.name!.replace('UK: BBC One ', '')
    );
const edit = (e: LayoutEdit) => l.applyLayoutEdit(l.NO_LAYOUT, e);

describe('stations', () => {
  it('lists one BBC One, best copy first', () => {
    const stations = m.buildStations(channels, l.NO_LAYOUT, quality({}), NOW);
    expect(m.asStations(channels, stations).map((s) => s.name)).toEqual([
      'UK: BBC One',
      'UK: BBC Two',
    ]);
    expect(order()).toEqual(['FHD 50FPS', 'FHD RAW', 'HD 50FPS', 'SD']);
    expect(m.marksOf(stations.get('tv|0')!)).toEqual({
      quality: 'FHD',
      fps: 50,
      copies: 4,
    });
  });
  it('believes the picture over the name', () => {
    // The "FHD 50FPS" is really a 576-line one, and the "HD" really 1080.
    const seen = quality({
      'tv|3': { height: 576, fps: 25 },
      'tv|2': { height: 1080, fps: 50 },
    });
    expect(order(l.NO_LAYOUT, seen)[0]).toBe('HD 50FPS');
    const stations = m.buildStations(channels, l.NO_LAYOUT, seen, NOW);
    expect(m.marksOf(stations.get('tv|0')!)).toMatchObject({
      quality: 'FHD',
      measured: true,
    });
  });
  it('tries one that was down last, for a while', () => {
    expect(
      order(l.NO_LAYOUT, quality({ 'tv|3': { down: NOW - 60_000 } }))
    ).toEqual(['FHD RAW', 'HD 50FPS', 'SD', 'FHD 50FPS']);
    expect(
      order(l.NO_LAYOUT, quality({ 'tv|3': { down: NOW - 3_600_000 } }))[0]
    ).toBe('FHD 50FPS');
  });
  it('plays the one the user chose first, unless it is down', () => {
    const layout = edit({
      op: 'playFirst',
      copies: ['tv|0', 'tv|1', 'tv|2', 'tv|3'],
      channel: 'tv|1',
    });
    expect(order(layout)[0]).toBe('FHD RAW');
    expect(order(layout, quality({ 'tv|1': { down: NOW } }))[0]).toBe(
      'FHD 50FPS'
    );
  });
  it('keeps one apart, or all of them', () => {
    const one = m.buildStations(
      channels,
      edit({ op: 'separate', channel: 'tv|1', apart: true }),
      quality({}),
      NOW
    );
    expect(m.asStations(channels, one)).toHaveLength(3);
    const all = m.buildStations(
      channels,
      edit({ op: 'mergeCopies', merge: false }),
      quality({}),
      NOW
    );
    expect(m.asStations(channels, all)).toHaveLength(5);
  });
  it('merges across groups, and never regions', () => {
    const of = (names: [string, string][]) => {
      const listed = names.map(([name, group], i) => ({
        meta: { type: 'tv', id: `${i}`, name, genres: [group] },
        number: `${i}`,
      })) as never;
      return m
        .asStations(
          listed,
          m.buildStations(listed, l.NO_LAYOUT, quality({}), NOW)
        )
        .map((s) => [s.name, s.copies.length]);
    };
    expect(
      of([
        ['UK: BBC One FHD', 'UK: ENTERTAINMENT'],
        ['UK: BBC One HD', 'UK: FREEVIEW'],
        ['UK: BBC One London HD', 'UK: REGIONAL'],
        ['UK: BBC One Scotland HD', 'UK: REGIONAL'],
        ['UK: BBC One (Wales) FHD', 'UK: REGIONAL'],
        ['UK: BBC One N West', 'UK: REGIONAL'],
        ['UK: BBC One N East', 'UK: REGIONAL'],
        ['BBC One HD', 'OTHER'],
        ['IE: BBC One HD', 'IRELAND'],
        ['UK: ITV1 +1 HD', 'UK: ENTERTAINMENT'],
        ['UK: ITV1 HD', 'UK: ENTERTAINMENT'],
      ])
    ).toEqual([
      ['UK: BBC One', 2],
      ['UK: BBC One London', 1],
      ['UK: BBC One Scotland', 1],
      ['UK: BBC One (Wales)', 1],
      ['UK: BBC One N West', 1],
      ['UK: BBC One N East', 1],
      ['BBC One', 1],
      ['IE: BBC One', 1],
      ['UK: ITV1 +1', 1],
      ['UK: ITV1', 1],
    ]);
  });
  it('puts 5.1 sound first of one resolution, unless that copy is down or its sound proves otherwise', () => {
    const listed = ['UK: Sky Witness FHD 50FPS', 'UK: Sky Witness FHD 5.1'].map(
      (name, i) => ({ meta: { type: 'tv', id: `${i}`, name }, number: `${i}` })
    ) as never;
    const first = (q = quality({})) =>
      m.buildStations(listed, l.NO_LAYOUT, q, NOW).get('tv|0')!;
    expect(first().copies[0].key).toBe('tv|1');
    expect(m.marksOf(first())).toMatchObject({
      quality: 'FHD',
      surround: true,
    });
    expect(first(quality({ 'tv|1': { down: NOW } })).copies[0].key).toBe(
      'tv|0'
    );
    expect(
      first(quality({ 'tv|1': { height: 1080, surround: false } })).copies[0]
        .key
    ).toBe('tv|0');
  });
  it('lets a larger picture come before 5.1 sound', () => {
    const listed = [
      'UK: Sky Witness HD 5.1',
      'UK: Sky Witness FHD',
      'UK: Sky Witness 4K',
      'UK: Sky Witness FHD 5.1',
      'UK: Sky Witness 4K 5.1',
    ].map((name, i) => ({
      meta: { type: 'tv', id: `${i}`, name },
      number: `${i}`,
    })) as never;
    const station = m
      .buildStations(listed, l.NO_LAYOUT, quality({}), NOW)
      .get('tv|0')!;
    expect(station.copies.map((c) => c.key)).toEqual(
      [4, 2, 3, 1, 0].map((i) => `tv|${i}`)
    );
  });
  it("puts the viewer's country first only among stations of one quality", () => {
    const names = [
      'NZ: Sky Sport 1 FHD 5.1',
      'US: Fox 4K',
      'UK: TNT Sports 1 HD',
      'UK: Sky Sports Football FHD',
      'PT: Sport TV1 FHD 50FPS',
    ];
    const listed = names.map((name, i) => ({
      meta: { type: 'tv', id: `${i}`, name },
      number: `${i}`,
    })) as never;
    const best = [
      ...m.buildStations(listed, l.NO_LAYOUT, quality({}), NOW).values(),
    ].map((s) => s.copies[0]);
    const order = (region?: string) =>
      [...new Set(best)]
        .sort(m.betterCopy(region))
        .map((c) => c.key.slice(3))
        .join('');
    expect(order('UK')).toBe('13042');
    expect(order()).toBe('10432');
  });
  it('leaves out copies hidden by themselves', () => {
    expect(
      order(edit({ op: 'hideChannels', channels: ['tv|3'], hidden: true }))
    ).toEqual(['FHD RAW', 'HD 50FPS', 'SD']);
  });
});

it('checks what playing a copy left unknown, and nothing it has all of', () => {
  const all = { height: 1080, fps: 50, surround: false };
  const known = quality({
    checked: { ...all, seen: 1, of: 'a' },
    unnoted: { ...all, seen: 1 },
    swapped: { ...all, seen: 1, of: 'b' },
    played: { height: 1080, seen: 1 },
    silent: { height: 1080, fps: 50, seen: 1 },
    gone: { down: 1, of: 'a' },
    back: { down: 1, of: 'b' },
  });
  const keys = [...Object.keys(known.channels), 'new'];
  const copy = (key: string) =>
    ({
      key,
      listed: { meta: { id: key, behaviorHints: { stream: 'a' } } },
    }) as never;
  expect(keys.filter((key) => m.toCheck(known)(copy(key)))).toEqual([
    'swapped',
    'played',
    'silent',
    'gone',
    'back',
    'new',
  ]);
  // By itself it leaves alone what was looked at once.
  expect(keys.filter((key) => m.isNew(known)(copy(key)))).toEqual([
    'swapped',
    'back',
    'new',
  ]);
});

it('knows whether anyone watches a channel, device by device', () => {
  m.noteWatching('w', 'tv');
  m.noteWatching('w', 'phone');
  m.noteWatching('w', 'phone', false);
  expect(m.someoneWatches('w')).toBe(true);
  expect(m.someoneWatches('other')).toBe(false);
  expect(m.someoneWatches('w', Date.now() + 60_000)).toBe(false);
  // The TV went on to a film.
  m.noteWatching('w', 'tv', false);
  expect(m.someoneWatches('w')).toBe(false);
});

it('shares what is known of a channel among profiles, and keeps what each had', async () => {
  const all = { height: 1080, fps: 50, surround: true };
  saved.set(
    'u|kid',
    quality({
      a: { ...all, seen: 20 },
      b: { height: 720, fps: 25, surround: false, seen: 5 },
    })
  );
  await m.noteQuality({ uuid: 'u', profile: '' }, 'a', { height: 720 });
  await m.noteQuality({ uuid: 'u', profile: 'other' }, 'c', all);
  const seen = async (profile: string) =>
    (await m.liveQuality({ uuid: 'u', profile })).channels;
  const kid = await seen('kid');
  expect(kid.a).toMatchObject({ height: 720, fps: 50, surround: true });
  expect(kid.b).toMatchObject({ height: 720, fps: 25 });
  expect(kid.c).toMatchObject(all);
  expect(await seen('')).toEqual(kid);
  expect(await seen('other')).toEqual(kid);
  // A second look folds nothing in again.
  expect(saved.get('u|kid')).toMatchObject({ channels: {} });
  expect(await m.liveQuality({ uuid: 'v', profile: '' })).toMatchObject({
    channels: {},
  });
});
