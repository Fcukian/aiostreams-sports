import type { PlaybackPrefs } from '../jellyfin/user-config';

/**
 * Preferences that play a video as it was made: YouTube dubs some by machine,
 * and marks one of those as the default. Without knowing which is the original,
 * the viewer's own languages are the likeliest.
 */
export function asMade(
  prefs: PlaybackPrefs,
  original: string | undefined,
  viewer: string
): PlaybackPrefs {
  const own = prefs.AudioLanguages?.length
    ? prefs.AudioLanguages
    : prefs.AudioLanguagePreference
      ? [prefs.AudioLanguagePreference]
      : [];
  return {
    ...prefs,
    AudioLanguages: [...new Set([...(original ? [original] : own), viewer])],
    PlayDefaultAudioTrack: false,
  };
}
