import type { MusicItem } from './parse';

/* Telling a song by its name, however an upload or a chart writes it. */

/** A title and artist as a catalogue has them, not as an upload was named. */
export function songName({
  title,
  lines,
  by,
}: Pick<MusicItem, 'title' | 'lines' | 'by'>) {
  let name = title
    .replace(
      /\s*[([][^)\]]*\b(official|video|audio|lyrics?|visuali[sz]er|remaster(ed)?|hd|4k|mv|explicit|clean|single version|album version)\b[^)\]]*[)\]]/gi,
      ''
    )
    .replace(/\s*[([](feat|ft|with)\b[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+[^-]*\bremaster(ed)?\b.*$/i, '')
    .trim();
  let artist = (by?.name ?? lines[0] ?? '')
    .replace(/\s+-\s+Topic$/i, '')
    .replace(/VEVO$/i, '')
    .trim();
  const split = /^(.+?)\s+[-–—]\s+(.+)$/.exec(name);
  // An upload's own name says who sings, where its channel may be anyone's.
  if (split && (!by || sharesArtist(split[1], artist))) {
    name = split[2];
    if (!by) artist = split[1].trim();
  }
  return { name: name || title, artist };
}

export const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/[([].*?[)\]]/g, '')
    .replace(/&/g, ' and ')
    .replace(/['’.]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const artistsOf = (text: string) =>
  text
    .split(/\s*(?:,|&|\+|\/|\bx\b|\band\b|\bfeat\.?|\bft\.?|\bwith\b)\s*/i)
    .map((name) => plain(name).replaceAll(' ', ''))
    .filter(Boolean);

export function sharesArtist(a: string, b: string): boolean {
  const all = artistsOf(b);
  return artistsOf(a).some((name) => all.includes(name));
}

/** Made into something else, unless that is what was asked for. */
const REMADE =
  /\b(karaoke|instrumental|live|remix|cover|tribute|sped up|slowed|reverb|acoustic|demo|nightcore|8d|mix(ed)?|edit|originally performed)\b/gi;

const remakes = (text: string) =>
  new Set([...text.matchAll(REMADE)].map(([word]) => word.toLowerCase()));

/** The one of `found` that is the song, or nothing over someone else's. */
export function matchOf(
  wanted: Pick<MusicItem, 'title' | 'lines' | 'by'>,
  found: MusicItem[]
): MusicItem | undefined {
  const { name, artist } = songName(wanted);
  const asked = remakes(wanted.title);
  // One all in brackets has nothing else to go by.
  const bare = (text: string) => plain(text) || text.toLowerCase();
  const title = bare(name);
  const fits = found.filter((item) => {
    const theirs = bare(songName(item).name);
    const by = [item.by?.name ?? '', ...item.lines].join(', ');
    return (
      theirs === title &&
      (!artist || sharesArtist(artist, by)) &&
      [...remakes(item.title)].every((word) => asked.has(word))
    );
  });
  // One that says it is a remix, where that is what was asked for.
  return (
    fits.find((item) => remakes(item.title).size === asked.size) ?? fits[0]
  );
}

const SEEDS = 4;
const PICKS = 32;

/** Songs to begin from, each by someone else: the latest played, then liked. */
export function seedsOf(songs: MusicItem[], most = SEEDS): MusicItem[] {
  const heard = new Set<string>();
  return songs
    .filter((song) => {
      const by = plain(song.by?.name ?? song.lines[0] ?? '') || song.id;
      return !heard.has(by) && heard.add(by);
    })
    .slice(0, most);
}

/** One from each in turn, each song once and none of `known`. */
export function mixed(
  lists: MusicItem[][],
  known: MusicItem[],
  most = PICKS
): MusicItem[] {
  const nameOf = (song: MusicItem) =>
    `${plain(song.title)}|${plain(song.by?.name ?? song.lines[0] ?? '')}`;
  const had = new Set(known.flatMap((song) => [song.id, nameOf(song)]));
  const all: MusicItem[] = [];
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let i = 0; i < longest; i++)
    for (const list of lists) {
      const song = list[i];
      if (!song || had.has(song.id) || had.has(nameOf(song))) continue;
      had.add(song.id).add(nameOf(song));
      all.push(song);
    }
  return all.slice(0, most);
}
