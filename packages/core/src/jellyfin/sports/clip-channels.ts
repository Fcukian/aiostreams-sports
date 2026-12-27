import { NUVIO_SPORTS } from './nuvio-data.js';

/** Broadcasters' and leagues' official YouTube channels besides Nuvio's, `[id, name]`. */
const OWN: Record<string, [string, string][]> = {
  'soccer/eng.1': [['UCNAf1k0yIjyGu3k9BwAg3lg', 'Sky Sports']],
};

export const clipChannels = (league: string): string[][] => [
  ...(OWN[league] ?? []),
  ...(NUVIO_SPORTS.clips[league] ?? []),
];
