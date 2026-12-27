/* eslint-disable lingui/no-unlocalized-strings -- made-up things */
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A device's page: its own storage and module, over one server. */
async function device(
  server: { prefs: Record<string, string>; down?: boolean },
  store: Map<string, string>
) {
  vi.resetModules();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
  const { kept, syncKept, union } = await import('./kept');
  const teams = kept<string[]>('teams', 'teams', (here, there) =>
    union(there, here)
  );
  const client = {
    get: async () => {
      if (server.down) throw new Error('down');
      return { CustomPrefs: { ...server.prefs } };
    },
    post: async (_: string, body: { CustomPrefs: Record<string, string> }) => {
      server.prefs = body.CustomPrefs;
    },
  } as never;
  const wait = () => new Promise((done) => setTimeout(done, 5));
  return {
    open: async () => {
      const close = syncKept(client, 'dad');
      await wait();
      return close;
    },
    add: async (team: string) => {
      teams.change('dad', (now) => union(now, [team]));
      await wait();
    },
    drop: async (team: string) => {
      teams.change('dad', (now) => now?.filter((t) => t !== team));
      await wait();
    },
    teams: () => teams.get('dad'),
    use: () =>
      vi.stubGlobal('localStorage', {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      }),
  };
}

const had = (list: string[]) =>
  new Map([['teams', JSON.stringify({ dad: list })]]);

describe('what a profile keeps', () => {
  beforeEach(() => {
    vi.stubGlobal('document', {
      hidden: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
  });

  it('puts together what each device had, once', async () => {
    const server = { prefs: {} as Record<string, string> };
    const [a, b] = [had(['Leeds']), had(['Wales'])];
    (await (await device(server, a)).open())();
    const tv = await device(server, b);
    (await tv.open())();
    expect(tv.teams()).toEqual(['Leeds', 'Wales']);
    // One dropped on a device doesn't come back from another's copy.
    const first = await device(server, a);
    const close = await first.open();
    await first.drop('Wales');
    close();
    const again = await device(server, b);
    (await again.open())();
    expect(again.teams()).toEqual(['Leeds']);
  });

  it('makes a change to what the server has by then', async () => {
    const server = { prefs: {} as Record<string, string> };
    const [a, b] = [had(['Leeds']), new Map<string, string>()];
    const one = await device(server, a);
    await one.open();
    const two = await device(server, b);
    await two.open();
    await two.add('Wales');
    one.use();
    await one.add('Hull');
    expect(JSON.parse(server.prefs.teams)).toEqual(['Leeds', 'Wales', 'Hull']);
  });

  it('keeps a change made while the server is away', async () => {
    const server = { prefs: {} as Record<string, string>, down: false };
    const a = had(['Leeds']);
    const one = await device(server, a);
    const close = await one.open();
    server.down = true;
    await one.add('Hull');
    expect(one.teams()).toEqual(['Leeds', 'Hull']);
    close();
    server.down = false;
    (await (await device(server, a)).open())();
    expect(JSON.parse(server.prefs.teams)).toEqual(['Leeds', 'Hull']);
  });
});
