import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiArrowBack, BiShow, BiUser, BiUserCircle } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { Modal } from '@aiostreams/ui/modal';
import { Skeleton } from '@aiostreams/ui/skeleton';
import { Switch } from '@aiostreams/ui/switch';
import { BarButton, FilterChip } from '@/components/filter-bar';
import { ListEnd, NothingHere } from '@/components/list-end';
import { MediaRow } from '@/components/media/media-row';
import { MenuOption } from '@/components/menu-option';
import { PillTabs } from '@/components/pill-tabs';
import { QrCode } from '@/components/qr-code';
import { PageBody, PageHeader } from '@/components/shell/page';
import {
  askSuggestions,
  useSigningIn,
  useSignOut,
  useTubeAccount,
  useYouTubeOffered,
} from '@/features/youtube/account';
import {
  TOPICS,
  TUBE_VIEWS,
  useRowMore,
  useTubeList,
  viewList,
  type Topic,
  type TubeList,
  type TubeView,
} from '@/features/youtube/lists';
import { TubeCard } from '@/features/youtube/card';
import { Channel } from '@/features/youtube/channel';
import { FilterChipButton, SearchFilters } from '@/features/youtube/filters';
import { channelsWithNew } from '@/features/youtube/fresh';
import {
  showChannel,
  showVideos,
  useHidden,
  useWanted,
} from '@/features/youtube/hidden';
import {
  setAutoplays,
  setTellsYouTube,
  useAutoplays,
  useTellsYouTube,
  useWatched,
} from '@/features/youtube/history';
import { PlaylistActions } from '@/features/youtube/playlist-actions';
import {
  filterParams,
  filtersFrom,
  filtersText,
} from '@/features/youtube/search';
import { useSearchBox } from '@/features/youtube/search-box';
import { useSession } from '@/lib/jellyfin/session';
import { openVideo } from '@/features/youtube/up-next';
import type { TubeItem, TubeRow } from '@/features/youtube/parse';
import { tvLayout } from '@/lib/device';
import { useAction } from '@/lib/input';
import { goBackInApp, navigate, to } from '@/lib/paths';

const GRID =
  'grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-x-4 gap-y-6';
const WHOLE = 'whole';

function open(item: TubeItem, list?: TubeItem[]) {
  if (item.kind === 'video') openVideo(item, list);
  else navigate(to.youTube(undefined, { list: item.id, name: item.title }));
}

function Shelf({
  row,
  id,
  kept,
  history,
}: {
  row: TubeRow;
  id: string;
  /** Leaves out what the profile asked not to see. */
  kept(items: TubeItem[]): TubeItem[];
  history: boolean;
}) {
  const [wanted, setWanted] = React.useState(false);
  const more = useRowMore(row.more, wanted);
  const items = React.useMemo(() => {
    const seen = new Set<string>();
    return [
      ...row.items,
      ...(more.data?.pages.flatMap((page) => page.items) ?? []),
    ].filter((item) => !seen.has(item.id) && seen.add(item.id));
  }, [row.items, more.data]);
  return (
    <MediaRow
      id={id}
      title={row.title}
      shape="wide"
      loadingMore={more.isFetching}
      onEndReached={() => {
        if (!wanted) setWanted(true);
        else if (more.hasNextPage && !more.isFetching)
          void more.fetchNextPage();
      }}
    >
      {kept(items).map((item) => (
        <TubeCard
          key={item.id}
          item={item}
          history={history}
          onOpen={() => open(item)}
        />
      ))}
    </MediaRow>
  );
}

const viewId = (view: TubeView) => {
  const list = viewList(view);
  return 'id' in list ? list.id : '';
};

function List({
  list,
  name,
  title,
}: {
  list: TubeList;
  name: string;
  /** A playlist's own name. */
  title?: string;
}) {
  const [within, setWithin] = React.useState<TubeList>();
  const whole = useTubeList(list);
  const part = useTubeList(within);
  const shown = within ? part : whole;
  const tabs = whole.data?.pages[0]?.tabs ?? [];
  const id = 'id' in list ? list.id : '';
  // What YouTube picks, as against what was asked for by name.
  const picked = id === viewId('home') || id.startsWith('FEtopics');
  const wanted = useWanted();
  const kept = (items: TubeItem[]) => (picked ? items.filter(wanted) : items);
  const watched = useWatched(useSession().user.Id!);
  const rows = (shown.data?.pages.flatMap((page) => page.rows) ?? [])
    .map((row) => ({ ...row, items: kept(row.items) }))
    .filter((row) => row.items.length);
  const history = id === viewId('history');
  const news = channelsWithNew(
    (whole.data?.pages ?? []).flatMap((page) =>
      page.rows.flatMap((row) => row.items)
    ),
    (video) => !!watched[video]
  );
  const titled = rows.filter((row) => row.title);
  const rest: TubeItem[] = [];
  const seen = new Set<string>();
  for (const item of rows.filter((r) => !r.title).flatMap((r) => r.items))
    if (!seen.has(item.id)) {
      seen.add(item.id);
      rest.push(item);
    }
  // A grid carries on with its own token, where a page of rows has the page's.
  const gridMore = !titled.length
    ? rows.findLast((row) => row.more)?.more
    : undefined;
  const [gridWanted, setGridWanted] = React.useState(false);
  const grid = useRowMore(gridMore, gridWanted);
  for (const item of grid.data?.pages.flatMap((page) => page.items) ?? [])
    if (!seen.has(item.id)) {
      seen.add(item.id);
      rest.push(item);
    }
  const more = () => {
    if (shown.hasNextPage) {
      if (!shown.isFetching) void shown.fetchNextPage();
    } else if (gridMore && !gridWanted) setGridWanted(true);
    else if (grid.hasNextPage && !grid.isFetching) void grid.fetchNextPage();
  };
  const playlist = id.startsWith('VL') ? rest : undefined;
  const picker = tabs.length > 1 && (
    <FilterChip
      name="within"
      label={t`Show`}
      bare
      sections={[
        {
          options: tabs.map((tab, i) => ({
            value: i ? String(i) : WHOLE,
            label: tab.title,
            note: news.has(tab.title) ? t`New` : undefined,
          })),
        },
      ]}
      value={
        within && 'id' in within
          ? String(
              tabs.findIndex(
                (tab) => tab.id === within.id && tab.params === within.params
              )
            )
          : WHOLE
      }
      onChange={(value: string) => {
        const tab = value === WHOLE ? undefined : tabs[Number(value)];
        setGridWanted(false);
        setWithin(tab && { id: tab.id, params: tab.params });
      }}
    />
  );
  return (
    <div className="space-y-8">
      {picker && <div className="flex">{picker}</div>}
      {shown.isLoading ? (
        <div className={GRID}>
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton
              key={i}
              className="aspect-video h-auto w-full rounded-xl"
            />
          ))}
        </div>
      ) : !rows.length ? (
        <NothingHere
          text={
            shown.isError
              ? t`YouTube didn't answer.`
              : t`There is nothing here yet.`
          }
          reason={shown.error?.message ?? shown.data?.pages[0]?.unread}
          onRetry={() => void shown.refetch()}
        />
      ) : (
        <>
          {titled.map((row, i) => (
            <Shelf
              key={`${i}-${row.title}`}
              row={row}
              id={`${name}-${i}`}
              kept={kept}
              history={history}
            />
          ))}
          {playlist && (
            <PlaylistActions id={id} name={title ?? ''} items={rest} />
          )}
          {!!rest.length && (
            <div
              className={GRID}
              data-nav-start={(!titled.length && !playlist) || undefined}
            >
              {rest.map((item) => (
                <TubeCard
                  key={item.id}
                  item={item}
                  playlist={playlist && id}
                  among={playlist}
                  history={history}
                  onOpen={() => open(item, playlist)}
                />
              ))}
            </div>
          )}
          <ListEnd key={rows.length + rest.length} onNear={more} />
        </>
      )}
    </div>
  );
}

function SignIn() {
  const [started, setStarted] = React.useState(false);
  const { code, address, failed, detail, again } = useSigningIn(started);
  const shown = address?.replace(/^https?:\/\/(www\.)?/, '');
  if (!started)
    return (
      <div className="max-w-xl space-y-4">
        <p>
          <Trans>
            Sign in to see your own subscriptions, playlists and history. Only
            this profile uses the account, on every device it is signed in on.
          </Trans>
        </p>
        <Button
          intent="white"
          className="rounded-full"
          leftIcon={<BiUserCircle className="text-xl" />}
          data-nav-start
          onClick={() => setStarted(true)}
        >
          <Trans>Sign in to YouTube</Trans>
        </Button>
      </div>
    );
  if (failed)
    return (
      <div className="space-y-4">
        <p>
          {failed === 'denied'
            ? t`The sign-in was turned down on the other device.`
            : failed === 'expired'
              ? t`The code ran out before it was used.`
              : t`YouTube couldn't be reached to sign in.`}
        </p>
        {detail && <p className="text-sm text-[--muted]">{detail}</p>}
        <Button
          intent="white"
          className="rounded-full"
          data-nav-start
          onClick={again}
        >
          <Trans>Try again</Trans>
        </Button>
      </div>
    );
  if (!code || !address) return <Skeleton className="h-44 max-w-xl" />;
  return (
    <div data-ui="tube-code" className="flex max-w-2xl items-center gap-8">
      <div className="min-w-0 flex-1 space-y-3">
        <p>
          <Trans>
            On your phone, scan this or go to{' '}
            <span className="font-semibold">{shown}</span>, sign in with this
            profile's account and enter:
          </Trans>
        </p>
        <p className="font-mono text-4xl font-bold tracking-widest">{code}</p>
        <p className="text-sm text-[--muted]">
          <Trans>This page carries on by itself once you approve it.</Trans>
        </p>
        <Button
          intent="gray-subtle"
          className="rounded-full"
          data-nav-start
          onClick={() => setStarted(false)}
        >
          <Trans>Cancel</Trans>
        </Button>
      </div>
      <QrCode
        text={address}
        label={t`QR code of the address`}
        className="size-44 flex-none rounded-lg"
      />
    </div>
  );
}

function AccountButton({ name }: { name?: string }) {
  const [asking, setAsking] = React.useState(false);
  const signOut = useSignOut();
  const userId = useSession().user.Id!;
  const tells = useTellsYouTube(userId);
  const onward = useAutoplays(userId);
  const hidden = useHidden(userId);
  const who = name ?? t`Your account`;
  return (
    <>
      <BarButton icon={<BiUser />} onClick={() => setAsking(true)}>
        {who}
      </BarButton>
      <Modal
        data-ui="dialog"
        data-name="tube-account"
        open={asking}
        onOpenChange={setAsking}
        title={who}
      >
        <Switch
          side="right"
          label={t`Add to my YouTube history`}
          help={t`Tells this YouTube account what the profile watches and plays here, so its recommendations learn from it.`}
          value={tells}
          onValueChange={(on) => setTellsYouTube(userId, on)}
        />
        <Switch
          side="right"
          label={t`Autoplay`}
          help={t`Counts down at the end of a video, then plays the next one. Off, it waits for you.`}
          value={onward}
          onValueChange={(on) => setAutoplays(userId, on)}
        />
        {(hidden.channels.length > 0 || hidden.videos.length > 0) && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">
              <Trans>Not recommended here</Trans>
            </h3>
            <div className="-mx-2 max-h-48 overflow-y-auto">
              {hidden.channels.map(({ id, name }) => (
                <MenuOption
                  key={id}
                  icon={<BiShow />}
                  onPress={() => showChannel(userId, id)}
                >
                  <Trans>Show {name} again</Trans>
                </MenuOption>
              ))}
              {hidden.videos.length > 0 && (
                <MenuOption
                  icon={<BiShow />}
                  onPress={() => showVideos(userId)}
                >
                  <Trans>Show hidden videos again</Trans>
                </MenuOption>
              )}
            </div>
          </div>
        )}
        <p className="text-sm text-[--muted]">
          <Trans>
            Signing out does so on all this profile's devices. Other profiles
            stay signed in.
          </Trans>
        </p>
        <Button
          intent="alert-subtle"
          className="rounded-full"
          onClick={() => {
            setAsking(false);
            void signOut();
          }}
        >
          <Trans>Sign out of YouTube</Trans>
        </Button>
      </Modal>
    </>
  );
}

const isView = (view: string | undefined): view is TubeView =>
  TUBE_VIEWS.includes(view as TubeView);

export function YouTubePage({
  view,
  list,
  name,
  term,
  filters,
}: {
  view?: string;
  list?: string;
  name?: string;
  term?: string;
  /** What a search is narrowed to. */
  filters?: string;
}) {
  const offered = useYouTubeOffered();
  const account = useTubeAccount();
  const box = useSearchBox({
    // eslint-disable-next-line lingui/no-unlocalized-strings -- for custom CSS
    name: 'tube-search',
    term,
    placeholder: t`Search YouTube`,
    width: 'w-64',
    suggest: askSuggestions,
    onSearch: (search) => navigate(to.youTube(undefined, { search, filters })),
  });
  const narrowed = filtersFrom(filters);
  const current = isView(view) ? view : 'home';
  const labels: Record<TubeView, string> = {
    home: t`Home`,
    subscriptions: t`Subscriptions`,
    later: t`Watch later`,
    playlists: t`Playlists`,
    history: t`History`,
  };
  const topics: Record<Topic, string> = {
    live: t`Live`,
    gaming: t`Gaming`,
    music: t`Music`,
    news: t`News`,
    sports: t`Sport`,
  };
  const topic = (Object.keys(TOPICS) as Topic[]).find(
    (each) => TOPICS[each] === list
  );
  const channel = list?.startsWith('UC') ? list : undefined;
  const wanted: TubeList = term
    ? { search: term, params: filterParams(narrowed) }
    : list
      ? { id: list }
      : viewList(current);
  const inside = !!term || !!list;
  // A remote's Back leaves a page within, in place of reaching for the menu.
  useAction(
    'back',
    () => {
      if (document.activeElement?.matches('input')) return false;
      goBackInApp(to.youTube());
    },
    inside && tvLayout()
  );
  return (
    <PageBody>
      <PageHeader
        // eslint-disable-next-line lingui/no-unlocalized-strings -- a brand
        title={
          topic
            ? topics[topic]
            : list && !channel
              ? (name ?? 'YouTube')
              : 'YouTube'
        }
        bar={
          <>
            {inside && (
              <BarButton
                icon={<BiArrowBack className="rtl:-scale-x-100" />}
                onClick={() => goBackInApp(to.youTube())}
              >
                <Trans>Back</Trans>
              </BarButton>
            )}
            {account.data && !inside && (
              <PillTabs
                name="tube-view"
                pick="press"
                options={TUBE_VIEWS.map((value) => ({
                  value,
                  label: labels[value],
                }))}
                value={current}
                onChange={(next) =>
                  navigate(to.youTube(next), { replace: true })
                }
              />
            )}
            {!list && box.field}
            {account.data && !inside && (
              <AccountButton name={account.data.name} />
            )}
          </>
        }
      />
      {!offered ? (
        <p className="text-[--muted]">
          <Trans>YouTube opens in the TV and desktop apps.</Trans>
        </p>
      ) : account.isLoading ? (
        <Skeleton className="h-44 max-w-xl" />
      ) : channel ? (
        <Channel
          key={channel}
          id={channel}
          name={name}
          view={view}
          render={(list) => (
            <List key={JSON.stringify(list)} list={list} name="channel" />
          )}
        />
      ) : account.data || inside ? (
        <>
          {!list && box.suggestions}
          {term && (
            <SearchFilters
              value={narrowed}
              onChange={(next) =>
                navigate(
                  to.youTube(undefined, {
                    search: term,
                    filters: filtersText(next),
                  }),
                  { replace: true }
                )
              }
            />
          )}
          {(topic || (!inside && current === 'home')) && (
            <div
              data-ui="tube-topics"
              data-nav-group
              className="flex flex-wrap gap-2"
            >
              {(Object.keys(TOPICS) as Topic[]).map((each) => (
                <FilterChipButton
                  key={each}
                  on={each === topic}
                  onClick={() =>
                    navigate(to.youTube(undefined, { list: TOPICS[each] }), {
                      replace: !!topic,
                    })
                  }
                >
                  {topics[each]}
                </FilterChipButton>
              ))}
            </div>
          )}
          <List
            key={JSON.stringify(wanted)}
            list={wanted}
            name={current}
            title={list === 'VLWL' || current === 'later' ? undefined : name}
          />
        </>
      ) : (
        <SignIn />
      )}
    </PageBody>
  );
}
