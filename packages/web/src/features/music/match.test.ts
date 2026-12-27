/* eslint-disable lingui/no-unlocalized-strings -- made-up songs */
import { describe, expect, it, vi } from 'vitest';
import { matchOf, mixed, seedsOf } from './match';
import type { MusicItem } from './parse';
import { released } from './songs';

const { asked } = vi.hoisted(() => ({ asked: vi.fn() }));
vi.mock('../youtube/account', () => ({ askMusic: asked }));

const song = (
  title: string,
  artist: string,
  id = title,
  extra: Partial<MusicItem> = {}
): MusicItem => ({ kind: 'song', id, title, lines: [artist], ...extra });

describe('a song among what a search finds', () => {
  const found = [
    song('Hypnotize (Karaoke Version)', 'Sing Along', 'karaoke'),
    song('Hypnotize (Live)', 'The Notorious B.I.G.', 'live'),
    song('Hypnotize (2014 Remaster)', 'The Notorious B.I.G.', 'right'),
    song('Hypnotize', 'System Of A Down', 'other'),
  ];
  it('is the released one by the same artist', () => {
    const match = (title: string, artist: string) =>
      matchOf(song(title, artist), found)?.id;
    expect(match('Hypnotize (2005 Remaster)', 'The Notorious B.I.G.')).toBe(
      'right'
    );
    expect(match('Hypnotize (Official Music Video)', 'Notorious')).toBe(
      undefined
    );
    expect(match('Hypnotize (Live)', 'The Notorious B.I.G.')).toBe('live');
    expect(match('Something else', 'The Notorious B.I.G.')).toBeUndefined();
  });
  it('is known by one of several artists, however they are written', () => {
    const duet = [
      song('Merry Christmas', 'Ed Sheeran, Elton John', 'duet'),
      song("Do They Know It's Christmas? (1984 Version)", 'Band Aid', 'aid'),
    ];
    expect(
      matchOf(song('Merry Christmas', 'Ed Sheeran & Elton John'), duet)?.id
    ).toBe('duet');
    expect(
      matchOf(song('Do They Know It’s Christmas?', 'Band Aid'), duet)?.id
    ).toBe('aid');
  });
});

it('puts the song in the place of a clip, and leaves one it cannot find', async () => {
  asked.mockResolvedValue({});
  const upload = song('Our gig', 'Somebody', 'up', { video: true });
  expect(await released(upload)).toMatchObject({
    id: 'up',
    clip: 'up',
    released: true,
  });
  expect(await released(song('No such song', 'Nobody', 'find:1'))).toBeNull();
});

it('mixes what several radios have, each song once', () => {
  const a = song('A', 'One');
  const b = song('B', 'Two');
  const again = song('A (Official Video)', 'One', 'clip');
  expect(
    mixed(
      [
        [a, b],
        [again, song('C', 'Three')],
      ],
      []
    ).map((s) => s.id)
  )
    // The clip of a song is the song.
    .toEqual(['A', 'B', 'C']);
  expect(mixed([[a, b]], [again]).map((s) => s.id)).toEqual(['B']);
  expect(seedsOf([a, song('D', 'One'), b]).map((s) => s.id)).toEqual([
    'A',
    'B',
  ]);
});
