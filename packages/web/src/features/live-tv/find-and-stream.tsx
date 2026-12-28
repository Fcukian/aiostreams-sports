import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BiSearchAlt } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { ContextMenuItem } from '@aiostreams/ui/context-menu';
import { Modal } from '@aiostreams/ui/modal';
import { CachedImage } from '@/components/cached-image';
import { posterUrl } from '@/lib/artwork/urls';
import { useSession } from '@/lib/jellyfin/session';
import { useEpisodesOf, useItemOptions, useKey } from '@/lib/jellyfin/queries';
import { settings } from '@/lib/settings';
import { createLive, useLive } from '@/lib/live-value';
import { itemPath, navigate, to, versionsPath } from '@/lib/paths';
import { toast } from '@/lib/toast';
import type { BaseItemDto, BaseItemDtoQueryResult } from '@/lib/jellyfin/types';
import { useVersionPicker } from '@/features/versions/version-picker';
import { endOf, startOf } from './live-tv';
import {
  pickEpisode,
  pickTitle,
  wantedOf,
  type Candidate,
  type Wanted,
} from './find-title';

interface Found extends Candidate {
  item: BaseItemDto;
}

/** Several titles it may be, for the user to pick between. */
interface Asking {
  programme: BaseItemDto;
  wanted: Wanted;
  found: Found[];
}

const asking = createLive<Asking | null>(null);

/** News and sport have nothing to find. */
export const findable = (programme: BaseItemDto | undefined) =>
  !!programme?.Name && !programme.IsNews && !programme.IsSports;

const wantedFor = (programme: BaseItemDto) =>
  wantedOf({
    title: programme.Name ?? '',
    overview: programme.Overview ?? undefined,
    season: programme.ParentIndexNumber ?? undefined,
    episode: programme.IndexNumber ?? undefined,
    movie: programme.IsMovie ?? undefined,
    minutes: (endOf(programme) - startOf(programme)) / 60_000,
  });

const foundOf = (item: BaseItemDto): Found => ({
  id: item.Id!,
  name: item.Name ?? '',
  movie: item.Type === 'Movie',
  year:
    item.ProductionYear ??
    (item.PremiereDate ? new Date(item.PremiereDate).getFullYear() : undefined),
  item,
});

/** Opens a title at its sources: a film, or the episode on, else the show. */
function useOpenFound() {
  const episodesOf = useEpisodesOf();
  const picker = useVersionPicker();
  return async (programme: BaseItemDto, wanted: Wanted, item: BaseItemDto) => {
    let target = item;
    if (item.Type === 'Series') {
      const episodes = await episodesOf(item.Id!).catch(() => []);
      const episode = pickEpisode(
        wanted,
        programme.Overview ?? undefined,
        episodes
      );
      if (!episode) {
        navigate(to.item(item.Id!));
        toast(t`Pick the episode`);
        return;
      }
      target = episode;
    }
    // With "play the first version" on, it starts by itself over its page.
    if (settings.playback.autoPlayFirst.read()) {
      navigate(itemPath(target));
      picker.play(target);
    } else navigate(versionsPath(target));
  };
}

/** Searches the user's own sources for a title. */
function useTitleSearch() {
  const { client, user } = useSession();
  const queries = useQueryClient();
  const key = useKey();
  return async (term: string) => {
    const found = await queries.fetchQuery({
      queryKey: [...key, 'find-title', term],
      queryFn: () =>
        client.get<BaseItemDtoQueryResult>('/Items', {
          userId: user.Id,
          SearchTerm: term,
          Recursive: true,
          IncludeItemTypes: 'Movie,Series',
          Limit: 40,
        }),
      staleTime: 10 * 60_000,
    });
    return (found.Items ?? []).map(foundOf);
  };
}

/** Moving through the guide asks for nothing until it rests. */
const REST_MS = 500;
const KEPT_MS = 6 * 60 * 60_000;

/** The film or show a programme surely is, once the guide rests on it. */
export function useTitleOf(
  programme: BaseItemDto | undefined
): BaseItemDto | undefined {
  const search = useTitleSearch();
  const itemOptions = useItemOptions();
  const queries = useQueryClient();
  const key = useKey();
  const id = findable(programme) ? programme?.Id : undefined;
  const [rested, setRested] = React.useState<string>();
  React.useEffect(() => {
    const timer = setTimeout(() => setRested(id ?? undefined), REST_MS);
    return () => clearTimeout(timer);
  }, [id]);
  const wanted = id && programme ? wantedFor(programme) : undefined;
  return (
    useQuery({
      // The same show on another day needn't be looked for again.
      queryKey: [...key, 'title-of', wanted?.name, wanted?.year, wanted?.movie],
      queryFn: async (): Promise<BaseItemDto | null> => {
        for (const reading of [wanted!.name, ...wanted!.others]) {
          const { sure } = pickTitle(wanted!, await search(reading), reading);
          if (!sure) continue;
          // Lists leave out what a title's own page has.
          return queries
            .fetchQuery(itemOptions(sure.item.Id!))
            .catch(() => sure.item);
        }
        return null;
      },
      enabled: !!wanted?.name && rested === id,
      staleTime: KEPT_MS,
      gcTime: KEPT_MS,
      retry: false,
    }).data ?? undefined
  );
}

/** Finds the film or show a programme is among the user's own sources. */
export function useFindAndStream() {
  const search = useTitleSearch();
  const open = useOpenFound();
  return async (programme: BaseItemDto) => {
    const wanted = wantedFor(programme);
    const name = wanted.name;
    const notice = toast.loading(t`Looking for ${name}`);
    try {
      for (const reading of [wanted.name, ...wanted.others]) {
        const { sure, maybe } = pickTitle(
          wanted,
          await search(reading),
          reading
        );
        if (sure) return await open(programme, wanted, sure.item);
        if (maybe.length) {
          asking.set({ programme, wanted, found: maybe });
          return;
        }
      }
      toast(t`Nothing found for ${name}`, {
        action: {
          label: t`Search`,
          onClick: () => navigate(to.search(name)),
        },
      });
    } catch {
      toast.error(t`Could not search for ${name}`);
    } finally {
      setTimeout(() => toast.dismiss(notice));
    }
  };
}

export function FindMenuEntry({ programme }: { programme: BaseItemDto }) {
  const find = useFindAndStream();
  if (!findable(programme)) return null;
  return (
    <ContextMenuItem
      data-name="find-and-stream"
      onSelect={() => void find(programme)}
    >
      <BiSearchAlt /> <Trans>Find and stream</Trans>
    </ContextMenuItem>
  );
}

export function FindButton({ programme }: { programme: BaseItemDto }) {
  const find = useFindAndStream();
  if (!findable(programme)) return null;
  return (
    <Button
      data-ui="find-and-stream"
      intent="gray-subtle"
      className="rounded-full"
      leftIcon={<BiSearchAlt />}
      onClick={() => void find(programme)}
    >
      <Trans>Find and stream</Trans>
    </Button>
  );
}

export function FindTitleDialog() {
  const { client } = useSession();
  const open = useOpenFound();
  const ask = useLive(asking);
  const last = React.useRef<Asking | null>(null);
  if (ask) last.current = ask;
  const shown = ask ?? last.current;
  return (
    <Modal
      data-ui="dialog"
      data-name="find-title"
      open={!!ask}
      onOpenChange={(next) => !next && asking.set(null)}
      title={t`Which one is it?`}
      description={shown?.programme.Name ?? undefined}
      contentClass="max-w-lg"
    >
      <div className="-mx-2 max-h-[55dvh] overflow-y-auto">
        {shown?.found.map(({ item, name, year, movie }, i) => {
          const poster = posterUrl(client, item, { maxWidth: 120 });
          return (
            <button
              key={item.Id}
              type="button"
              data-ui="find-choice"
              autoFocus={i === 0}
              onClick={() => {
                asking.set(null);
                void open(shown.programme, shown.wanted, item);
              }}
              className="flex w-full items-center gap-4 rounded-xl p-2 text-start transition-colors hover:bg-white/10 focus-visible:bg-white/10"
            >
              <span className="h-16 w-11 flex-none overflow-hidden rounded-md bg-white/5">
                {poster && (
                  <CachedImage
                    src={poster}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                )}
              </span>
              <span className="min-w-0">
                <span className="block truncate font-medium">{name}</span>
                <span className="block text-sm text-[--muted]">
                  {[movie ? t`Film` : t`Show`, year]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
