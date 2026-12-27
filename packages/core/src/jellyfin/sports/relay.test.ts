import { beforeEach, describe, expect, it, vi } from 'vitest';

let status = 403;
const asked = vi.fn();
vi.mock('../../utils/http/index.js', () => ({
  makeRequest: async (url: string) => {
    asked(url);
    return {
      ok: status === 200,
      status,
      json: async () => ({ events: [] }),
      text: async () => '',
    };
  },
}));

vi.mock('../../config/index.js', () => ({
  config: {
    http: { defaultUserAgent: 'test' },
    jellyfin: { sportsFeedUrl: 'https://feed.test/apis/site/v2/sports' },
  },
}));
vi.mock('../../logging/logger.js', () => ({
  createLogger: () => ({ warn: () => {} }),
}));
vi.mock('../../utils/cache.js', () => ({
  Cache: {
    getInstance: () => {
      const held = new Map<string, unknown>();
      return {
        get: async (key: string) => held.get(key),
        set: async (key: string, value: unknown) => void held.set(key, value),
      };
    },
  },
}));

const FROM = Date.UTC(2026, 11, 26, 18);
const TO = FROM + 3_600_000;
const board = (id: string) => ({
  events: [
    {
      id,
      date: '2026-12-26T18:30Z',
      competitions: [
        {
          status: { type: { state: 'pre' } },
          competitors: ['home', 'away'].map((homeAway, i) => ({
            homeAway,
            team: { id: `${i}`, displayName: `Team ${i}` },
          })),
        },
      ],
    },
  ],
});

describe('a feed that refuses the server', () => {
  let relay: typeof import('./relay.js');
  let feed: typeof import('./feed.js');
  beforeEach(async () => {
    vi.resetModules();
    asked.mockClear();
    status = 403;
    relay = await import('./relay.js');
    feed = await import('./feed.js');
  });
  const league = 'soccer/eng.1';
  const games = (user: string) =>
    relay.withDevice(user, () => feed.sportsGames([league], FROM, TO));

  it("is asked by the viewer's device, whose answers are its user's alone", async () => {
    const first = await games('a');
    expect(first.needs).toHaveLength(1);
    expect(first.needs[0]).toContain(`${league}/scoreboard?dates=20261226`);
    relay.takeRelayed('a', [{ url: first.needs[0], body: board('7') }]);
    const second = await games('a');
    expect(second.needs).toEqual([]);
    expect(second.value.games.map((g) => g.id)).toEqual([`${league}:7`]);
    expect((await games('b')).needs).toEqual(first.needs);
    // Refused once, it isn't asked again for a while.
    expect(asked).toHaveBeenCalledTimes(1);
  });
  it('tells each of two who asked at once what is needed', async () => {
    await games('a');
    const both = await Promise.all([games('a'), games('a')]);
    expect(both.map((r) => r.needs.length)).toEqual([1, 1]);
  });
  it('gives up on what the device was refused too', async () => {
    const { needs } = await games('a');
    relay.takeRelayed('a', [{ url: needs[0], error: '403' }]);
    const { needs: more, value } = await games('a');
    expect(more).toEqual([]);
    expect(value.failed).toEqual([league]);
  });
  it('needs no device where the feed answers', async () => {
    status = 200;
    const { needs, value } = await games('a');
    expect(needs).toEqual([]);
    expect(value.failed).toEqual([]);
  });
});
