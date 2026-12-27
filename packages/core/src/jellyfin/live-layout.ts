import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { MetaPreview } from '../db/schemas.js';
import type { AIOStreams } from '../main/index.js';
import type { WatchScope } from '../watch-state/types.js';
import { genreOptions } from './library.js';
import { listChannels, liveCatalogs, type ListedChannel } from './livetv.js';
import { userDoc } from './user-doc.js';

/*
 * How a user arranges Live TV: channels and groups hidden, renamed and moved,
 * and groups of their own. Kept on the server, so every device lists the same.
 */

const Text = z.string().trim().min(1).max(80);
const Key = z.string().max(600);

const LayoutSchema = z.object({
  /** Changes with every edit, so lists made from an older one aren't reused. */
  rev: z.string(),
  channels: z.record(
    Key,
    z.object({
      hidden: z.literal(true).optional(),
      name: Text.optional(),
      /** Kept out of its station, as a channel of its own. */
      apart: z.literal(true).optional(),
      /** Joined by hand to the station of this channel. */
      with: Key.optional(),
      /** Played before the station's other copies. */
      first: z.literal(true).optional(),
    })
  ),
  /** Lists every copy of a station by itself. */
  apart: z.boolean().optional(),
  /** Pairs that look alike and were said not to be, as `pairOf` names them. */
  distinct: z.array(z.string().max(1300)).optional(),
  groups: z.record(
    z.string(),
    z.object({ hidden: z.literal(true).optional(), name: Text.optional() })
  ),
  groupOrder: z.array(z.string()),
  own: z.array(
    z.object({ id: z.string(), name: Text, channels: z.array(Key) })
  ),
  /** Places of the channels moved in each group; the rest keep their order around them. */
  moved: z.record(z.string(), z.record(Key, z.number().int().min(0))),
});
export type LiveLayout = z.infer<typeof LayoutSchema>;

export const NO_LAYOUT: LiveLayout = {
  rev: '',
  channels: {},
  groups: {},
  groupOrder: [],
  own: [],
  moved: {},
};

/** Every channel; an addon's group is `g:<name>`, and one of the user's `own:<id>`. */
export const ALL_CHANNELS = 'all';
const ADDON = 'g:';
const OWN = 'own:';
export const addonGroup = (genre: string) => ADDON + genre;
const genreOf = (group: string) =>
  group.startsWith(ADDON) ? group.slice(ADDON.length) : undefined;

export const liveChannelKey = (c: { type: string; id: string }) =>
  `${c.type}|${c.id}`;

/** Two channels, whichever comes first. */
export const pairOf = (a: string, b: string) => [a, b].sort().join('\n');
const MOST_DISTINCT = 2_000;

const Group = z.string().min(1).max(300);
/** Changes to a layout. Channels are named by `<type>|<id>`. */
export const LayoutEditSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('hideChannels'),
    channels: z.array(Key).min(1).max(500),
    hidden: z.boolean(),
  }),
  z.object({
    op: z.literal('renameChannel'),
    channel: Key,
    name: Text.nullable(),
  }),
  z.object({
    op: z.literal('moveChannel'),
    group: Group,
    channel: Key,
    to: z.number().int().min(0),
  }),
  z.object({
    op: z.literal('hideGroups'),
    /** Every group where it names none. */
    groups: z.array(Group).max(2000).nullable(),
    hidden: z.boolean(),
  }),
  z.object({
    op: z.literal('renameGroup'),
    group: Group,
    name: Text.nullable(),
  }),
  z.object({
    op: z.literal('moveGroup'),
    group: Group,
    to: z.number().int().min(0),
  }),
  z.object({
    op: z.literal('addGroup'),
    name: Text,
    channel: Key.optional(),
  }),
  z.object({ op: z.literal('deleteGroup'), group: Group }),
  z.object({
    op: z.literal('groupChannel'),
    group: Group,
    channel: Key,
    member: z.boolean(),
  }),
  z.object({ op: z.literal('separate'), channel: Key, apart: z.boolean() }),
  /** Whether two are one station; `channel` joins that of `to`. */
  z.object({
    op: z.literal('alike'),
    channel: Key,
    to: Key,
    alike: z.boolean(),
  }),
  z.object({
    op: z.literal('playFirst'),
    /** The station's copies, of which `channel` alone is to go first; none where null. */
    copies: z.array(Key).min(1).max(100),
    channel: Key.nullable(),
  }),
  z.object({ op: z.literal('mergeCopies'), merge: z.boolean() }),
  z.object({ op: z.literal('reset') }),
]);
export type LayoutEdit = z.infer<typeof LayoutEditSchema>;

export interface LiveGroup {
  id: string;
  name: string;
  own: boolean;
  hidden: boolean;
}

const layouts = userDoc<LiveLayout>(
  'aiostreams:live-layout',
  (stored) => LayoutSchema.safeParse(stored).data ?? NO_LAYOUT
);
export const liveLayout = layouts.get;

const moveTo = <T>(list: T[], from: number, to: number): T[] => {
  const out = [...list];
  const [taken] = out.splice(from, 1);
  out.splice(Math.min(to, out.length), 0, taken);
  return out;
};

/** Puts the moved ones at their places, among the rest in the order they came. */
export function arrange<T>(
  list: T[],
  keyOf: (item: T) => string,
  moved: Record<string, number> | undefined
): T[] {
  if (!moved || !Object.keys(moved).length) return list;
  const placed = list
    .filter((item) => moved[keyOf(item)] !== undefined)
    .sort((a, b) => moved[keyOf(a)] - moved[keyOf(b)]);
  const out = list.filter((item) => moved[keyOf(item)] === undefined);
  for (const item of placed)
    out.splice(Math.min(moved[keyOf(item)], out.length), 0, item);
  return out;
}

/** A move's new places: the others moved before shift with it, as the user saw. */
export function movedPlaces(
  keys: string[],
  moved: Record<string, number> | undefined,
  key: string,
  to: number
): Record<string, number> {
  const from = keys.indexOf(key);
  if (from < 0) return moved ?? {};
  const order = moveTo(keys, from, to);
  const at = new Map(order.map((k, i) => [k, i]));
  const next: Record<string, number> = {};
  // One the addon dropped for now keeps its place for its return.
  for (const k of new Set([...Object.keys(moved ?? {}), key]))
    next[k] = at.get(k) ?? moved![k];
  return next;
}

const MOST_CHANNELS = 20_000;

/** The whole list; one call reads only so many pages of each catalog. */
export async function everyChannel(
  engine: AIOStreams,
  scope: string,
  genre?: string
): Promise<ListedChannel[]> {
  let last: ListedChannel[] = [];
  for (;;) {
    const { channels, total } = await listChannels(engine, scope, {
      startIndex: 0,
      limit: MOST_CHANNELS,
      genre,
    });
    if (channels.length >= total || channels.length <= last.length)
      return channels;
    last = channels;
  }
}

/** A group's channels as its addon lists them, or as the user put them in one of theirs. */
export async function groupChannels(
  engine: AIOStreams,
  scope: string,
  layout: LiveLayout,
  group: string
): Promise<ListedChannel[]> {
  const channels = await everyChannel(engine, scope, genreOf(group));
  if (!group.startsWith(OWN)) return channels;
  const members = layout.own.find((g) => OWN + g.id === group)?.channels;
  const byKey = new Map(channels.map((c) => [liveChannelKey(c.meta), c]));
  return (members ?? [])
    .map((k) => byKey.get(k))
    .filter((c): c is ListedChannel => !!c);
}

const genresOf = (meta: MetaPreview): string[] =>
  Array.isArray(meta.genres)
    ? meta.genres.filter((g): g is string => typeof g === 'string')
    : [];

export const channelHidden = (layout: LiveLayout, meta: MetaPreview) =>
  !!layout.channels[liveChannelKey(meta)]?.hidden;

/** Shown among all channels: not hidden, nor only in groups that are. */
export function channelShown(layout: LiveLayout, meta: MetaPreview): boolean {
  if (channelHidden(layout, meta)) return false;
  const genres = genresOf(meta);
  return (
    !genres.length || genres.some((g) => !layout.groups[addonGroup(g)]?.hidden)
  );
}

/** The groups in the user's order, theirs before the addons' until moved. */
export function layoutGroups(
  engine: AIOStreams,
  layout: LiveLayout
): LiveGroup[] {
  const addons = [...new Set(liveCatalogs(engine).flatMap(genreOptions))];
  const groups: LiveGroup[] = [
    ...layout.own.map((g) => ({
      id: OWN + g.id,
      name: g.name,
      own: true,
      hidden: !!layout.groups[OWN + g.id]?.hidden,
    })),
    ...addons.map((genre) => {
      const id = addonGroup(genre);
      return {
        id,
        name: layout.groups[id]?.name ?? genre,
        own: false,
        hidden: !!layout.groups[id]?.hidden,
      };
    }),
  ];
  const at = new Map(layout.groupOrder.map((id, i) => [id, i]));
  // One that came since the order was set goes last.
  return groups
    .map((g, i) => ({ g, place: at.get(g.id) ?? at.size + i }))
    .sort((a, b) => a.place - b.place)
    .map(({ g }) => g);
}

/** A record's entry with a change, dropped once it says nothing. */
function put<T extends object>(
  record: Record<string, T>,
  key: string,
  change: Partial<T>
): Record<string, T> {
  const { [key]: old, ...rest } = record;
  const entries = Object.entries({ ...old, ...change }).filter(
    ([, value]) => value !== undefined
  );
  return entries.length
    ? { ...rest, [key]: Object.fromEntries(entries) as T }
    : rest;
}

export function applyLayoutEdit(
  layout: LiveLayout,
  edit: LayoutEdit,
  /** What the edit was made on: the group's channels, and the groups. */
  seen: { channels?: string[]; groups?: string[] } = {}
): LiveLayout {
  const own = (id: string, change: (g: LiveLayout['own'][number]) => object) =>
    layout.own.map((g) => (OWN + g.id === id ? { ...g, ...change(g) } : g));
  switch (edit.op) {
    case 'hideChannels': {
      let channels = layout.channels;
      for (const key of edit.channels)
        channels = put(channels, key, { hidden: edit.hidden || undefined });
      return { ...layout, channels };
    }
    case 'separate':
      return {
        ...layout,
        channels: put(layout.channels, edit.channel, {
          apart: edit.apart || undefined,
        }),
      };
    case 'alike': {
      if (edit.channel === edit.to) return layout;
      const pair = pairOf(edit.channel, edit.to);
      const distinct = (layout.distinct ?? []).filter((p) => p !== pair);
      return edit.alike
        ? {
            ...layout,
            distinct,
            channels: put(layout.channels, edit.channel, {
              with: edit.to,
              apart: undefined,
            }),
          }
        : { ...layout, distinct: [...distinct, pair].slice(-MOST_DISTINCT) };
    }
    case 'playFirst': {
      let channels = layout.channels;
      for (const key of edit.copies)
        channels = put(channels, key, {
          first: key === edit.channel || undefined,
        });
      return { ...layout, channels };
    }
    case 'mergeCopies': {
      const { apart: _, ...rest } = layout;
      return edit.merge ? rest : { ...rest, apart: true };
    }
    case 'renameChannel':
      return {
        ...layout,
        channels: put(layout.channels, edit.channel, {
          name: edit.name ?? undefined,
        }),
      };
    case 'moveChannel': {
      const keys = seen.channels ?? [];
      if (edit.group.startsWith(OWN)) {
        const from = keys.indexOf(edit.channel);
        return from < 0
          ? layout
          : {
              ...layout,
              own: own(edit.group, () => ({
                channels: moveTo(keys, from, edit.to),
              })),
            };
      }
      return {
        ...layout,
        moved: {
          ...layout.moved,
          [edit.group]: movedPlaces(
            keys,
            layout.moved[edit.group],
            edit.channel,
            edit.to
          ),
        },
      };
    }
    case 'hideGroups': {
      let groups = layout.groups;
      for (const id of edit.groups ?? seen.groups ?? [])
        groups = put(groups, id, { hidden: edit.hidden || undefined });
      return { ...layout, groups };
    }
    case 'renameGroup':
      if (edit.group.startsWith(OWN))
        return edit.name
          ? { ...layout, own: own(edit.group, () => ({ name: edit.name })) }
          : layout;
      return {
        ...layout,
        groups: put(layout.groups, edit.group, {
          name: edit.name ?? undefined,
        }),
      };
    case 'moveGroup': {
      const ids = seen.groups ?? [];
      const from = ids.indexOf(edit.group);
      return from < 0
        ? layout
        : { ...layout, groupOrder: moveTo(ids, from, edit.to) };
    }
    case 'addGroup':
      return {
        ...layout,
        own: [
          ...layout.own,
          {
            id: randomUUID().slice(0, 8),
            name: edit.name,
            channels: edit.channel ? [edit.channel] : [],
          },
        ],
      };
    case 'deleteGroup': {
      const { [edit.group]: _, ...groups } = layout.groups;
      return edit.group.startsWith(OWN)
        ? {
            ...layout,
            own: layout.own.filter((g) => OWN + g.id !== edit.group),
            groups,
          }
        : layout;
    }
    case 'groupChannel':
      return {
        ...layout,
        own: own(edit.group, (g) => ({
          channels: [
            ...g.channels.filter((k) => k !== edit.channel),
            ...(edit.member ? [edit.channel] : []),
          ],
        })),
      };
    case 'reset':
      return NO_LAYOUT;
  }
}

export const editLiveLayout = (
  engine: AIOStreams,
  user: WatchScope,
  edit: LayoutEdit,
  /** The group's channels as the edit saw them. */
  shownIn: (layout: LiveLayout, group: string) => Promise<string[]>
): Promise<LiveLayout> =>
  layouts.edit(user, async (layout) => {
    const next = applyLayoutEdit(layout, edit, {
      channels:
        edit.op === 'moveChannel'
          ? await shownIn(layout, edit.group)
          : undefined,
      groups: layoutGroups(engine, layout).map((g) => g.id),
    });
    return { ...next, rev: randomUUID() };
  });
