import { describe, expect, it } from 'vitest';
import { qualityLabel, readChannelName as read } from './channel-names.js';

describe('channel names', () => {
  it('tells the copies of BBC One as one', () => {
    const names = [
      'UK: BBC One FHD 50FPS',
      'UK: BBC One FHD RAW',
      'UK: BBC One HD 50FPS',
      'UK: BBC One SD',
      'UK| BBC ONE [FHD]',
      'UK: BBC One ᶠᴴᴰ ⁵⁰ᶠᵖˢ',
      'UK: FHD BBC One',
      'UK - BBC One HEVC (Backup)',
      '|UK| BBC One 1080p50',
    ];
    expect(new Set(names.map((n) => read(n).station))).toEqual(
      new Set(['uk|bbcone'])
    );
    expect(names.slice(0, 4).map((n) => read(n).shown)).toEqual(
      Array(4).fill('UK: BBC One')
    );
    expect(names.map((n) => read(n).height)).toEqual([
      1080, 1080, 720, 576, 1080, 1080, 1080, 0, 1080,
    ]);
    expect(read(names[0]).fps).toBe(50);
    expect(read(names[8]).fps).toBe(50);
    expect(read(names[1]).raw).toBe(true);
    expect(read(names[7]).backup).toBe(true);
  });
  it('keeps different stations apart', () => {
    const names = [
      'UK: BBC One',
      'UK: BBC One +1',
      'UK: BBC One Scotland',
      'UK: BBC Two',
      'US: BBC One',
      'BBC One',
      'UK: Sky Sports UHD 1',
      'UK: Sky Sports 1 HD',
      'UK: 4K 1',
      'UK: 4K 2',
      'UK: Film4',
      'UK: Film4 +1',
      'UK: 5USA',
      'UK: 5Action',
    ];
    const stations = names.map((n) => read(`${n}`).station);
    expect(new Set(stations).size).toBe(names.length);
  });
  it('leaves names alone that only look like a quality', () => {
    for (const name of [
      'HD',
      'UK: 4K',
      'UK: Channel 4',
      'E4',
      '24',
      'UK: VIP',
      'Fox',
      'NBA TV',
    ])
      expect(read(name).shown).toBe(name);
  });
  it('names a size by its lines', () => {
    expect([2160, 1080, 1088, 720, 576, 0].map(qualityLabel)).toEqual([
      '4K',
      'FHD',
      'FHD',
      'HD',
      'SD',
      undefined,
    ]);
  });
});

describe('sound', () => {
  it('reads 5.1 beside a quality, in any order', () => {
    for (const name of [
      'UK: Sky Witness FHD 5.1',
      'UK: Sky Witness 5.1 FHD',
      'UK: Sky Witness FHD (5.1)',
      'UK: Sky Witness FHD DD5.1 50FPS',
      'UK: Sky Witness HD Dolby Atmos',
    ])
      expect(read(name)).toMatchObject({
        shown: 'UK: Sky Witness',
        station: 'uk|skywitness',
        surround: true,
      });
    expect(read('UK: Radio 5').shown).toBe('UK: Radio 5');
    expect(read('UK: Sky Witness FHD').surround).toBe(false);
  });
});

describe('a name that hints at another station', () => {
  const like = (name: string) => read(name).like;
  it('leaves out a numbered quality, a country and an Irish feed', () => {
    for (const name of [
      'UK: Sky Sports Main Event',
      'UK: Sky Sports Main Event FHD2',
      'UK: Sky Sports Main Event UHD 3',
      'Sky Sports Main Event UHD3',
      'UK: Sky Sports Main Event ROI FHD 50FPS',
      'UK: Sky Sports Main Event (ROI)',
    ])
      expect(like(name)).toBe('skysportsmainevent');
    expect(read('UK: Sky Sports Main Event ROI').irish).toBe(true);
    expect(read('UK: Sky Sports Darts UHD2').height).toBe(2160);
  });
  it('stays a channel of its own by name', () => {
    expect(read('UK: Sky Sports Main Event FHD2').station).not.toBe(
      read('UK: Sky Sports Main Event').station
    );
    expect(like('UK: 4K 1')).toBe('4k1');
    expect(like('UK: BBC Two')).toBe('bbctwo');
    expect(like('UK: BBC One +1')).toBe('bbconeplus1');
    expect(like('UK: BBC One Northern Ireland')).toBe('bbconenorthernireland');
  });
});
