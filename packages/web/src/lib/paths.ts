import { openPage } from './page-open';
import type { ServerInfo } from './jellyfin/server-info';
import type { BaseItemDto } from './jellyfin/types';

/*
 * The app routes on the URL hash, like jellyfin-web, so it works under any
 * mount of the API.
 */

export const to = {
  home: '/',
  history: '/history',
  downloads: '/downloads',
  calendar: (month?: string) =>
    month ? `/calendar?month=${month}` : '/calendar',
  favourites: (kind?: string) =>
    kind ? `/favourites?kind=${kind}` : '/favourites',
  /** With `channel`, it opens with that channel picked up to move. */
  arrangeChannels: (group?: string, channel?: string) => {
    const params = new URLSearchParams();
    if (group) params.set('group', group);
    if (channel) params.set('channel', channel);
    const query = params.toString();
    return `/live/arrange${query ? `?${query}` : ''}`;
  },
  /** With `league`, on that league's table; with `game`, on that game's page. */
  sports: (view?: string, opts: { league?: string; game?: string } = {}) => {
    const params = new URLSearchParams();
    if (view) params.set('view', view);
    if (opts.league) params.set('league', opts.league);
    if (opts.game) params.set('game', opts.game);
    const query = params.toString();
    return `/sports${query ? `?${query}` : ''}`;
  },
  /** On one of its lists, a channel's or playlist's page, or a search. */
  youTube: (
    view?: string,
    opts: { list?: string; name?: string; search?: string } = {}
  ) => {
    const params = new URLSearchParams();
    if (view) params.set('view', view);
    if (opts.list) params.set('list', opts.list);
    if (opts.name) params.set('name', opts.name);
    if (opts.search) params.set('q', opts.search);
    const query = params.toString();
    return `/youtube${query ? `?${query}` : ''}`;
  },
  /** On one of its lists, an album's, playlist's or artist's page, or a search. */
  music: (
    view?: string,
    opts: { list?: string; params?: string; search?: string } = {}
  ) => {
    const params = new URLSearchParams();
    if (view) params.set('view', view);
    if (opts.list) params.set('list', opts.list);
    if (opts.params) params.set('params', opts.params);
    if (opts.search) params.set('q', opts.search);
    const query = params.toString();
    return `/music${query ? `?${query}` : ''}`;
  },
  /** Every franchise, one of them, or the road through it, at one of its stops. */
  roadMaps: (map?: string, opts: { road?: boolean; at?: string } = {}) => {
    const params = new URLSearchParams();
    if (map) params.set('map', map);
    if (opts.road) params.set('road', '1');
    if (opts.at) params.set('at', opts.at);
    const query = params.toString();
    return `/road-maps${query ? `?${query}` : ''}`;
  },
  live: (opts: { group?: string; view?: string } = {}) => {
    const params = new URLSearchParams();
    if (opts.group) params.set('group', opts.group);
    if (opts.view) params.set('view', opts.view);
    const query = params.toString();
    return `/live${query ? `?${query}` : ''}`;
  },
  /** `who` is a user id, or everyone's, whose settings to show instead of this device's. */
  settings: (tab?: string, who?: string) => {
    const params = new URLSearchParams();
    if (tab) params.set('tab', tab);
    if (who) params.set('for', who);
    const query = params.toString();
    return `/settings${query ? `?${query}` : ''}`;
  },
  search: (term?: string) =>
    term ? `/search?q=${encodeURIComponent(term)}` : '/search',
  discover: (
    viewId?: string,
    opts: { genre?: string; kind?: string; filter?: string; sort?: string } = {}
  ): string => {
    if (!viewId) return '/discover';
    const params = new URLSearchParams();
    if (opts.genre) params.set('genre', opts.genre);
    if (opts.kind) params.set('kind', opts.kind);
    if (opts.filter) params.set('filter', opts.filter);
    if (opts.sort) params.set('sort', opts.sort);
    const query = params.toString();
    return `/discover/${viewId}${query ? `?${query}` : ''}`;
  },
  item: (itemId: string) => `/item/${itemId}`,
  person: (personId: string) => `/person/${personId}`,
  /** With `playlist`, it plays on through that playlist. */
  play: (itemId: string, sourceId: string, startMs = 0, playlist?: string) =>
    `/play/${itemId}?source=${sourceId}${startMs ? `&start=${Math.round(startMs)}` : ''}${playlist ? `&playlist=${playlist}` : ''}`,
  trailer: (itemId: string, index = 0) =>
    `/play/trailer/${itemId}${index ? `?trailer=${index}` : ''}`,
  /** Several games at once, `game` picked to begin with. */
  multiview: (game?: string) =>
    `/play/multiview${game ? `?game=${encodeURIComponent(game)}` : ''}`,
  /** A pasted address, magnet or info hash, played outside any title. */
  link: (
    text: string,
    {
      name,
      startMs,
      request,
    }: { name?: string; startMs?: number; request?: string } = {}
  ) =>
    `/play/link?url=${encodeURIComponent(text)}${name ? `&name=${encodeURIComponent(name)}` : ''}${startMs ? `&start=${Math.round(startMs)}` : ''}${request ? `&request=${encodeURIComponent(request)}` : ''}`,
};

/** An episode has no page of its own; it opens its show at its season. */
export function itemPath(
  item: Pick<BaseItemDto, 'Id' | 'Type' | 'SeriesId' | 'SeasonId'>
): string {
  if (item.Type === 'Episode' && item.SeriesId) {
    const params = new URLSearchParams();
    if (item.SeasonId) params.set('season', item.SeasonId);
    if (item.Id) params.set('episode', item.Id);
    return `${to.item(item.SeriesId)}?${params}`;
  }
  return to.item(item.Id!);
}

/** The item's page, opening on its version list. */
export function versionsPath(
  item: Pick<BaseItemDto, 'Id' | 'Type' | 'SeriesId' | 'SeasonId'>,
  playlist?: string
): string {
  const path = itemPath(item);
  return `${path}${path.includes('?') ? '&' : '?'}pick=${item.Id}${playlist ? `&playlist=${playlist}` : ''}`;
}

export const href = (path: string) => `#${path}`;

/** The server's configuration page, when it has one. */
/** The server's own when it names one; the hosting server's page otherwise. */
export function configureUrl(base: string, info: ServerInfo): string | null {
  const url =
    info.configureUrl ?? (__STANDALONE__ ? null : '/stremio/configure');
  return url ? new URL(url, base).href : null;
}

interface NavigateOptions {
  replace?: boolean;
  keepScroll?: boolean;
  fromHero?: boolean;
  /** Slides in over this page, as a title does. */
  over?: boolean;
}

type Push = (path: string, opts: NavigateOptions) => void;
type Restart = (path: string) => Promise<void>;

let push: Push = (path) => {
  window.location.hash = path;
};

let restart: Restart = async (path) => {
  window.location.hash = path;
};

export function setNavigator(fn: Push, fresh: Restart): void {
  push = fn;
  restart = fresh;
}

/** Whether `path` names the page shown, whatever its query. */
export const isShown = (path: string) =>
  path.split('?')[0] === location.hash.slice(1).split('?')[0];

export function navigate(path: string, opts: NavigateOptions = {}) {
  const opensTitle =
    path.startsWith(to.item('')) &&
    !isShown(path) &&
    !opts.replace &&
    !opts.keepScroll;
  if (opensTitle || opts.over)
    openPage(() => push(path, opts), {
      fromHero: opts.fromHero,
      title: opensTitle,
    });
  else push(path, opts);
}

/** `path` as the history's first entry, so back can't reach the pages before it. */
export function startOver(path: string): Promise<void> {
  return restart(path);
}

/** Back where the user came from, or to `fallback` on a page opened directly. */
export function goBack(fallback: string): void {
  if (window.history.length > 1) window.history.back();
  else navigate(fallback, { replace: true });
}

/** As `goBack`, but to `fallback` where back would leave the app, as after a link from another site. */
export function goBackInApp(fallback: string): void {
  if ((window.history.state?.__TSR_index ?? 0) > 0) window.history.back();
  else navigate(fallback, { replace: true });
}
