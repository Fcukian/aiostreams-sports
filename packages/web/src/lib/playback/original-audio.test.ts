/* eslint-disable lingui/no-unlocalized-strings -- the names of tests */
import { expect, it } from 'vitest';
import { asMade } from './original-audio';

const NONE = { PlayDefaultAudioTrack: true };

it('plays a video in the language it was made in, over a default dub', () => {
  expect(asMade(NONE, 'en-US', 'en-GB')).toEqual({
    AudioLanguages: ['en-US', 'en-GB'],
    PlayDefaultAudioTrack: false,
  });
  // Not the dub in the viewer's own language either.
  expect(
    asMade({ AudioLanguages: ['eng'] }, 'es', 'en-GB').AudioLanguages?.[0]
  ).toBe('es');
});

it("goes by the viewer's languages where the original isn't told", () => {
  const { AudioLanguages: listed } = asMade(
    { AudioLanguages: ['fre', 'eng'] },
    undefined,
    'en-GB'
  );
  expect(listed).toEqual(['fre', 'eng', 'en-GB']);
  expect(asMade(NONE, undefined, 'en-GB').AudioLanguages).toEqual(['en-GB']);
});
