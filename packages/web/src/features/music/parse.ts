import {
  allOf as everyOf,
  at,
  isObject,
  list,
  moreOf,
  namesIn,
  pictureOf,
  string,
  textOf,
  type Json,
  type TubePage,
} from '../youtube/parse';

/* YouTube Music's catalogue, read by the names of what it draws, as YouTube's is. */

export interface MusicItem {
  kind: 'song' | 'album' | 'playlist' | 'artist' | 'mood';
  id: string;
  title: string;
  /** The artist first, for a song. */
  lines: string[];
  picture?: string;
  length?: string;
  params?: string;
  /** Whom a song is by, and what it is on, where those have pages. */
  by?: MusicLink;
  album?: MusicLink;
  /** A music video, rather than the song as it was released. */
  video?: boolean;
  /** Known to be the song as it was released, or as near as there is. */
  released?: boolean;
  /** The clip made for it, and what it was listed as before it was swapped. */
  clip?: string;
  from?: string;
  /** Its place in a playlist, which moving it there goes by. */
  set?: string;
  /** A colour of its own, as moods and genres have. */
  colour?: string;
}

export interface MusicLink {
  id: string;
  name: string;
}

export interface MusicRow {
  title?: string;
  /** Where the rest of it is. */
  all?: { id: string; params?: string };
  items: MusicItem[];
}

export interface MusicList {
  /** An album's, playlist's or artist's own. */
  title?: string;
  about?: string;
  picture?: string;
  rows: MusicRow[];
  more?: string;
  /** Whom an album is by. */
  by?: MusicLink;
  /** How an artist's radio is asked for. */
  radio?: string;
  /** What is written about it. */
  words?: string;
  /** What saving an album goes by, as its songs in a playlist. */
  songsList?: string;
  /** Whom subscribing to an artist follows. */
  channel?: string;
  /** What its page can be narrowed to, such as a mood. */
  chips?: { title: string; params: string }[];
  /** What the answer was made of, where nothing in it could be read. */
  unread?: string;
}

const DOT = /^\s*[•·]\s*$/;
const LENGTH = /^\d+(:\d\d)+$/;

const runsOf = (value: unknown) =>
  list(at(value, 'runs'))
    .map((run) => string(at(run, 'text')) ?? '')
    .filter((text) => text && !DOT.test(text));

/** `Song • Artist & Artist • 3:45`, in its parts. */
const partsOf = (value: unknown) =>
  textOf(value)
    .split(/\s+[•·]\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

/** The pages among the words of a line. */
function linksOf(...texts: unknown[]): Pick<MusicItem, 'by' | 'album'> {
  const found: Pick<MusicItem, 'by' | 'album'> = {};
  for (const run of texts.flatMap((text) => list(at(text, 'runs')))) {
    const id = string(
      at(run, 'navigationEndpoint', 'browseEndpoint', 'browseId')
    );
    const name = string(at(run, 'text'));
    if (!id || !name) continue;
    if (id.startsWith('UC')) found.by ??= { id, name };
    else if (id.startsWith('MPREb')) found.album ??= { id, name };
  }
  return found;
}

/** Songs as released are ATV; the rest are clips, live shows and uploads. */
function madeAs(endpoint: unknown): Pick<MusicItem, 'video' | 'released'> {
  const type = string(
    at(
      endpoint,
      'watchEndpoint',
      'watchEndpointMusicSupportedConfigs',
      'watchEndpointMusicConfig',
      'musicVideoType'
    )
  );
  if (!type) return {};
  return type.endsWith('_ATV') ? { released: true } : { video: true };
}

function opens(
  endpoint: unknown
):
  Pick<MusicItem, 'kind' | 'id' | 'params' | 'video' | 'released'> | undefined {
  const video = string(at(endpoint, 'watchEndpoint', 'videoId'));
  if (video)
    return {
      kind: 'song',
      id: video,
      ...madeAs(endpoint),
    };
  const mix = string(at(endpoint, 'watchPlaylistEndpoint', 'playlistId'));
  if (mix) return { kind: 'playlist', id: `VL${mix}` };
  const browse = at(endpoint, 'browseEndpoint');
  const id = string(at(browse, 'browseId'));
  if (!id) return undefined;
  if (id.startsWith('MPREb')) return { kind: 'album', id };
  if (id.startsWith('VL')) return { kind: 'playlist', id };
  if (id.startsWith('UC')) return { kind: 'artist', id };
  if (id.startsWith('FEmusic_moods_and_genres_category'))
    return { kind: 'mood', id, params: string(at(browse, 'params')) };
  return undefined;
}

const picture = (value: unknown) => {
  const drawn =
    at(value, 'musicThumbnailRenderer') ??
    at(value, 'croppedSquareThumbnailRenderer');
  return pictureOf(at(drawn, 'thumbnail'));
};

function cardOf(node: Json): MusicItem | undefined {
  const title = textOf(node.title);
  const opened = opens(node.navigationEndpoint);
  if (!opened || !title) return undefined;
  return {
    ...opened,
    title,
    lines: [textOf(node.subtitle)].filter(Boolean),
    picture: picture(node.thumbnailRenderer),
    ...linksOf(node.subtitle),
  };
}

function rowOf(node: Json): MusicItem | undefined {
  const columns = list(node.flexColumns).map((column) =>
    at(column, 'musicResponsiveListItemFlexColumnRenderer', 'text')
  );
  const title = textOf(columns[0]);
  const pressed = at(
    node,
    'overlay',
    'musicItemThumbnailOverlayRenderer',
    'content',
    'musicPlayButtonRenderer',
    'playNavigationEndpoint'
  );
  const video =
    string(at(node, 'playlistItemData', 'videoId')) ??
    string(at(pressed, 'watchEndpoint', 'videoId'));
  const played = at(columns[0], 'runs', 0, 'navigationEndpoint');
  const opened =
    opens(node.navigationEndpoint) ??
    (video
      ? {
          kind: 'song' as const,
          id: video,
          ...madeAs(pressed),
          ...madeAs(played),
        }
      : undefined);
  if (!opened || !title) return undefined;
  const parts = columns.slice(1).flatMap(partsOf);
  const fixed = textOf(
    at(
      node,
      'fixedColumns',
      0,
      'musicResponsiveListItemFixedColumnRenderer',
      'text'
    )
  );
  const length = [fixed, ...parts].find((part) => LENGTH.test(part));
  // Search names what each is, before whom it is by.
  const kinds = runsOf(columns[1]);
  const named = kinds.length > 1 && /^(song|video)$/i.test(kinds[0]);
  const lines = parts.filter(
    (part, i) => !LENGTH.test(part) && !(named && i === 0)
  );
  return {
    ...opened,
    title,
    lines,
    picture: picture(node.thumbnail),
    length,
    set: string(at(node, 'playlistItemData', 'playlistSetVideoId')),
    ...linksOf(...columns.slice(1)),
  };
}

function panelOf(node: Json): MusicItem | undefined {
  const id = string(node.videoId);
  const title = textOf(node.title);
  if (!id || !title) return undefined;
  return {
    kind: 'song',
    id,
    title,
    lines: partsOf(node.longBylineText).slice(0, 1),
    picture: pictureOf(node.thumbnail),
    length: textOf(node.lengthText) || undefined,
    ...madeAs(node.navigationEndpoint),
    ...linksOf(node.longBylineText),
  };
}

const HEADERS = [
  'musicResponsiveHeaderRenderer',
  'musicDetailHeaderRenderer',
  'musicImmersiveHeaderRenderer',
  'musicVisualHeaderRenderer',
  'musicHeaderRenderer',
];
const SHELVES = [
  'musicCarouselShelfRenderer',
  'musicShelfRenderer',
  'musicPlaylistShelfRenderer',
  'gridRenderer',
  'musicCardShelfRenderer',
];
/** Menus and buttons repeat what they belong to; a counterpart is its video. */
const SKIPPED = new Set([
  'menu',
  'overlay',
  'thumbnailOverlay',
  'counterpart',
  'buttons',
  'navigationEndpoint',
  'moreContentButton',
]);

function shelfTitle(node: Json): string | undefined {
  const header = at(node, 'header');
  return (
    textOf(at(header, 'musicCarouselShelfBasicHeaderRenderer', 'title')) ||
    textOf(at(header, 'gridHeaderRenderer', 'title')) ||
    textOf(at(header, 'musicCardShelfHeaderBasicRenderer', 'title')) ||
    // A card's own title is what it opens.
    ('contents' in node && !node.onTap ? textOf(node.title) : '') ||
    undefined
  );
}

/** The whole of a row, where its title or its button opens that. */
function allOf(node: Json): MusicRow['all'] {
  const header = at(node, 'header', 'musicCarouselShelfBasicHeaderRenderer');
  const browse = [
    at(header, 'title', 'runs', 0, 'navigationEndpoint'),
    at(header, 'moreContentButton', 'buttonRenderer', 'navigationEndpoint'),
    at(node, 'title', 'runs', 0, 'navigationEndpoint'),
    at(node, 'bottomEndpoint'),
  ]
    .map((endpoint) => at(endpoint, 'browseEndpoint'))
    .find((found) => at(found, 'browseId'));
  const id = string(at(browse, 'browseId'));
  // An artist's songs, albums and singles; the rest have no page here.
  return id && /^(VL|MPAD)/.test(id)
    ? { id, params: string(at(browse, 'params')) }
    : undefined;
}

/** A colour as a number, the way Android has them. */
const colourOf = (value: unknown) =>
  typeof value === 'number'
    ? `#${(value & 0xffffff).toString(16).padStart(6, '0')}`
    : undefined;

/** An album's songs as a playlist, which is what its library keeps. */
function songsListIn(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    for (const each of value) {
      const found = songsListIn(each);
      if (found) return found;
    }
    return undefined;
  }
  if (!isObject(value)) return undefined;
  const id = string(value.playlistId);
  return id?.startsWith('OLAK5uy') ? id : songsListIn(Object.values(value));
}

/** What is searched for most that starts as what is typed. */
export function parseMusicSuggestions(answer: unknown): string[] {
  return everyOf(answer, 'searchSuggestionRenderer')
    .map((each) => textOf(each.suggestion))
    .filter(Boolean);
}

export function parseMusic(answer: unknown): MusicList {
  const page: MusicList = { rows: [] };
  let artist = '';
  const push = (row: MusicRow, item: MusicItem) => {
    if (!row.items.length) page.rows.push(row);
    row.items.push(item);
  };
  const add = (row: MusicRow, item: MusicItem | undefined) => {
    if (item && !row.items.some((i) => i.id === item.id)) push(row, item);
  };
  const header = (node: Json) => {
    if (page.title) return;
    page.title = textOf(node.title) || undefined;
    page.about =
      [
        // A link to whom it is by stands on its own.
        linksOf(node.straplineTextOne).by ? '' : textOf(node.straplineTextOne),
        textOf(node.subtitle),
        textOf(node.secondSubtitle),
        textOf(node.monthlyListenerCount),
        node.monthlyListenerCount
          ? ''
          : textOf(
              at(
                node,
                'subscriptionButton',
                'subscribeButtonRenderer',
                'longSubscriberCountText'
              )
            ),
      ]
        .filter(Boolean)
        .join(' • ') || undefined;
    page.picture = picture(node.thumbnail);
    page.channel = string(
      at(node, 'subscriptionButton', 'subscribeButtonRenderer', 'channelId')
    );
    artist = textOf(node.straplineTextOne);
    page.by = linksOf(node.straplineTextOne).by;
    page.words =
      textOf(node.description) ||
      textOf(
        at(node, 'description', 'musicDescriptionShelfRenderer', 'description')
      ) ||
      undefined;
    const radio = at(
      node,
      'startRadioButton',
      'buttonRenderer',
      'navigationEndpoint'
    );
    page.radio =
      string(at(radio, 'watchPlaylistEndpoint', 'playlistId')) ??
      string(at(radio, 'watchEndpoint', 'playlistId'));
  };
  const walk = (value: unknown, row: MusicRow): void => {
    if (Array.isArray(value)) {
      for (const each of value) walk(each, row);
      return;
    }
    if (!isObject(value)) return;
    for (const [key, node] of Object.entries(value)) {
      if (SKIPPED.has(key) || !node || typeof node !== 'object') continue;
      if (!isObject(node)) walk(node, row);
      else if (HEADERS.includes(key)) header(node);
      else if (key === 'musicTwoRowItemRenderer') add(row, cardOf(node));
      else if (key === 'musicResponsiveListItemRenderer') add(row, rowOf(node));
      else if (key === 'playlistPanelVideoRenderer') add(row, panelOf(node));
      else if (key === 'chipCloudChipRenderer') {
        const title = textOf(node.text);
        const params = string(
          at(node, 'navigationEndpoint', 'browseEndpoint', 'params')
        );
        if (title && params) (page.chips ??= []).push({ title, params });
      } else if (key === 'musicNavigationButtonRenderer') {
        const opened = opens(node.clickCommand);
        const title = textOf(node.buttonText);
        const colour = colourOf(at(node, 'solid', 'leftStripeColor'));
        if (opened && title) {
          // The same page for each, but for what it is asked with.
          if (!row.items.some((i) => i.params === opened.params))
            push(row, { ...opened, title, lines: [], colour });
        }
      } else if (key === 'musicDescriptionShelfRenderer')
        page.words ??= textOf(node.description) || undefined;
      else if (SHELVES.includes(key)) {
        const all = allOf(node);
        const shelf: MusicRow = {
          title: shelfTitle(node),
          ...(all && { all }),
          items: [],
        };
        if (key === 'musicCardShelfRenderer') {
          const opened =
            opens(node.onTap) ??
            opens(at(node, 'title', 'runs', 0, 'navigationEndpoint'));
          if (opened)
            add(shelf, {
              ...opened,
              title: textOf(node.title),
              lines: partsOf(node.subtitle).slice(1, 2),
              picture: picture(node.thumbnail),
            });
        }
        walk(node, shelf);
        // An album or playlist carries on in its shelf.
        page.more ??= moreOf(node);
      } else if (key === 'continuationItemRenderer')
        page.more ??= string(
          at(node, 'continuationEndpoint', 'continuationCommand', 'token')
        );
      else {
        walk(node, row);
        if (/^(sectionList|music\w*Shelf|playlistPanel)/.test(key))
          page.more ??= moreOf(node);
      }
    }
  };
  walk(answer, { items: [] });
  // An album's songs leave its cover and artist to its header.
  for (const item of page.rows.flatMap((row) => row.items)) {
    if (item.kind !== 'song') continue;
    item.picture ??= page.picture;
    item.by ??= page.by;
    if (artist && !item.lines.length) item.lines = [artist];
  }
  if (!page.rows.length) page.unread = namesIn(answer);
  page.songsList = songsListIn(answer);
  return page;
}

/** The library, which comes as YouTube's lists for TVs do. */
export function musicFrom(page: TubePage): MusicList {
  return {
    rows: page.rows.map((row) => ({
      title: row.title,
      items: row.items.map(
        ({ kind, id, title, lines, picture, length, set }) => ({
          kind:
            kind === 'video'
              ? 'song'
              : kind === 'channel'
                ? 'artist'
                : id.startsWith('MPREb')
                  ? 'album'
                  : 'playlist',
          id,
          title,
          // Who it is by; the rest is YouTube's count of views.
          lines: kind === 'video' ? lines.slice(0, 1) : lines,
          picture,
          length,
          ...(set && { set }),
        })
      ),
    })),
    more: page.more ?? page.rows.findLast((row) => row.more)?.more,
    unread: page.unread,
  };
}

/** Songs before the rows that hold nothing but clips. */
export function songsFirst(rows: MusicRow[]): MusicRow[] {
  const clips = (row: MusicRow) => row.items.every((item) => item.video);
  return [...rows.filter((row) => !clips(row)), ...rows.filter(clips)];
}

/**
 * A song beside the clip made for it, as YouTube Music itself keeps them
 * together, whichever of the two was asked for.
 */
export function pairOf(
  answer: unknown,
  id: string
): { song?: MusicItem; clip?: string } {
  let found: MusicItem[] = [];
  const walk = (value: unknown): void => {
    if (found.length || !value || typeof value !== 'object') return;
    for (const [key, node] of Object.entries(value)) {
      if (key === 'playlistPanelVideoWrapperRenderer') {
        const both = [
          at(node, 'primaryRenderer', 'playlistPanelVideoRenderer'),
          at(
            node,
            'counterpart',
            0,
            'counterpartRenderer',
            'playlistPanelVideoRenderer'
          ),
        ].flatMap((panel) => (isObject(panel) ? (panelOf(panel) ?? []) : []));
        if (both.some((item) => item.id === id)) found = both;
      } else if (key === 'playlistPanelVideoRenderer' && isObject(node)) {
        const alone = panelOf(node);
        if (alone?.id === id) found = [alone];
      } else walk(node);
    }
  };
  walk(answer);
  return {
    song: found.find((item) => item.released),
    clip: found.find((item) => item.video)?.id,
  };
}

/** A page that comes with playing a song: its words, or what is related. */
function pageBeside(answer: unknown, start: string): string | undefined {
  let found: string | undefined;
  const walk = (value: unknown): void => {
    if (found || !value || typeof value !== 'object') return;
    for (const [key, node] of Object.entries(value)) {
      if (key === 'browseId' && typeof node === 'string') {
        if (node.startsWith(start)) found = node;
      } else walk(node);
    }
  };
  walk(answer);
  return found;
}
/* eslint-disable lingui/no-unlocalized-strings -- YouTube's names for them */
export const lyricsPage = (answer: unknown) => pageBeside(answer, 'MPLY');
export const relatedPage = (answer: unknown) => pageBeside(answer, 'MPTR');
/* eslint-enable lingui/no-unlocalized-strings */

export function lyricsText(answer: unknown): string | undefined {
  let found: string | undefined;
  const walk = (value: unknown): void => {
    if (found || !value || typeof value !== 'object') return;
    for (const [key, node] of Object.entries(value))
      if (key === 'musicDescriptionShelfRenderer')
        found = textOf(at(node, 'description')) || undefined;
      else walk(node);
  };
  walk(answer);
  return found;
}
