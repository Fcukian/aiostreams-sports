#!/usr/bin/env node
// Copies what Nuvio + IPTV's Sports hub knows (its leagues, how guides name
// them, teams' other names and replay wording) into ours. Its lists are read as
// text and written out as plain data; none of its code runs. When they can't be
// read, the last good copy stays.
//   node scripts/sync-nuvio.mjs <SportsCatalog.kt> <nuvio-data.ts> [SportsHighlights.kt] [SportsLeagueNetworks.kt] [league-logos.json]
import fs from 'node:fs';

const [, , from, to, clipsFrom, networksFrom, logosFrom] = process.argv;
/** A file's text without its comments, which hold commas and brackets of their own. */
const read = (file) =>
  fs.readFileSync(file, 'utf8').replace(/"(?:\\.|[^"\\])*"|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m) =>
    m.startsWith('"') ? m : ' ',
  );
const source = read(from);

/** The text inside the bracket that opens at `at`. */
function inside(text, at) {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    if (text[i] === '"') {
      i++;
      while (text[i] !== '"' && i < text.length) i += text[i] === '\\' ? 2 : 1;
    } else if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return text.slice(at + 1, i);
  }
  throw new Error('A bracket never closes');
}

function split(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') {
      i++;
      while (text[i] !== '"' && i < text.length) i += text[i] === '\\' ? 2 : 1;
    } else if (text[i] === '(') depth++;
    else if (text[i] === ')') depth--;
    else if (text[i] === ',' && !depth) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts.filter(Boolean);
}

const strings = (text = '') =>
  [...text.matchAll(/"((?:\\.|[^"\\])*)"/g)].map((m) =>
    JSON.parse(`"${m[1].replace(/\\'/g, "'").replace(/\\\$/g, '$')}"`),
  );

/** `val NAME = listOf(…)`, as its text. */
function listNamed(name) {
  const at = source.search(new RegExp(`\\bval ${name}\\b`));
  if (at < 0) throw new Error(`No ${name}`);
  return inside(source, source.indexOf('(', source.indexOf('=', at)));
}

const sets = { EVERYWHERE: ['US', 'UK', 'IE', 'CA', 'AU', 'OTHER'] };
for (const m of source.matchAll(/private val ([A-Z]+) = setOf\(([^)]*)\)/g))
  sets[m[1]] = strings(m[2]);
const regionsOf = (text) =>
  text === undefined || text.startsWith('emptySet')
    ? []
    : (sets[text] ?? strings(text));

const SPORTS = {
  AMERICAN_FOOTBALL: 'American football',
  HOCKEY: 'Ice hockey',
  FIGHTING: 'Combat sports',
  RACING: 'Motorsport',
  AUSSIE_RULES: 'Australian football',
  OTHER: 'Other sports',
};
const sportName = (key) =>
  SPORTS[key] ?? key[0] + key.slice(1).toLowerCase().replaceAll('_', ' ');

/** Feeds of its own, which ours doesn't read. */
const OTHER_FEEDS = /^(tsdb|hockeytech|milb)\/|^cricket\/panel$/;
const PATH = /^[a-z-]+\/[a-z0-9._-]+$/i;

/** The last good copy, for whichever list can't be read this time. */
function lastCopy() {
  try {
    const text = fs.readFileSync(to, 'utf8');
    return JSON.parse(
      text.slice(text.indexOf('} = ') + 4).replace(/;\s*$/, '')
    );
  } catch {
    return null;
  }
}
const last = lastCopy();
let missed = 0;
function part(name, read, enough) {
  try {
    const value = read();
    if (enough(value)) return value;
    throw new Error('too little of it could be read');
  } catch (error) {
    if (!last?.[name]) throw error;
    missed++;
    console.log(
      `::warning::Kept the last ${name} from Nuvio: ${error.message}`,
    );
    return last[name];
  }
}

function readLeagues() {
  const leagues = [];
  for (const entry of split(listNamed('leagues'))) {
    const call = /^(League|soc|rug)\s*\(/.exec(entry);
    if (!call) continue;
    const args = split(inside(entry, entry.indexOf('(')));
    const named = {};
    const plain = [];
    for (const arg of args) {
      const m = /^([a-zA-Z]+)\s*=\s*([\s\S]+)$/.exec(arg);
      if (m) named[m[1]] = m[2];
      else plain.push(arg);
    }
    const text = (arg) => strings(arg)[0];
    const own = call[1] === 'League';
    const id = own
      ? text(plain[0])
      : `${call[1] === 'soc' ? 'soccer' : 'rugby'}/${text(plain[0])}`;
    // Without a feed, its events are found in the user's own guide.
    const guide = own && named.guideOnly === 'true' && /^guide\//.test(id);
    const path = guide ? id : own ? text(plain[4]) : id;
    if (!id || path !== id || !PATH.test(id) || OTHER_FEEDS.test(id)) continue;
    const name = text(own ? plain[2] : plain[1]);
    const words = own ? named.guideWords : plain[3];
    const regions = own ? named.regions : (named.regions ?? plain[4]);
    const query = strings(named.espnQuery)[0];
    const short = text(own ? plain[3] : plain[2]);
    if (!name) continue;
    leagues.push({
      id,
      name,
      ...(short ? { short } : {}),
      sport: own
        ? sportName(plain[1].replace('Sport.', ''))
        : call[1] === 'soc'
          ? 'Football'
          : 'Rugby',
      words: strings(words),
      regions:
        own && regions === undefined ? sets.EVERYWHERE : regionsOf(regions),
      ...(named.women === 'true' || /\bwomen|\.w\./i.test(`${name} ${id}`)
        ? { women: true }
        : {}),
      ...(named.national === 'true' ? { national: true } : {}),
      ...(plain.includes('LeagueKind.EVENT') || guide ? { event: true } : {}),
      ...(guide ? { guide: true } : {}),
      ...(guide && named.liveByDefault === 'true' ? { airsLive: true } : {}),
      ...(query && /^(&[a-z]+=[a-z0-9]+)+$/i.test(query) ? { query } : {}),
    });
  }
  return leagues;
}

const EXPECTED = [
  'soccer/eng.1',
  'soccer/uefa.champions',
  'football/nfl',
  'racing/f1',
];
// Enough to tell a changed layout from a shorter list.
const leagues = part('leagues', readLeagues, (list) => {
  const ids = new Set(list.map((l) => l.id));
  return (
    ids.size === list.length &&
    list.length >= Math.max(60, (last?.leagues.length ?? 0) / 2) &&
    EXPECTED.every((id) => ids.has(id))
  );
});
const aliases = part(
  'aliases',
  () =>
    Object.fromEntries(
      split(listNamed('ALIASES')).map((entry) => {
        const [name, ...others] = strings(entry);
        return [name, others];
      }),
    ),
  (map) => Object.keys(map).length >= 15,
);
const notLive = part(
  'notLive',
  () => {
    // Renamed once already, as other languages' were added beside it.
    for (const name of ['ENGLISH_NOT_LIVE_WORDS', 'NOT_LIVE_WORDS'])
      try {
        const words = strings(listNamed(name));
        if (words.length >= 10) return words;
      } catch {}
    return [];
  },
  (words) => words.length >= 10,
);


/** Leagues' official YouTube channels, `[id, name]` by league. */
const clips = part(
  'clips',
  () => {
    const text = read(clipsFrom);
    const out = {};
    const rows = text.matchAll(
      /Regex\("((?:\\.|[^"\\])*)"[^)]*\)\s+to\s+listOf\(([^)]*)\)/g,
    );
    for (const [, pattern, channels] of rows) {
      const re = new RegExp(JSON.parse(`"${pattern}"`), 'i');
      const pairs = [
        ...channels.matchAll(/"(UC[\w-]{22})"\s+to\s+"([^"\\]+)"/g),
      ].map((m) => [m[1], m[2]]);
      if (!pairs.length) continue;
      for (const { id, name } of leagues)
        // Whole ids and names, as "Premier League" is also in India's and Russia's.
        if (
          !out[id] &&
          (pattern.startsWith('^')
            ? re.test(id)
            : [id, id.split('/')[1], name].some((text) => re.exec(text)?.[0] === text))
        )
          out[id] = pairs;
    }
    return out;
  },
  (map) => Object.keys(map).length >= 8,
);
/** Leagues' own TV channels, by what their names say. */
const networks = part(
  'networks',
  () => {
    const text = read(networksFrom);
    return [...text.matchAll(/\bLeagueNetwork\((?="[a-z0-9]+",)/g)].map((m) => {
      const args = split(inside(text, m.index + m[0].length - 1));
      return {
        id: strings(args[0])[0],
        name: strings(args[2])[0],
        words: strings(args[5]),
        not: strings(args[6]),
      };
    });
  },
  (list) =>
    list.length >= 6 && list.every((n) => n.id && n.name && n.words.length),
);

/** Leagues' logos, by address alone, and the colours they sit on. */
const logos = part(
  'logos',
  () => {
    const all = JSON.parse(fs.readFileSync(logosFrom, 'utf8'));
    const color = (value) =>
      /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : undefined;
    return Object.fromEntries(
      leagues.flatMap(({ id }) => {
        const found = all[id];
        const from = color(found?.bgHex);
        if (!from) return [];
        const url = String(found.url ?? '').replace(/^http:/, 'https:');
        return [
          [
            id,
            {
              ...(/^https:\/\/[^\s"'<>]+$/.test(url) ? { url } : {}),
              from,
              to: color(found.bgHex2) ?? from,
              ...(found.makeWhite === true ? { white: true } : {}),
              ...(found.isWhiteDisc === true ? { disc: true } : {}),
            },
          ],
        ];
      }),
    );
  },
  (map) => Object.keys(map).length >= 40,
);

const data = { leagues, aliases, notLive, clips, networks, logos };
/** JSON with one entry to a line, so a change of Nuvio's shows as the line it is. */
const lines = (value, deep = 0) => {
  if (deep === 2 || !value || typeof value !== "object")
    return JSON.stringify(value);
  const pad = "  ".repeat(deep);
  const rows = Array.isArray(value)
    ? value.map((v) => lines(v, deep + 1))
    : Object.entries(value).map(
        ([k, v]) => `${JSON.stringify(k)}: ${lines(v, deep + 1)}`,
      );
  const [open, close] = Array.isArray(value) ? "[]" : "{}";
  return `${open}\n${pad}  ${rows.join(`,\n${pad}  `)}\n${pad}${close}`;
};
fs.writeFileSync(
  to,
  `// Made by scripts/sync-nuvio.mjs from Nuvio + IPTV's sports lists (GPL-3.0),
// https://github.com/homelessbrian/NuvioPlusIPTV. Changes here are overwritten.
// prettier-ignore
export const NUVIO_SPORTS: {
  leagues: {
    id: string;
    name: string;
    short?: string;
    sport: string;
    words: string[];
    regions: string[];
    women?: boolean;
    national?: boolean;
    event?: boolean;
    guide?: boolean;
    airsLive?: boolean;
    query?: string;
  }[];
  aliases: Record<string, string[]>;
  notLive: string[];
  clips: Record<string, string[][]>;
  networks: { id: string; name: string; words: string[]; not: string[] }[];
  logos: Record<
    string,
    { url?: string; from: string; to: string; white?: boolean; disc?: boolean }
  >;
} = ${lines(data)};
`,
);
console.log(
  `${leagues.length} leagues, ${Object.keys(aliases).length} teams with other names${missed ? `, ${missed} lists kept from before` : ''}`,
);
