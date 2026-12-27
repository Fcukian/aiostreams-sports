/* eslint-disable lingui/no-unlocalized-strings -- colours to read */
import { describe, expect, it } from 'vitest';
import { paintsOf } from './colours';

const side = (color?: string, altColor?: string) =>
  ({ id: 'a', name: 'A', shortName: 'A', color, altColor }) as never;
const backs = (home: never, away: never) =>
  paintsOf({ home, away }).map((p) => p.back);

describe('the colours of a game', () => {
  it('keeps both where they are told apart', () => {
    expect(backs(side('#e20520'), side('#144992', '#ffffff'))).toEqual([
      '#e20520',
      '#144992',
    ]);
  });
  it('puts the away side in its other one where they clash', () => {
    expect(backs(side('#d11317'), side('#da020e', '#ffffff'))[1]).toBe(
      '#ffffff'
    );
    expect(backs(side('#d11317'), side('#da020e', '#c8102e'))[1]).toBe(
      '#64748b'
    );
  });
  it('writes in what reads on each', () => {
    const texts = (a: string, b: string) =>
      paintsOf({ home: side(a), away: side(b) }).map((p) => p.text);
    expect(texts('#f5ae14', '#0a2343')).toEqual(['#0b0c0e', '#ffffff']);
  });
  it('has two for sides without any', () => {
    const [a, b] = backs(side(), side());
    expect(a).not.toBe(b);
  });
});
