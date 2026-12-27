import { amount, node, nodes, word } from './details.js';

/** A league's table as its sport keeps one. */
export interface SportsTable {
  league: string;
  season?: string;
  columns: { key: string; label: string }[];
  groups: TableGroup[];
}

export interface TableGroup {
  name: string;
  /** The conference a division is in. */
  parent?: string;
  rows: TableRow[];
}

interface TableRow {
  /** `<sport>:<id>`, as a game's sides have. */
  id: string;
  name: string;
  logo?: string;
  place: number;
  values: Record<string, string>;
  /** What the place leads to, as Champions League or relegation. */
  zone?: { label: string; color: string };
  /** Places up since the round before, or down. */
  change?: number;
}

const COLUMNS = {
  table: [
    ['gamesPlayed', 'P'],
    ['wins', 'W'],
    ['ties', 'D'],
    ['losses', 'L'],
    ['pointDifferential', 'GD'],
    ['points', 'Pts'],
  ],
  hockey: [
    ['gamesPlayed', 'GP'],
    ['wins', 'W'],
    ['losses', 'L'],
    ['otLosses', 'OTL'],
    ['points', 'Pts'],
    ['streak', 'Strk'],
  ],
  record: [
    ['wins', 'W'],
    ['losses', 'L'],
    ['ties', 'T'],
    ['winPercent', 'Pct'],
    ['gamesBehind', 'GB'],
    ['streak', 'Strk'],
  ],
  racing: [['points', 'Pts']],
} satisfies Record<string, [string, string][]>;

function zoneColor(label: string): string {
  if (/relegat/i.test(label)) return '#e53935';
  if (/champions/i.test(label)) return '#2b7de9';
  if (/conference/i.test(label)) return '#27ae60';
  if (/europa/i.test(label)) return '#f39c12';
  if (/play/i.test(label)) return '#8e6cef';
  if (/promot/i.test(label)) return '#2e9e5b';
  return '#5fa8e6';
}

interface Leaf {
  name?: string;
  parent?: string;
  entries: ReturnType<typeof nodes>;
}

export function parseTable(
  league: string,
  body: unknown
): SportsTable | undefined {
  const sport = league.split('/')[0];
  const leaves: Leaf[] = [];
  let season: string | undefined;
  const walk = (
    at: ReturnType<typeof node>,
    parent: string | undefined,
    root: boolean
  ) => {
    const standings = node(at.standings);
    const entries = nodes(standings.entries);
    if (entries.length) {
      season ??= word(standings.seasonDisplayName) ?? word(standings.season);
      leaves.push({ name: word(at.name), parent, entries });
    }
    for (const child of nodes(at.children))
      walk(child, root ? undefined : word(at.name), false);
  };
  walk(node(body), undefined, true);
  if (!leaves.length) return undefined;
  // A racing series lists its makers after its drivers.
  const racing = !!leaves[0].entries[0].athlete;
  const used = racing ? leaves.slice(0, 1) : leaves;
  const names = new Set(
    used.flatMap(({ entries }) =>
      nodes(entries[0].stats).map((s) => word(s.name))
    )
  );
  const kind = racing
    ? 'racing'
    : names.has('otLosses')
      ? 'hockey'
      : sport === 'soccer' ||
          (names.has('points') && names.has('ties') && !names.has('winPercent'))
        ? 'table'
        : 'record';
  const groups = used.map(({ name, parent, entries }): TableGroup => {
    const rows = entries.flatMap(
      (entry, i): (TableRow & { seed?: number })[] => {
        const who = node(entry.team ?? entry.athlete);
        const id = word(who.id);
        const shown = word(who.displayName) ?? word(who.name);
        if (!id || !shown) return [];
        // The first under a name is the whole season's; home and away ones repeat it.
        const values: Record<string, string> = {};
        const numbers: Record<string, number> = {};
        for (const stat of nodes(entry.stats)) {
          const key = word(stat.name);
          if (!key || key in values) continue;
          const value = word(stat.displayValue);
          if (value) values[key] = value;
          const number = amount(stat.value);
          if (number !== undefined) numbers[key] ??= number;
        }
        if (racing) values.points ??= values.championshipPts;
        const logo =
          word(nodes(who.logos)[0]?.href) ?? word(node(who.flag).href);
        const note = node(entry.note);
        const label = word(note.description);
        const given = /^#*([0-9a-f]{6})$/i.exec(word(note.color) ?? '')?.[1];
        return [
          {
            id: `${sport}:${id}`,
            name: shown,
            place: numbers.rank ?? 0,
            ...(numbers.playoffSeed > 0 && { seed: numbers.playoffSeed }),
            values,
            ...(logo?.startsWith('https://') && { logo }),
            ...(label && {
              zone: { label, color: given ? `#${given}` : zoneColor(label) },
            }),
            ...(numbers.rankChange && { change: numbers.rankChange }),
          },
        ].map((row) => (row.place ? row : { ...row, place: 0 - (i + 1) }));
      }
    );
    // The feed's order can't be relied on where it gives a rank or a seed.
    if (rows.every((r) => r.place > 0)) rows.sort((a, b) => a.place - b.place);
    else if (rows.every((r) => r.seed)) rows.sort((a, b) => a.seed! - b.seed!);
    return {
      name: name ?? '',
      ...(parent && { parent }),
      rows: rows.map(({ seed: _seed, ...row }, i) => ({
        ...row,
        place: row.place > 0 ? row.place : i + 1,
      })),
    };
  });
  const all = groups.flatMap((g) => g.rows);
  let columns = COLUMNS[kind]
    .filter(([key]) => all.some((r) => r.values[key]))
    .filter(
      ([key]) =>
        key !== 'ties' ||
        kind !== 'record' ||
        all.some((r) => r.values.ties !== '0')
    )
    .map(([key, label]) => ({ key, label }));
  // A table in words of its own, as cricket's.
  if (columns.length < 2 && !racing)
    columns = nodes(used[0].entries[0].stats)
      .flatMap((s) => {
        const key = word(s.name);
        const label = word(s.abbreviation) ?? word(s.shortDisplayName);
        return key &&
          label &&
          word(s.displayValue) &&
          !/^(rank|rankChange|clincher|playoffSeed)$/.test(key)
          ? [{ key, label }]
          : [];
      })
      .slice(0, 7);
  if (!all.length || !columns.length) return undefined;
  return {
    league,
    ...(season && { season }),
    columns,
    groups: groups.map((group) => ({
      ...group,
      rows: group.rows.map((row) => ({
        ...row,
        values: Object.fromEntries(
          columns.flatMap(({ key }) =>
            row.values[key] ? [[key, row.values[key]]] : []
          )
        ),
      })),
    })),
  };
}
