import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { LiveLayout, LayoutEdit } from './live-layout.js';

// What reads the database and addons isn't what is tested here.
vi.mock('../db/repositories/jellyfin.js', () => ({ JellyfinRepository: {} }));
vi.mock('../utils/cache.js', () => ({ Cache: { getInstance: () => ({}) } }));
vi.mock('./livetv.js', () => ({}));
vi.mock('./library.js', () => ({}));

let m: typeof import('./live-layout.js');
beforeAll(async () => {
  m = await import('./live-layout.js');
});
const same = (s: string) => s;
const keys = ['a', 'b', 'c', 'd', 'e'];
const edit = (layout: LiveLayout, e: LayoutEdit, seen = {}) =>
  m.applyLayoutEdit(layout, e, seen);

describe('moving channels', () => {
  it('puts one where it was dropped, and keeps the rest in order', () => {
    const moved = m.movedPlaces(keys, undefined, 'd', 0);
    expect(m.arrange(keys, same, moved)).toEqual(['d', 'a', 'b', 'c', 'e']);
  });
  it('shows every order as it was left, move after move', () => {
    let moved: Record<string, number> | undefined;
    let shown = keys;
    for (const [key, to] of [
      ['d', 0],
      ['e', 0],
      ['a', 4],
      ['d', 3],
      ['b', 1],
    ] as const) {
      const want = shown.filter((k) => k !== key);
      want.splice(to, 0, key);
      moved = m.movedPlaces(shown, moved, key, to);
      shown = m.arrange(keys, same, moved);
      expect(shown).toEqual(want);
    }
  });
  it('takes new channels in without losing the order', () => {
    const moved = m.movedPlaces(keys, undefined, 'e', 0);
    expect(m.arrange([...keys, 'new'], same, moved)).toEqual([
      'e',
      'a',
      'b',
      'c',
      'd',
      'new',
    ]);
  });
  it('keeps the place of one that is gone for now', () => {
    const moved = m.movedPlaces(keys, undefined, 'c', 0);
    const later = m.movedPlaces(['a', 'b', 'd', 'e'], moved, 'e', 0);
    expect(later.c).toBe(0);
    expect(m.arrange(['a', 'b'], same, moved)).toEqual(['a', 'b']);
  });
});

describe('editing', () => {
  const meta = (id: string, genres?: string[]) =>
    ({ type: 'tv', id, genres }) as never;
  it('hides, renames and undoes both without a trace', () => {
    let l = edit(m.NO_LAYOUT, {
      op: 'hideChannels',
      channels: ['tv|1'],
      hidden: true,
    });
    l = edit(l, { op: 'renameChannel', channel: 'tv|1', name: 'One' });
    expect(m.channelShown(l, meta('1'))).toBe(false);
    expect(l.channels['tv|1'].name).toBe('One');
    l = edit(l, { op: 'hideChannels', channels: ['tv|1'], hidden: false });
    l = edit(l, { op: 'renameChannel', channel: 'tv|1', name: null });
    expect(l.channels).toEqual({});
  });
  it('hides a channel only once all its groups are', () => {
    const l = edit(m.NO_LAYOUT, {
      op: 'hideGroups',
      groups: ['g:News'],
      hidden: true,
    });
    expect(m.channelShown(l, meta('1', ['News']))).toBe(false);
    expect(m.channelShown(l, meta('1', ['News', 'UK']))).toBe(true);
    expect(m.channelShown(l, meta('1'))).toBe(true);
  });
  it("fills, orders and deletes a group of the user's", () => {
    let l = edit(m.NO_LAYOUT, {
      op: 'addGroup',
      name: 'Mine',
      channel: 'tv|1',
    });
    const group = `own:${l.own[0].id}`;
    l = edit(l, { op: 'groupChannel', group, channel: 'tv|2', member: true });
    l = edit(l, { op: 'groupChannel', group, channel: 'tv|2', member: true });
    expect(l.own[0].channels).toEqual(['tv|1', 'tv|2']);
    l = edit(
      l,
      { op: 'moveChannel', group, channel: 'tv|2', to: 0 },
      { channels: ['tv|1', 'tv|2'] }
    );
    expect(l.own[0].channels).toEqual(['tv|2', 'tv|1']);
    expect(edit(l, { op: 'deleteGroup', group }).own).toEqual([]);
  });
  it('refuses what it does not know', () => {
    expect(m.LayoutEditSchema.safeParse({ op: 'x' }).success).toBe(false);
    expect(
      m.LayoutEditSchema.safeParse({
        op: 'renameChannel',
        channel: 'a',
        name: ' ',
      }).success
    ).toBe(false);
  });
});
