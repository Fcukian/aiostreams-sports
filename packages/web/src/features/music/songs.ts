import { askMusic } from '../youtube/account';
import { matchOf, songName } from './match';
import { pairOf, parseMusic, type MusicItem } from './parse';

/*
 * The song itself, for what is only known as its music video or by its name.
 * Lists on TVs, playlists and charts are full of clips, whose intros and
 * lengths are not the song's.
 */

/** Begins the id of what a chart names, which YouTube Music has yet to find. */
export const TO_FIND = 'find:';
export const isToFind = ({ id }: Pick<MusicItem, 'id'>) =>
  id.startsWith(TO_FIND);

/* eslint-disable lingui/no-unlocalized-strings -- YouTube's names for them */
export const SEARCH_KINDS = {
  songs: 'EgWKAQIIAWoMEA4QChADEAQQCRAF',
  videos: 'EgWKAQIQAWoMEA4QChADEAQQCRAF',
  albums: 'EgWKAQIYAWoMEA4QChADEAQQCRAF',
  artists: 'EgWKAQIgAWoMEA4QChADEAQQCRAF',
  playlists: 'Eg-KAQwIABAAGAAgACgBMABqChAEEAMQCRAFEAo%3D',
};
export type SearchKind = keyof typeof SEARCH_KINDS;
/* eslint-enable lingui/no-unlocalized-strings */

const searchFor = async (item: MusicItem, kind: SearchKind) => {
  const { name, artist } = songName(item);
  const page = parseMusic(
    await askMusic('search', {
      query: `${name} ${artist}`.trim(),
      params: SEARCH_KINDS[kind],
    })
  );
  return page.rows.flatMap((row) => row.items);
};

async function find(song: MusicItem): Promise<MusicItem | null> {
  const listed = isToFind(song);
  const pair = listed
    ? {}
    : pairOf(await askMusic('next', { videoId: song.id }), song.id);
  const clip = song.clip ?? pair.clip ?? (song.video ? song.id : undefined);
  const released =
    pair.song ??
    matchOf(
      song,
      (await searchFor(song, 'songs')).filter((item) => item.kind === 'song')
    );
  // Nothing but the clip, or the upload, is out there.
  if (!released) return listed ? null : { ...song, clip, released: true };
  return {
    ...released,
    video: undefined,
    released: true,
    lines: released.lines.length ? released.lines.slice(0, 1) : song.lines,
    picture: released.picture ?? song.picture,
    by: released.by ?? song.by,
    album: released.album ?? song.album,
    clip,
    from: released.id === song.id ? song.from : song.id,
  };
}

const known = new Map<string, Promise<MusicItem | null>>();
const MOST = 500;

/** Null where a chart's song isn't on YouTube Music. */
export function released(song: MusicItem): Promise<MusicItem | null> {
  if (song.released) return Promise.resolve(song);
  let asked = known.get(song.id);
  if (!asked) {
    asked = find(song).catch((error) => {
      // Asked again next time; until then what was listed plays.
      known.delete(song.id);
      console.warn('youtube music song', error);
      return isToFind(song) ? null : { ...song, released: true };
    });
    known.set(song.id, asked);
    if (known.size > MOST) known.delete(known.keys().next().value!);
  }
  return asked;
}

/** The page of an album that a chart names. */
export async function albumOf(item: MusicItem): Promise<string | undefined> {
  const albums = (await searchFor(item, 'albums')).filter(
    (found) => found.kind === 'album'
  );
  return matchOf(item, albums)?.id;
}

/** A channel as an artist, where that is what YouTube Music has it as. */
export async function artistOf(
  id: string,
  name: string
): Promise<MusicItem | null> {
  const page = parseMusic(
    await askMusic('search', { query: name, params: SEARCH_KINDS.artists })
  );
  return (
    page.rows
      .flatMap((row) => row.items)
      .find((item) => item.kind === 'artist' && item.id === id) ?? null
  );
}

/** The clip made for a song, where there is one. */
export async function videoOf(song: MusicItem): Promise<string | null> {
  if (song.clip) return song.clip;
  if (song.video) return song.id;
  const { clip } = pairOf(
    await askMusic('next', { videoId: song.id }),
    song.id
  );
  if (clip) return clip;
  // Someone else's song of the same name is worse than none.
  const found = (await searchFor(song, 'videos')).filter(
    (item) => item.kind === 'song'
  );
  return matchOf(song, found)?.id ?? null;
}

/** Songs that go with one, as YouTube Music's radio lines up. */
export async function radioOf(song: MusicItem): Promise<MusicItem[]> {
  const start = isToFind(song) ? await released(song) : song;
  if (!start) return [];
  return playlistOf(`RDAMVM${start.id}`, start.id);
}

/** What a radio or a mix lines up. */
export async function playlistOf(
  playlistId: string,
  videoId?: string
): Promise<MusicItem[]> {
  const list = parseMusic(
    await askMusic('next', {
      videoId,
      playlistId,
      enablePersistentPlaylistPanel: true,
      isAudioOnly: true,
      // eslint-disable-next-line lingui/no-unlocalized-strings -- YouTube's API
      tunerSettingValue: 'AUTOMIX_SETTING_NORMAL',
    })
  );
  return list.rows.flatMap((row) => row.items);
}
