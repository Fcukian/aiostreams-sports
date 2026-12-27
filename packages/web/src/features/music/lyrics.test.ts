/* eslint-disable lingui/no-unlocalized-strings -- made-up songs */
import { describe, expect, it, vi } from 'vitest';
import { bestOf, fitsTimes, lineAt, parseLrc, secondsOf } from './lyrics';
import { songName } from './match';

vi.mock('../youtube/account', () => ({ askMusic: async () => ({}) }));

describe('timed words', () => {
  const lines = parseLrc(
    '[ar:Band]\n[00:05.50]One\n[00:01.2] Two \n[00:09.00][01:00.00]Again\n[00:12.00]'
  );
  it('come in the order they are sung', () => {
    expect(lines).toEqual([
      { ms: 1200, text: 'Two' },
      { ms: 5500, text: 'One' },
      { ms: 9000, text: 'Again' },
      { ms: 12000, text: '' },
      { ms: 60000, text: 'Again' },
    ]);
  });
  it('are found by the time', () => {
    expect(lineAt(lines, 0)).toBe(-1);
    expect(lineAt(lines, 5500)).toBe(1);
    expect(lineAt(lines, 1e9)).toBe(4);
  });
});

describe('what a song is looked up by', () => {
  const named = (title: string, line: string, by?: string) =>
    songName({
      title,
      lines: [line],
      ...(by && { by: { id: 'UC', name: by } }),
    });
  it('leaves out what uploads add', () => {
    expect(named('Song (Official Video)', 'Band - Topic')).toEqual({
      name: 'Song',
      artist: 'Band',
    });
    expect(
      named('Band - Song (feat. Other) [Official Audio]', 'BandVEVO')
    ).toEqual({ name: 'Song', artist: 'Band' });
    expect(named('Part One - Two', 'Band', 'Band').name).toBe('Part One - Two');
    expect(named('Song (Reprise)', 'Band').name).toBe('Song (Reprise)');
  });
  it('reads lengths', () => {
    expect(secondsOf('3:05')).toBe(185);
    expect(secondsOf('1:00:01')).toBe(3601);
  });
});

it('takes times only from the same recording', () => {
  const live = { duration: 300, syncedLyrics: 'l', plainLyrics: 'words' };
  const album = { duration: 201, syncedLyrics: 's', plainLyrics: 'words' };
  expect(bestOf([live, album], 200)).toBe(album);
  expect(bestOf([live], 200)).toEqual({ plainLyrics: 'words' });
  expect(bestOf([], 200)).toBeUndefined();
});

it("times that aren't of what plays are left out", () => {
  const words = { lines: [], timed: true, seconds: 230 };
  expect(fitsTimes(words, 231)).toBe(true);
  // Its music video, with a minute before the song.
  expect(fitsTimes(words, 339)).toBe(false);
  expect(fitsTimes({ ...words, timed: false }, 230)).toBe(false);
});
