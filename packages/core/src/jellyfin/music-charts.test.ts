import { expect, it, vi } from 'vitest';
import { parseChart } from './music-charts.js';

// Only what reads the answer is tried here.
vi.mock('../config/index.js', () => ({ config: {} }));
vi.mock('../utils/cache.js', () => ({ Cache: { getInstance: () => ({}) } }));
vi.mock('../utils/http/index.js', () => ({ makeRequest: vi.fn() }));

it('reads a chart, with covers of a size to show', () => {
  const art = 'https://is1-ssl.mzstatic.com/image/thumb/Music/a.jpg';
  expect(
    parseChart({
      feed: {
        results: [
          {
            id: '1',
            name: 'Last Christmas (Single Version)',
            artistName: 'Wham!',
            releaseDate: '1984-12-01',
            artworkUrl100: `${art}/100x100bb.jpg`,
          },
          { id: '2', name: 'Nobody sings it' },
          null,
        ],
      },
    })
  ).toEqual([
    {
      id: '1',
      title: 'Last Christmas (Single Version)',
      artist: 'Wham!',
      released: '1984-12-01',
      picture: `${art}/400x400bb.jpg`,
    },
  ]);
  expect(parseChart({})).toEqual([]);
});
