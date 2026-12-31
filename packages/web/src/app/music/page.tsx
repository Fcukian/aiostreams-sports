import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import {
  BiArrowBack,
  BiBroadcast,
  BiHistory,
  BiPlay,
  BiPlus,
  BiShuffle,
  BiSolidHeart,
  BiUserCircle,
} from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { Modal } from '@aiostreams/ui/modal';
import { Skeleton } from '@aiostreams/ui/skeleton';
import { TextInput } from '@aiostreams/ui/text-input';
import { cn } from '@aiostreams/ui/core/styling';
import { BarButton, FilterChip } from '@/components/filter-bar';
import { ListEnd, NothingHere } from '@/components/list-end';
import { PillTabs } from '@/components/pill-tabs';
import { PageBody, PageHeader } from '@/components/shell/page';
import { MusicBar } from '@/features/music/bar';
import {
  GRID,
  MusicCard,
  open,
  openList,
  Rows,
  start,
} from '@/features/music/cards';
import {
  chartTitles,
  Explore,
  Home,
  LIKED_ID,
  LikedTile,
  mixTitle,
  Tile,
  useMoodChips,
  TILES,
} from '@/features/music/home';
import { useMusicLibrary, useOwnPlaylists } from '@/features/music/library';
import {
  sorted,
  useFollowedArtists,
  useLibraryOrder,
} from '@/features/music/library-order';
import { LibrarySearch } from '@/features/music/library-search';
import { ListActions } from '@/features/music/list-actions';
import {
  ALBUMS,
  isChart,
  MIX,
  MUSIC_VIEWS,
  RADIO,
  RECENT_ID,
  useMusicList,
  type MusicView,
  type Wanted,
} from '@/features/music/lists';
import { NowPlaying } from '@/features/music/now-playing';
import { largePicture } from '@/features/music/parts';
import {
  parseMusicSuggestions,
  songsFirst,
  type MusicItem,
  type MusicLink,
  type MusicList,
  type MusicRow,
} from '@/features/music/parse';
import { addSongs } from '@/features/music/queue';
import { SEARCH_KINDS, type SearchKind } from '@/features/music/songs';
import {
  askMusic,
  useTubeAccount,
  useYouTubeOffered,
} from '@/features/youtube/account';
import { useSearchBox } from '@/features/youtube/search-box';
import { tvLayout } from '@/lib/device';
import { useAction } from '@/lib/input';
import { goBackInApp, navigate, to } from '@/lib/paths';

/** Songs of a long playlist lined up behind what is loaded. */
const MOST_QUEUED = 1000;
const isMade = (id: string) => id.startsWith(MIX) || id.startsWith(RADIO);

function radioTitle(name: string) {
  return t`${name} radio`;
}

/** Rows that carry on across pages, put back together. */
function joined(rows: MusicRow[]): MusicRow[] {
  const all: MusicRow[] = [];
  for (const row of rows) {
    const last = all.at(-1);
    if (last && !row.title && last.items[0].kind === row.items[0].kind) {
      const known = new Set(last.items.map((item) => item.id));
      all[all.length - 1] = {
        ...last,
        items: [...last.items, ...row.items.filter((i) => !known.has(i.id))],
      };
    } else all.push(row);
  }
  return all;
}

const Loading = () => (
  <div className={GRID}>
    {Array.from({ length: 12 }, (_, i) => (
      <Skeleton key={i} className="aspect-square h-auto w-full rounded-md" />
    ))}
  </div>
);

/** An album's, playlist's or artist's top, in the colours of its cover. */
function Hero({
  id,
  title,
  about,
  picture,
  by,
  words,
  children,
}: Pick<MusicList, 'title' | 'about' | 'picture' | 'by' | 'words'> & {
  id: string;
  children?: React.ReactNode;
}) {
  const [whole, setWhole] = React.useState(false);
  const artist = id.startsWith('UC');
  const cover = largePicture(picture);
  return (
    <div
      data-ui="music-hero"
      className={cn(
        'relative isolate flex items-end overflow-hidden rounded-2xl bg-white/5 p-6 lg:p-8',
        artist && 'min-h-[min(24rem,50vh)]'
      )}
    >
      {picture && (
        // An artist's photo is shown; a cover, small enough, blurs itself.
        <img
          src={artist ? cover : picture.replace(/=w\d+-h\d+/, '=w32-h32')}
          alt=""
          referrerPolicy="no-referrer"
          className={cn(
            'absolute inset-0 -z-10 size-full object-cover',
            artist
              ? 'object-[50%_25%]'
              : 'scale-125 opacity-60 blur-2xl [[data-tv]_&]:blur-none'
          )}
        />
      )}
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/45 to-black/10" />
      <div className="flex min-w-0 flex-1 flex-wrap items-end gap-6">
        {id === LIKED_ID ? (
          <span className="flex size-44 flex-none items-center justify-center rounded-md bg-gradient-to-br from-indigo-500 to-pink-400 text-7xl shadow-2xl">
            <BiSolidHeart />
          </span>
        ) : (
          cover &&
          !artist && (
            <img
              src={cover}
              alt=""
              referrerPolicy="no-referrer"
              className="size-44 flex-none rounded-md object-cover shadow-2xl lg:size-52"
            />
          )
        )}
        <div className="min-w-0 flex-1 basis-72 space-y-3">
          {title && (
            <h2
              className={cn(
                'text-balance font-bold tracking-tight',
                artist ? 'text-5xl lg:text-6xl' : 'text-3xl lg:text-4xl'
              )}
            >
              {title}
            </h2>
          )}
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-white/75">
            {by && (
              <button
                type="button"
                className="rounded font-semibold text-white hover:underline focus-visible:underline"
                onClick={() => openList(by.id)}
              >
                {by.name}
              </button>
            )}
            {about && <span>{about}</span>}
          </p>
          {children}
          {words && (
            <button
              type="button"
              data-ui="music-words"
              aria-expanded={whole}
              onClick={() => setWhole(!whole)}
              className={cn(
                'block max-w-3xl whitespace-pre-line rounded text-start text-sm text-white/70 hover:text-white focus-visible:text-white',
                !whole && 'line-clamp-2'
              )}
            >
              {words}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** What else an album's artist made. */
function MoreBy({ by, not }: { by: MusicLink; not: string }) {
  const list = useMusicList(
    React.useMemo((): Wanted => ({ id: by.id }), [by.id]),
    false
  );
  const row = list.data?.pages[0]?.rows.find((r) =>
    r.items.every((item) => item.kind === 'album')
  );
  const { name } = by;
  const items = row?.items.filter((item) => item.id !== not) ?? [];
  if (!items.length) return null;
  return (
    <Rows
      rows={[{ title: t`More by ${name}`, items, all: row?.all }]}
      name="more-by"
    />
  );
}

function titleOf(id: string, params?: string): string | undefined {
  if (id === LIKED_ID) return t`Liked songs`;
  if (id === RECENT_ID) return t`Recently played`;
  if (isChart(id)) return chartTitles()[id];
  if (id.startsWith(MIX)) return params && mixTitle(params);
  if (id.startsWith(RADIO)) return params;
  return undefined;
}

function List({
  wanted,
  name,
  signedIn,
}: {
  wanted: Wanted;
  name: string;
  signedIn: boolean;
}) {
  const chips = useMoodChips();
  const { playlists } = useOwnPlaylists();
  const list = useMusicList(wanted, signedIn);
  const first = list.data?.pages[0];
  const id = 'id' in wanted ? wanted.id : '';
  const rows = React.useMemo(
    () =>
      songsFirst(joined(list.data?.pages.flatMap((page) => page.rows) ?? [])),
    [list.data]
  );
  const artist = id.startsWith('UC');
  const songs = (artist ? rows.slice(0, 1) : rows)
    .flatMap((row) => row.items)
    .filter((item) => item.kind === 'song');
  const album = id.startsWith('MPREb');
  const playlist = id.startsWith('VL');
  // Whose songs follow one another.
  const whole =
    !!id &&
    songs.length > 0 &&
    (album || playlist || artist || !!titleOf(id) || isMade(id));
  /** Plays what is loaded, and lines up the rest of it as it comes. */
  const play = async (at: number | 'shuffle' = 0) => {
    const started = start(songs, at);
    // An artist's page is of more than songs, and names where those are.
    if (!started || artist) return;
    let { hasNextPage, fetchNextPage } = list;
    let count = songs.length;
    while (hasNextPage && count < MOST_QUEUED) {
      const next = await fetchNextPage();
      if (next.isError) return;
      const all =
        next.data?.pages.flatMap((p) => p.rows.flatMap((r) => r.items)) ?? [];
      if (!addSongs(started, all) || all.length <= count) return;
      count = all.length;
      ({ hasNextPage, fetchNextPage } = next);
    }
  };
  if (list.isLoading) return <Loading />;
  const params = 'id' in wanted ? wanted.params : undefined;
  const mood = chips.find((chip) => chip.params === params)?.title;
  // One of the profile's own comes without its name.
  const named = playlists.find((item) => item.id === id)?.title;
  const heading = first?.title ?? mood ?? titleOf(id, params) ?? named;
  const { radio, by } = first ?? {};
  return (
    <>
      {(heading || whole) && (
        <Hero
          id={id}
          title={heading}
          about={
            first?.about ??
            (isChart(id) ? t`From Apple Music's chart` : undefined)
          }
          picture={first?.picture ?? (whole ? songs[0].picture : undefined)}
          by={by}
          words={first?.words}
        >
          {whole && (
            <div className="flex flex-wrap gap-2">
              <Button
                intent="white"
                className="rounded-full"
                leftIcon={<BiPlay className="text-xl" />}
                data-nav-start
                onClick={() => void play()}
              >
                <Trans>Play</Trans>
              </Button>
              <Button
                intent="gray-subtle"
                className="rounded-full"
                leftIcon={<BiShuffle className="text-xl" />}
                onClick={() => void play('shuffle')}
              >
                <Trans>Shuffle</Trans>
              </Button>
              {artist && heading && (radio || songs[0]) && (
                <Button
                  intent="gray-subtle"
                  className="rounded-full"
                  leftIcon={<BiBroadcast className="text-xl" />}
                  onClick={() =>
                    radio
                      ? openList(`${RADIO}${radio}`, radioTitle(heading))
                      : openList(`${MIX}${songs[0].id}`, heading)
                  }
                >
                  <Trans>Radio</Trans>
                </Button>
              )}
              {first && (
                <ListActions
                  id={id}
                  title={heading ?? ''}
                  page={first}
                  song={songs[0]}
                />
              )}
            </div>
          )}
        </Hero>
      )}
      {rows.length ? (
        <>
          <Rows
            rows={rows}
            name={name}
            listed={'search' in wanted || !!heading || whole}
            count={
              album ? 'tracks' : id === 'chart:songs' ? 'ranks' : undefined
            }
            playlist={playlist && id !== LIKED_ID ? id : undefined}
            onSong={(song) =>
              whole && songs.includes(song)
                ? void play(songs.indexOf(song))
                : open(song)
            }
          />
          {album && by && <MoreBy by={by} not={id} />}
          <ListEnd
            key={rows.reduce((n, row) => n + row.items.length, 0)}
            onNear={() => {
              if (list.hasNextPage && !list.isFetching)
                void list.fetchNextPage();
            }}
          />
        </>
      ) : (
        <NothingHere
          text={
            list.isError
              ? t`YouTube Music didn't answer.`
              : t`There is nothing here yet.`
          }
          reason={list.error?.message ?? first?.unread}
          onRetry={() => void list.refetch()}
        />
      )}
    </>
  );
}

function Library() {
  const { playlists, isLoading } = useOwnPlaylists();
  const { create } = useMusicLibrary();
  const albums = useMusicList(ALBUMS, true);
  const saved = (albums.data?.pages ?? []).flatMap((page) =>
    page.rows.flatMap((row) => row.items)
  );
  const artists = useFollowedArtists();
  const [order, setOrder] = useLibraryOrder();
  const inOrder = (items: MusicItem[]) => sorted(items, order);
  const [naming, setNaming] = React.useState(false);
  const [name, setName] = React.useState('');
  const make = () => {
    const title = name.trim();
    if (!title) return;
    setNaming(false);
    setName('');
    void create(title);
  };
  return (
    <>
      <div className={TILES}>
        <LikedTile />
        <Tile
          icon={<BiHistory />}
          label={t`Recently played`}
          onClick={() => openList(RECENT_ID)}
        />
        <Tile
          icon={<BiPlus />}
          label={t`New playlist`}
          onClick={() => setNaming(true)}
        />
      </div>
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">
            <Trans>Playlists</Trans>
          </h2>
          <FilterChip
            name="library-order"
            label={t`Order`}
            sections={[
              {
                options: [
                  { value: 'recent', label: t`Recently added` },
                  { value: 'name', label: t`A to Z` },
                  { value: 'last', label: t`Z to A` },
                ],
              },
            ]}
            value={order}
            onChange={(next: string) => setOrder(next)}
          />
        </div>
        {isLoading ? (
          <Loading />
        ) : playlists.length ? (
          <div className={GRID}>
            {inOrder(playlists).map((item) => (
              <MusicCard key={item.id} item={item} />
            ))}
          </div>
        ) : (
          <p className="text-[--muted]">
            <Trans>Playlists you make or save show here.</Trans>
          </p>
        )}
      </section>
      {saved.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">
            <Trans>Albums</Trans>
          </h2>
          <div className={GRID}>
            {inOrder(saved).map((item) => (
              <MusicCard key={item.id} item={item} />
            ))}
          </div>
        </section>
      )}
      {artists.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">
            <Trans>Artists</Trans>
          </h2>
          <div className={GRID}>
            {inOrder(artists).map((item) => (
              <MusicCard key={item.id} item={item} />
            ))}
          </div>
        </section>
      )}
      <Modal
        data-ui="dialog"
        data-name="new-playlist"
        open={naming}
        onOpenChange={setNaming}
        title={t`New playlist`}
        contentClass="max-w-md"
      >
        <div className="flex gap-2">
          <TextInput
            autoFocus
            value={name}
            onValueChange={setName}
            placeholder={t`Name`}
            onKeyDown={(e) => e.key === 'Enter' && make()}
          />
          <Button
            intent="white"
            className="flex-none rounded-full"
            disabled={!name.trim()}
            onClick={make}
          >
            <Trans>Make</Trans>
          </Button>
        </div>
      </Modal>
    </>
  );
}

const PLAYING = 'playing';
const isView = (view: string | undefined): view is MusicView =>
  MUSIC_VIEWS.includes(view as MusicView);
const isKind = (kind: string | undefined): kind is SearchKind =>
  !!kind && kind in SEARCH_KINDS;

export function MusicPage({
  view,
  list,
  params,
  term,
}: {
  /** What a search is narrowed to, where there is one. */
  view?: string;
  list?: string;
  params?: string;
  term?: string;
}) {
  const offered = useYouTubeOffered();
  const account = useTubeAccount();
  const signedIn = !!account.data;
  const current = isView(view) ? view : 'home';
  const labels: Record<MusicView, string> = {
    home: t`Home`,
    explore: t`Explore`,
    library: t`Library`,
  };
  const kinds: Record<SearchKind, string> = {
    songs: t`Songs`,
    videos: t`Videos`,
    albums: t`Albums`,
    artists: t`Artists`,
    playlists: t`Playlists`,
  };
  const kind = isKind(view) ? view : undefined;
  // A search of the profile's own, where the rest are of everything.
  const mine = !!term && signedIn && view === 'library';
  const box = useSearchBox({
    // eslint-disable-next-line lingui/no-unlocalized-strings -- for custom CSS
    name: 'music-search',
    term,
    placeholder: t`Search songs, artists and albums`,
    width: 'w-72',
    suggest: async (input) =>
      parseMusicSuggestions(
        await askMusic('music/get_search_suggestions', { input })
      ),
    onSearch: (search) =>
      navigate(
        to.music(term ? (kind ?? (mine ? view : undefined)) : undefined, {
          search,
        })
      ),
  });
  const wanted: Wanted | undefined = term
    ? { search: term, kind }
    : list
      ? { id: list, params, own: list === LIKED_ID || undefined }
      : undefined;
  const inside = !!term || !!list;
  // A remote's Back leaves a page within, in place of reaching for the menu.
  useAction(
    'back',
    () => {
      if (document.activeElement?.matches('input')) return false;
      goBackInApp(to.music());
    },
    inside && tvLayout()
  );
  if (view === PLAYING) return <NowPlaying />;
  return (
    <PageBody>
      <PageHeader
        title={t`Music`}
        bar={
          <>
            {inside && (
              <BarButton
                icon={<BiArrowBack className="rtl:-scale-x-100" />}
                onClick={() => goBackInApp(to.music())}
              >
                <Trans>Back</Trans>
              </BarButton>
            )}
            <PillTabs
              name="music-view"
              pick="press"
              options={MUSIC_VIEWS.filter(
                (value) => signedIn || value !== 'library'
              ).map((value) => ({ value, label: labels[value] }))}
              // None of them is where a list or a search is.
              value={inside ? undefined : current}
              onChange={(next) =>
                navigate(to.music(next), { replace: !inside })
              }
            />
            {box.field}
            {term && (
              <PillTabs
                name="music-kind"
                pick="press"
                options={[
                  { value: 'all', label: t`All` },
                  ...(signedIn
                    ? [{ value: 'library', label: t`Your library` }]
                    : []),
                  ...Object.entries(kinds).map(([value, label]) => ({
                    value,
                    label,
                  })),
                ]}
                value={mine ? 'library' : (kind ?? 'all')}
                onChange={(next) =>
                  navigate(
                    to.music(next === 'all' ? undefined : next, {
                      search: term,
                    }),
                    { replace: true }
                  )
                }
              />
            )}
            {!inside && account.data === null && (
              <BarButton
                icon={<BiUserCircle />}
                onClick={() => navigate(to.youTube())}
              >
                <Trans>Sign in for your library</Trans>
              </BarButton>
            )}
          </>
        }
      />
      {!offered ? (
        <p className="text-[--muted]">
          <Trans>Music opens in the TV and desktop apps.</Trans>
        </p>
      ) : (
        <div className="space-y-8">
          {tvLayout() && <MusicBar />}
          {box.suggestions}
          {account.isLoading ? (
            <Loading />
          ) : mine ? (
            <LibrarySearch term={term} />
          ) : wanted ? (
            <List
              key={JSON.stringify(wanted)}
              wanted={wanted}
              name="list"
              signedIn={signedIn}
            />
          ) : current === 'library' && signedIn ? (
            <Library />
          ) : current === 'explore' ? (
            <Explore />
          ) : (
            <Home />
          )}
        </div>
      )}
    </PageBody>
  );
}
