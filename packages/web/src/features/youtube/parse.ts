/*
 * YouTube's answers to its app for TVs, read by the names of what they draw
 * rather than where that sits, as the wrapping changes often.
 */

export type Json = Record<string, unknown>;

export interface TubeItem {
  kind: 'video' | 'channel' | 'playlist';
  id: string;
  title: string;
  /** Such as the channel, then the views and age. */
  lines: string[];
  picture?: string;
  length?: string;
  live?: boolean;
  short?: boolean;
  /** Percent watched. */
  watched?: number;
  /** The channel it is from, where the card says. */
  by?: string;
  /** Its place in a playlist, which moving it there goes by. */
  set?: string;
  /** What its menu lets the account say of it, in YouTube's own words. */
  says?: { text: string; token: string }[];
}

export interface TubeRow {
  title?: string;
  items: TubeItem[];
  /** Asks for more of this row. */
  more?: string;
}

/** Another list within this one, such as one channel of the subscriptions. */
interface TubeTab {
  title: string;
  id: string;
  params?: string;
}

export interface TubePage {
  rows: TubeRow[];
  tabs: TubeTab[];
  /** Asks for more rows. */
  more?: string;
  /** What the answer was made of, where nothing in it could be read. */
  unread?: string;
}

export const isObject = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function at(value: unknown, ...path: (string | number)[]): unknown {
  let now = value;
  for (const key of path) {
    if (now === null || typeof now !== 'object') return undefined;
    now = (now as Record<string | number, unknown>)[key];
  }
  return now;
}

export const string = (value: unknown) =>
  typeof value === 'string' && value ? value : undefined;
export const list = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];

export function textOf(value: unknown): string {
  return (
    string(value) ??
    string(at(value, 'simpleText')) ??
    list(at(value, 'runs'))
      .map((run) => string(at(run, 'text')) ?? '')
      .join('')
  );
}

/** The smallest picture that fills a card on a TV. */
export function pictureOf(value: unknown): string | undefined {
  const all = list(at(value, 'thumbnails'));
  const fits = all.find((t) => Number(at(t, 'width')) >= 400) ?? all.at(-1);
  const url = string(at(fits, 'url'));
  return url?.startsWith('//') ? `https:${url}` : url;
}

function overlaysOf(value: unknown) {
  const found: Pick<TubeItem, 'length' | 'live' | 'short' | 'watched'> = {};
  for (const overlay of list(value)) {
    const status = at(overlay, 'thumbnailOverlayTimeStatusRenderer');
    if (status) {
      const style = at(status, 'style');
      if (style === 'LIVE') found.live = true;
      else if (style === 'SHORTS') found.short = true;
      else found.length = textOf(at(status, 'text')) || undefined;
    }
    const watched = at(
      overlay,
      'thumbnailOverlayResumePlaybackRenderer',
      'percentDurationWatched'
    );
    if (typeof watched === 'number') found.watched = watched;
  }
  return found;
}

/** What pressing it opens. */
function opens(command: unknown): Pick<TubeItem, 'kind' | 'id'> | undefined {
  const video =
    string(at(command, 'watchEndpoint', 'videoId')) ??
    string(at(command, 'reelWatchEndpoint', 'videoId'));
  if (video) return { kind: 'video', id: video };
  const playlist = string(at(command, 'watchPlaylistEndpoint', 'playlistId'));
  if (playlist) return { kind: 'playlist', id: `VL${playlist}` };
  const browse = string(at(command, 'browseEndpoint', 'browseId'));
  if (browse?.startsWith('UC')) return { kind: 'channel', id: browse };
  // An album, which is a playlist of its songs.
  if (browse?.startsWith('VL') || browse?.startsWith('MPREb'))
    return { kind: 'playlist', id: browse };
  return undefined;
}

/** Each line of a menu that tells YouTube something, such as not interested. */
function saysIn(value: unknown): { text: string; token: string }[] {
  const found: { text: string; token: string }[] = [];
  const walk = (value: unknown, text: string): void => {
    if (Array.isArray(value)) return value.forEach((each) => walk(each, text));
    if (!isObject(value)) return;
    const token = string(value.feedbackToken);
    if (token) {
      // Under it is what takes it back.
      if (text) found.push({ text, token });
      return;
    }
    const words =
      textOf(value.text) ||
      textOf(value.title) ||
      string(at(value.title, 'content')) ||
      text;
    Object.values(value).forEach((inner) => walk(inner, words));
  };
  walk(value, '');
  return found;
}

/** Named by whatever takes it off its playlist. */
function setIn(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    for (const each of value) {
      const found = setIn(each);
      if (found) return found;
    }
    return undefined;
  }
  if (!isObject(value)) return undefined;
  return (
    string(value.setVideoId) ??
    string(value.playlistSetVideoId) ??
    setIn(Object.values(value))
  );
}

const sayings = (menu: unknown) => {
  const says = saysIn(menu);
  return says.length ? { says } : {};
};

function tileOf(tile: Json): TubeItem | undefined {
  const opened = opens(tile.onSelectCommand);
  const meta = at(tile, 'metadata', 'tileMetadataRenderer');
  const header = at(tile, 'header', 'tileHeaderRenderer');
  // A song in a list of them.
  const track = at(tile, 'header', 'trackTileHeaderRenderer');
  const title = textOf(at(meta, 'title')) || textOf(at(track, 'title'));
  if (!opened || !title) return undefined;
  const lines = list(at(meta, 'lines'))
    .map((line) =>
      list(at(line, 'lineRenderer', 'items'))
        .map((item) => textOf(at(item, 'lineItemRenderer', 'text')))
        .filter(Boolean)
        .join(' ')
        .trim()
    )
    .filter(Boolean);
  return {
    ...opened,
    title,
    lines,
    picture: pictureOf(at(header, 'thumbnail') ?? at(track, 'thumbnail')),
    length: textOf(at(track, 'duration')) || undefined,
    ...overlaysOf(at(header, 'thumbnailOverlays')),
    ...(tile.style === 'TILE_STYLE_YTLR_SHORTS' && { short: true }),
    ...(opened.kind === 'video' && {
      by: channelIn([tile.onLongPressCommand, tile.metadata]),
      set: setIn(tile),
      ...sayings(tile.onLongPressCommand),
    }),
  };
}

/** The shapes older lists still come in. */
function videoOf(video: Json): TubeItem | undefined {
  const id = string(video.videoId);
  const title = textOf(video.title) || textOf(video.headline);
  if (!id || !title) return undefined;
  const about = [video.shortViewCountText, video.publishedTimeText]
    .map(textOf)
    .filter(Boolean)
    .join(' · ');
  return {
    kind: 'video',
    id,
    title,
    lines: [
      textOf(video.shortBylineText) || textOf(video.longBylineText),
      about,
    ].filter(Boolean),
    picture: pictureOf(video.thumbnail),
    length: textOf(video.lengthText) || undefined,
    ...overlaysOf(video.thumbnailOverlays),
  };
}

/** What YouTube's newer lists are made of, on TVs and the website alike. */
function lockupOf(lockup: Json): TubeItem | undefined {
  const id = string(lockup.contentId);
  const meta = at(lockup, 'metadata', 'lockupMetadataViewModel');
  const title = string(at(meta, 'title', 'content'));
  const type = string(lockup.contentType)?.replace('LOCKUP_CONTENT_TYPE_', '');
  if (!id || !title || !type) return undefined;
  const opened = opens(
    at(lockup, 'rendererContext', 'commandContext', 'onTap', 'innertubeCommand')
  );
  // What it is, before what a press does: on the website a playlist's plays it.
  const kind =
    type === 'VIDEO' || type === 'SHORT'
      ? 'video'
      : type === 'CHANNEL'
        ? 'channel'
        : /PLAYLIST|COURSE|ALBUM|PODCAST/.test(type)
          ? 'playlist'
          : opened?.kind;
  if (!kind) return undefined;
  const image = at(lockup, 'contentImage');
  const picture =
    at(image, 'thumbnailViewModel') ??
    at(
      image,
      'collectionThumbnailViewModel',
      'primaryThumbnail',
      'thumbnailViewModel'
    );
  const face =
    at(image, 'decoratedAvatarViewModel', 'avatar', 'avatarViewModel') ??
    at(image, 'avatarViewModel');
  const marks = badgesOf(at(picture, 'overlays'));
  const texts = marks
    .map((mark) => textOf(at(mark, 'text')))
    .filter((text): text is string => !!text);
  const watched = list(at(picture, 'overlays'))
    .flatMap((overlay) => (isObject(overlay) ? Object.values(overlay) : []))
    .map((o) =>
      at(
        o,
        'progressBar',
        'thumbnailOverlayProgressBarViewModel',
        'startPercent'
      )
    )
    .find((percent) => typeof percent === 'number') as number | undefined;
  const by = channelIn(lockup);
  return {
    kind,
    id:
      opened?.kind === kind ? opened.id : kind === 'playlist' ? `VL${id}` : id,
    title,
    lines: linesOf(
      at(meta, 'metadata', 'contentMetadataViewModel', 'metadataRows')
    ),
    picture: pictureOf({
      thumbnails: at(picture ?? face, 'image', 'sources'),
    }),
    length:
      kind === 'video'
        ? texts.find((text) => /^[\d:.]+$/.test(text))
        : texts.find((text) => /\d/.test(text)),
    ...(marks.some((mark) => /LIVE/.test(String(at(mark, 'badgeStyle')))) && {
      live: true,
    }),
    ...(type === 'SHORT' && { short: true }),
    ...(watched && { watched }),
    ...(by && kind !== 'channel' && { by }),
    ...(kind === 'video' &&
      sayings(at(lockup, 'rendererContext', 'commandContext', 'onLongPress'))),
  };
}

const badgesOf = (overlays: unknown) =>
  list(overlays)
    .flatMap((overlay) =>
      (isObject(overlay) ? Object.values(overlay) : []).flatMap((o) => [
        ...list(at(o, 'thumbnailBadges')),
        ...list(at(o, 'badges')),
      ])
    )
    .map((badge) => at(badge, 'thumbnailBadgeViewModel'));

/** The channel first, then its views and age, as cards have always had them. */
function linesOf(rows: unknown): string[] {
  const all = list(rows)
    .map((row) =>
      list(at(row, 'metadataParts'))
        // Words that only open the playlist, as the card itself does.
        .filter(
          (part) =>
            !string(
              at(
                part,
                'text',
                'commandRuns',
                0,
                'onTap',
                'innertubeCommand',
                'browseEndpoint',
                'browseId'
              )
            )?.startsWith('VL')
        )
        .map((part) => {
          const text = string(at(part, 'text', 'content'))?.trim();
          // Its views are only a number beside a play sign.
          return text &&
            /^PLAY/.test(String(at(part, 'leadingIcon', 'name'))) &&
            /^[\d.,]+\s?\S*$/.test(text)
            ? `${text} views`
            : text;
        })
        .filter((text): text is string => !!text)
    )
    .filter((parts) => parts.length);
  // A TV has it all in one.
  if (all.length === 1 && all[0].length > 1)
    return [all[0][0], all[0].slice(1).join(' · ')];
  return all.map((parts) => parts.join(' · '));
}

/** The channel a card names, or its menu goes to. */
function channelIn(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    for (const each of value) {
      const found = channelIn(each);
      if (found) return found;
    }
    return undefined;
  }
  if (!isObject(value)) return undefined;
  const id = string(at(value, 'browseEndpoint', 'browseId'));
  return id?.startsWith('UC') ? id : channelIn(Object.values(value));
}

/** A Short, as the website lists a channel's. */
function shortOf(short: Json): TubeItem | undefined {
  const id = string(
    at(short, 'onTap', 'innertubeCommand', 'reelWatchEndpoint', 'videoId')
  );
  const title = string(at(short, 'overlayMetadata', 'primaryText', 'content'));
  if (!id || !title) return undefined;
  return {
    kind: 'video',
    id,
    title,
    lines: linesOf([at(short, 'overlayMetadata', 'secondRow')]),
    picture: pictureOf({
      thumbnails: at(
        short,
        'thumbnailViewModel',
        'thumbnailViewModel',
        'image',
        'sources'
      ),
    }),
    short: true,
  };
}

/** A channel, as the website's search has it. */
function channelOf(channel: Json): TubeItem | undefined {
  const id = string(channel.channelId);
  const title = textOf(channel.title);
  if (!id || !title) return undefined;
  return {
    kind: 'channel',
    id,
    title,
    lines: [textOf(channel.videoCountText)].filter(Boolean),
    picture: pictureOf(channel.thumbnail),
  };
}

const VIDEOS = [
  'videoRenderer',
  'gridVideoRenderer',
  'compactVideoRenderer',
  'playlistVideoRenderer',
  'reelItemRenderer',
];
/** Lists that carry on with their own token. */
const LISTS = [
  'horizontalListRenderer',
  'verticalListRenderer',
  'gridRenderer',
  'playlistVideoListRenderer',
  'horizontalListContinuation',
  'verticalListContinuation',
  'gridContinuation',
  'playlistVideoListContinuation',
];
const PAGES = [
  'sectionListRenderer',
  'sectionListContinuation',
  'tvSurfaceContentRenderer',
  'tvSurfaceContentContinuation',
];
/** Adverts, and commands and menus that repeat what they belong to. */
const SKIPPED = new Set([
  'adSlotRenderer',
  'promotedVideoRenderer',
  'onSelectCommand',
  'onLongPressCommand',
  'menu',
]);

export function moreOf(value: unknown): string | undefined {
  for (const next of list(at(value, 'continuations'))) {
    const token = string(at(next, 'nextContinuationData', 'continuation'));
    if (token) return token;
  }
  return undefined;
}

/** The names of what an answer draws, and nothing of what it says. */
export function namesIn(answer: unknown): string | undefined {
  const names = new Set<string>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (isObject(value))
      for (const [key, inner] of Object.entries(value)) {
        if (/(Renderer|Model|Continuation)$/.test(key)) names.add(key);
        walk(inner);
      }
  };
  walk(answer);
  return names.size ? [...names].slice(0, 12).join(', ') : undefined;
}

export function parsePage(answer: unknown): TubePage {
  const page: TubePage = { rows: [], tabs: [] };
  const newRow = (title?: string): TubeRow => ({
    ...(title && { title }),
    items: [],
  });
  const add = (row: TubeRow, item: TubeItem | undefined) => {
    if (!item || row.items.some((i) => i.id === item.id)) return;
    if (!row.items.length) page.rows.push(row);
    row.items.push(item);
  };
  const walk = (value: unknown, row: TubeRow): void => {
    if (Array.isArray(value)) {
      for (const each of value) walk(each, row);
      return;
    }
    if (!isObject(value)) return;
    for (const [key, node] of Object.entries(value)) {
      if (SKIPPED.has(key) || !node || typeof node !== 'object') continue;
      if (!isObject(node)) walk(node, row);
      else if (key === 'tileRenderer') add(row, tileOf(node));
      else if (VIDEOS.includes(key)) add(row, videoOf(node));
      else if (key === 'lockupViewModel') add(row, lockupOf(node));
      else if (key === 'shortsLockupViewModel') add(row, shortOf(node));
      else if (key === 'channelRenderer') add(row, channelOf(node));
      else if (key === 'shelfRenderer') {
        const header = at(node, 'headerRenderer', 'shelfHeaderRenderer');
        const title =
          textOf(at(header, 'title')) ||
          textOf(at(header, 'avatarLockup', 'avatarLockupRenderer', 'title')) ||
          textOf(node.title);
        walk(node.content, newRow(title));
      } else if (key === 'tabRenderer') {
        const endpoint = at(node, 'endpoint', 'browseEndpoint');
        const id = string(at(endpoint, 'browseId'));
        const title = textOf(node.title);
        if (id && title)
          page.tabs.push({
            title,
            id,
            params: string(at(endpoint, 'params')),
          });
        walk(node.content, newRow());
      } else if (LISTS.includes(key)) {
        walk(node, row);
        row.more ??= moreOf(node);
      } else if (PAGES.includes(key)) {
        walk(node, row);
        page.more ??= moreOf(node);
      } else if (key === 'continuationItemRenderer')
        page.more ??= string(
          at(node, 'continuationEndpoint', 'continuationCommand', 'token')
        );
      else walk(node, row);
    }
  };
  walk(answer, newRow());
  if (!page.rows.length && !page.tabs.length) page.unread = namesIn(answer);
  return page;
}

/**
 * What YouTube plays after a video, best first: the one it moves on to itself,
 * then the others it suggests.
 */
export function parseNext(answer: unknown): TubeItem[] {
  const watch = at(answer, 'contents', 'singleColumnWatchNextResults');
  const others = parsePage(at(watch, 'pivot'))
    .rows.flatMap((row) => row.items)
    .filter((item) => item.kind === 'video' && !item.short && !item.live);
  const sets = list(at(watch, 'autoplay', 'autoplay', 'sets')).length
    ? list(at(watch, 'autoplay', 'autoplay', 'sets'))
    : list(at(watch, 'autoplay', 'sets'));
  const set = sets.find((s) => at(s, 'mode') === 'NORMAL') ?? sets[0];
  const id = [
    at(set, 'autoplayVideoRenderer', 'autonavEndpointRenderer'),
    at(set, 'autoplayVideoRenderer', 'autoplayEndpointRenderer'),
    at(set, 'nextVideoRenderer', 'maybeHistoryEndpointRenderer'),
  ]
    .map((to) => string(at(to, 'endpoint', 'watchEndpoint', 'videoId')))
    .find(Boolean);
  if (!id) return others;
  const preview = at(
    set,
    'nextVideoRenderer',
    'maybeHistoryEndpointRenderer',
    'item',
    'previewButtonRenderer'
  );
  const first: TubeItem = others.find((item) => item.id === id) ?? {
    kind: 'video',
    id,
    title: textOf(at(preview, 'title')),
    lines: [textOf(at(preview, 'byline'))].filter(Boolean),
    picture: pictureOf(at(preview, 'thumbnail')),
  };
  return [first, ...others.filter((item) => item.id !== id)];
}

/** The videos the website has beside one, in its order. */
export function parseRelated(answer: unknown): TubeItem[] {
  const found = new Map<string, TubeItem>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!isObject(value)) return;
    for (const [key, node] of Object.entries(value)) {
      if (SKIPPED.has(key)) continue;
      const item = !isObject(node)
        ? undefined
        : key === 'lockupViewModel'
          ? lockupOf(node)
          : key === 'compactVideoRenderer'
            ? videoOf(node)
            : undefined;
      if (!item) walk(node);
      else if (
        item.kind === 'video' &&
        !item.live &&
        !item.short &&
        !found.has(item.id)
      )
        found.set(item.id, item);
    }
  };
  walk(at(answer, 'contents', 'twoColumnWatchNextResults', 'secondaryResults'));
  return [...found.values()];
}

/** Every place `key` names something in an answer, outermost first. */
export function allOf(value: unknown, key: string): Json[] {
  const found: Json[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (isObject(value))
      for (const [name, inner] of Object.entries(value)) {
        if (name === key && isObject(inner)) found.push(inner);
        else walk(inner);
      }
  };
  walk(value);
  return found;
}

/** Whose a video is, how often it was watched and when it was posted. */
export function parseAbout(answer: unknown): string[] {
  const results = at(answer, 'contents', 'singleColumnWatchNextResults');
  const [about] = allOf(at(results, 'results'), 'videoMetadataRenderer');
  if (!about) return [];
  const views = at(about, 'viewCount', 'videoViewCountRenderer');
  const channel = textOf(at(about, 'owner', 'videoOwnerRenderer', 'title'));
  const posted = textOf(about.publishedTimeText) || textOf(about.dateText);
  // Without both, what its card said is as good.
  if (!channel || !posted) return [];
  return [
    channel,
    textOf(at(views, 'shortViewCount')) || textOf(at(views, 'viewCount')),
    posted,
  ].filter(Boolean);
}

export type Rating = 'like' | 'dislike' | 'none';

export interface TubeChannel {
  id: string;
  name: string;
  picture?: string;
  /** Such as how many subscribe. */
  about?: string;
  subscribed?: boolean;
}

/** What a video's own page says of it, beside what to watch next. */
export interface TubeWatch {
  channel?: TubeChannel;
  rating: Rating;
  /** How many like it, as YouTube writes it. */
  likes?: string;
  description?: string;
  chapters: { title: string; startMs: number }[];
}

/** Whether the account subscribes to `channel`, where the answer says. */
export const subscribedIn = (
  answer: unknown,
  channel: string
): boolean | undefined => {
  const button = allOf(answer, 'subscribeButtonRenderer').find(
    (b) => b.channelId === channel
  );
  return typeof button?.subscribed === 'boolean'
    ? button.subscribed
    : undefined;
};

export function parseWatch(answer: unknown): TubeWatch {
  const results = at(answer, 'contents', 'singleColumnWatchNextResults');
  const [owner] = allOf(at(results, 'results'), 'videoOwnerRenderer');
  const id = string(
    at(owner, 'navigationEndpoint', 'browseEndpoint', 'browseId')
  );
  const name = textOf(owner?.title);
  const [likes] = allOf(answer, 'likeButtonRenderer').filter((button) =>
    at(button, 'target', 'videoId')
  );
  const [written] = allOf(answer, 'expandableVideoDescriptionBodyRenderer');
  const marked = allOf(at(answer, 'frameworkUpdates'), 'macroMarkersListEntity')
    .map((entity) => at(entity, 'markersList'))
    .find((marks) => at(marks, 'markerType') === 'MARKER_TYPE_CHAPTERS');
  const chapters = list(at(marked, 'markers')).map((mark) => ({
    title: textOf(at(mark, 'title')),
    startMs: Number(at(mark, 'startMillis')),
  }));
  const status = likes?.likeStatus;
  return {
    channel:
      id && name
        ? {
            id,
            name,
            picture: pictureOf(owner?.thumbnail),
            about: textOf(owner?.subscriberCountText) || undefined,
            subscribed: subscribedIn(owner, id),
          }
        : undefined,
    rating:
      status === 'LIKE' ? 'like' : status === 'DISLIKE' ? 'dislike' : 'none',
    likes: textOf(likes?.likeCountText) || undefined,
    description:
      (
        textOf(written?.descriptionBodyText) ||
        string(at(written, 'attributedDescriptionBodyText', 'content')) ||
        ''
      ).trim() || undefined,
    chapters: chapters.filter((c) => c.title && Number.isFinite(c.startMs)),
  };
}

/** One of a channel's lists, such as its videos, or one way of ordering it. */
export interface TubePart {
  name: string;
  /** Asks for it. */
  ask: string;
}

export interface TubeChannelPage extends TubeChannel {
  banner?: string;
  parts: (TubePart & { kind: 'videos' | 'shorts' | 'live' | 'playlists' })[];
}

/** Every channel's lists are asked for by the same start. */
const PARTS = [
  ['videos', 'EgZ2aWRlb3P'],
  ['shorts', 'EgZzaG9ydH'],
  ['live', 'EgdzdHJlYW1'],
  ['playlists', 'EglwbGF5bGlzdH'],
] as const;

/** The head of a channel's page on the website. */
export function parseChannel(id: string, answer: unknown): TubeChannelPage {
  const [head] = allOf(at(answer, 'header'), 'pageHeaderViewModel');
  const about = at(answer, 'metadata', 'channelMetadataRenderer');
  const [banner] = allOf(head?.banner, 'imageBannerViewModel');
  const rows = list(
    at(head, 'metadata', 'contentMetadataViewModel', 'metadataRows')
  );
  return {
    id,
    name:
      string(at(about, 'title')) ??
      textOf(at(answer, 'header', 'pageHeaderRenderer', 'pageTitle')),
    picture: pictureOf(at(about, 'avatar')),
    about:
      rows
        .flatMap((row) => list(at(row, 'metadataParts')))
        .map((part) => string(at(part, 'text', 'content'))?.trim())
        .filter((text) => text && !text.startsWith('@'))
        .join(' · ') || undefined,
    banner: string(
      list(at(banner, 'image', 'sources')).length
        ? at(list(at(banner, 'image', 'sources')).at(-1), 'url')
        : undefined
    ),
    parts: allOf(at(answer, 'contents'), 'tabRenderer').flatMap((tab) => {
      const ask = string(at(tab, 'endpoint', 'browseEndpoint', 'params'));
      const kind = PARTS.find(([, start]) => ask?.startsWith(start))?.[0];
      return ask && kind ? [{ kind, ask, name: textOf(tab.title) }] : [];
    }),
  };
}

/** The orders a channel's list comes in, the first being how it came. */
export const parseOrders = (answer: unknown): TubePart[] => {
  const [bar] = allOf(at(answer, 'contents'), 'chipBarViewModel');
  return list(at(bar, 'chips')).flatMap((chip) => {
    const view = at(chip, 'chipViewModel');
    const ask = string(
      at(view, 'tapCommand', 'innertubeCommand', 'continuationCommand', 'token')
    );
    const name = string(at(view, 'text'));
    return ask && name ? [{ name, ask }] : [];
  });
};

/** The account's own playlists, and whether each has the video asked about. */
export const parseOwnPlaylists = (
  answer: unknown
): { id: string; title: string; has: boolean }[] =>
  allOf(answer, 'playlistAddToOptionRenderer').flatMap((option) => {
    const id = string(option.playlistId);
    const title = textOf(option.title);
    return id && title
      ? [{ id, title, has: option.containsSelectedVideos === 'ALL' }]
      : [];
  });

/** What is typed most from here, from YouTube's own list of it. */
export function parseSuggestions(body: string): string[] {
  try {
    return list(at(JSON.parse(body), 1))
      .map((each) => string(at(each, 0)))
      .filter((text): text is string => !!text);
  } catch {
    return [];
  }
}

/** Whose account it is, from the list of the account's channels. */
export function parseAccount(answer: unknown): {
  name?: string;
  picture?: string;
} {
  const found: Json[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (isObject(value))
      for (const [key, inner] of Object.entries(value)) {
        if (key === 'accountItem' && isObject(inner)) found.push(inner);
        else walk(inner);
      }
  };
  walk(answer);
  const account = found.find((a) => a.isSelected === true) ?? found[0];
  return {
    name: textOf(account?.accountName) || undefined,
    picture: pictureOf(account?.accountPhoto),
  };
}

/** Where the script that signs TVs in is, however the page adds it. */
const SCRIPTS = [
  /id="base-js"[^>]*?\ssrc="([^"]+)"/,
  /<script[^>]*?\ssrc="([^"]+)"[^>]*?\sid="base-js"/,
  // Pages for YouTube's own app add it as they run, its address before its name.
  /\.src\s*=\s*['"]([^'"]+)['"];\s*[$\w]+\.id\s*=\s*['"]base-js['"]/,
  /\.src\s*=\s*['"]([^'"]*m=base[^'"]*)['"]/,
];

/** Its path on youtube.com, from YouTube's page for TVs. */
export function signInScript(page: string): string | undefined {
  for (const script of SCRIPTS) {
    const found = script.exec(page)?.[1];
    if (!found) continue;
    const path = found
      .replace(/\\(?:x|u00)([0-9a-f]{2})/gi, (_, code: string) =>
        String.fromCharCode(parseInt(code, 16))
      )
      .replaceAll('\\/', '/')
      .replaceAll('&amp;', '&')
      .replace(/^(https?:)?\/\/www\.youtube\.com(?=\/)/, '');
    if (/^\/s\//.test(path)) return path;
  }
  return undefined;
}

/** What that script signs in as; the first is the one for TVs. */
export function signInClient(
  script: string
): { id: string; secret: string } | undefined {
  const found =
    /clientId:\s*"([-\w]+\.apps\.googleusercontent\.com)",\s*[$\w]+:\s*"([-\w]+)"/.exec(
      script
    );
  return found ? { id: found[1], secret: found[2] } : undefined;
}
