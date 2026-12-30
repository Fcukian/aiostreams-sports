import pLimit from 'p-limit';
import type { Meta, MetaPreview, UserData } from '../db/schemas.js';
import type { AIOStreams } from '../main/index.js';
import { createLogger } from '../logging/logger.js';
import { IdMappingDataset } from '../metadata/id-mappings.js';
import { TVDBMetadata, type TVDBKind } from '../metadata/tvdb.js';
import { providerIdsFor } from './dto.js';
import { readEnrichment } from './enrichment.js';
import { tmdbFor } from './tmdb-titles.js';

const logger = createLogger('jellyfin');

const PAGES_AT_ONCE = 6;
/** Universes go on for ever, and each title's page is read. */
const MOST = 60;

interface TitleIds {
  imdb?: string;
  tmdb?: number;
  tvdb?: number;
}
interface Member extends TitleIds {
  kind: TVDBKind;
}

export interface Franchise {
  name: string;
  titles: MetaPreview[];
}

function tvdbFor(userData: UserData): TVDBMetadata | null {
  try {
    return new TVDBMetadata({ apiKey: userData.tvdbApiKey });
  } catch {
    return null;
  }
}

function withMapped(kind: TVDBKind, ids: TitleIds): TitleIds {
  const maps = IdMappingDataset.getInstance();
  const imdb =
    ids.imdb ??
    (ids.tvdb && maps.imdbIdFor(kind, 'tvdb', ids.tvdb)) ??
    (ids.tmdb && maps.imdbIdFor(kind, 'tmdb', ids.tmdb));
  if (!imdb) return ids;
  const known = maps.resolve(kind, { imdbId: imdb });
  return {
    imdb,
    tmdb: ids.tmdb ?? known.tmdbId,
    tvdb: ids.tvdb ?? known.tvdbId,
  };
}

/** Names the ids as the opened title's is, so a title is the same everywhere. */
export function idsLike(opened: string, ids: TitleIds): string[] {
  const named = {
    tt: ids.imdb,
    'tmdb:': ids.tmdb && `tmdb:${ids.tmdb}`,
    'tvdb:': ids.tvdb && `tvdb:${ids.tvdb}`,
  };
  return Object.entries(named)
    .sort(([a], [b]) => +opened.startsWith(b) - +opened.startsWith(a))
    .flatMap(([, id]) => (id ? [id] : []));
}

/** A title's page under the first of its ids that has one, with the user's own artwork. */
export async function titlePage(
  engine: AIOStreams,
  type: string,
  ids: string[]
): Promise<MetaPreview | null> {
  const styled = engine.aioMetadata()?.instanceId;
  for (const id of ids) {
    if (!engine.canGetMeta(type, id)) continue;
    const page =
      (styled && (await engine.getMeta(type, id, styled)).data) ||
      (await engine.getMeta(type, id)).data;
    if (page?.name)
      return { ...page, id, type, videos: undefined } as MetaPreview;
  }
  return null;
}

const sameTitle = (a: Member, b: Member) =>
  a.kind === b.kind &&
  ((!!a.imdb && a.imdb === b.imdb) ||
    (!!a.tmdb && a.tmdb === b.tmdb) ||
    (!!a.tvdb && a.tvdb === b.tvdb));

const dateOf = (meta: MetaPreview) => {
  const released = Date.parse(String(meta.released ?? ''));
  if (!Number.isNaN(released)) return released;
  const year = /\d{4}/.exec(String(meta.releaseInfo ?? ''))?.[0];
  return year ? Date.parse(year) : Infinity;
};

/**
 * The franchise a film or show is part of, in the order it came out:
 * TheTVDB's, which has films and shows alike, with any film more that TMDB
 * puts in the same series. Null where neither has one or can be asked.
 */
export async function franchiseOf(
  engine: AIOStreams,
  userData: UserData,
  opened: { id: string; type: string; kind: TVDBKind },
  meta: Meta | null
): Promise<Franchise | null> {
  const tvdb = tvdbFor(userData);
  const tmdb = opened.kind === 'movie' ? tmdbFor(userData) : null;
  if (!tvdb && !tmdb) return null;
  const failed = (source: string) => (error: unknown) => {
    logger.debug(
      { source, id: opened.id, err: String(error) },
      'franchise not read'
    );
    return undefined;
  };

  const given = providerIdsFor(
    meta ?? opened,
    meta ? readEnrichment(meta) : undefined
  );
  const self: Member = {
    kind: opened.kind,
    ...withMapped(opened.kind, {
      imdb: given.Imdb,
      tmdb: Number(given.Tmdb) || undefined,
      tvdb: Number(given.Tvdb) || undefined,
    }),
  };
  if (tvdb && !self.tvdb && self.imdb)
    self.tvdb = await tvdb
      .findTvdbId(self.kind, self.imdb)
      .catch(failed('tvdb'));

  if (tvdb && tmdb && self.tvdb && !self.tmdb)
    self.tmdb = (await tvdb.linksOf(self.kind, self.tvdb).catch(failed('tvdb')))
      ?.tmdbId;

  const [list, series] = await Promise.all([
    tvdb && self.tvdb
      ? tvdb.franchiseOf(self.kind, self.tvdb).catch(failed('tvdb'))
      : undefined,
    tmdb && self.tmdb
      ? tmdb.getCollectionOf(self.tmdb).catch(failed('tmdb'))
      : undefined,
  ]);

  const members: Member[] = [];
  const add = (member: Member) => {
    const isSelf = sameTitle(member, self);
    if (!members.some((m) => sameTitle(m, member)))
      members.push(isSelf ? self : member);
  };
  const pool = pLimit(PAGES_AT_ONCE);
  const listed = await Promise.all(
    (list?.titles ?? []).slice(0, MOST).map(({ kind, tvdbId }) =>
      pool(async (): Promise<Member> => {
        const ids = withMapped(kind, { tvdb: tvdbId });
        if (ids.imdb || !tvdb) return { kind, ...ids };
        const links = await tvdb.linksOf(kind, tvdbId).catch(failed('tvdb'));
        return {
          kind,
          ...withMapped(kind, {
            tvdb: tvdbId,
            imdb: links?.imdbId,
            tmdb: links?.tmdbId,
          }),
        };
      })
    )
  );
  listed.forEach(add);
  for (const id of series?.movies ?? [])
    add({ kind: 'movie', ...withMapped('movie', { tmdb: id }) });
  if (members.length < 2) return null;
  if (!members.includes(self)) members.push(self);

  const pages = await Promise.all(
    members
      .slice(0, MOST)
      .map((member) =>
        pool(() =>
          titlePage(
            engine,
            member === self ? opened.type : member.kind,
            member === self ? [opened.id] : idsLike(opened.id, member)
          )
        ).catch(failed('page'))
      )
  );
  const titles = pages
    .filter((page): page is MetaPreview => !!page)
    .sort((a, b) => dateOf(a) - dateOf(b) || 0);
  return titles.length > 1
    ? { name: list?.name || series?.name || '', titles }
    : null;
}
