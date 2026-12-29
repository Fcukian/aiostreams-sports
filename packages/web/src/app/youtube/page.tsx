import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import {
  BiArrowBack,
  BiListUl,
  BiSearch,
  BiUser,
  BiUserCircle,
} from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { Modal } from '@aiostreams/ui/modal';
import { Skeleton } from '@aiostreams/ui/skeleton';
import { TextInput } from '@aiostreams/ui/text-input';
import { cn } from '@aiostreams/ui/core/styling';
import { BarButton, FilterChip } from '@/components/filter-bar';
import { ListEnd, NothingHere } from '@/components/list-end';
import { MediaRow } from '@/components/media/media-row';
import { PillTabs } from '@/components/pill-tabs';
import { QrCode } from '@/components/qr-code';
import { PageBody, PageHeader } from '@/components/shell/page';
import {
  useSigningIn,
  useSignOut,
  useTubeAccount,
  useYouTubeOffered,
} from '@/features/youtube/account';
import {
  TUBE_VIEWS,
  useRowMore,
  useTubeList,
  viewList,
  type TubeList,
  type TubeView,
} from '@/features/youtube/lists';
import { openVideo } from '@/features/youtube/up-next';
import type { TubeItem, TubeRow } from '@/features/youtube/parse';
import { goBackInApp, navigate, to } from '@/lib/paths';

const GRID =
  'grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-x-4 gap-y-6';
const WHOLE = 'whole';

function open(item: TubeItem, list?: TubeItem[]) {
  if (item.kind === 'video') openVideo(item, list);
  else navigate(to.youTube(undefined, { list: item.id, name: item.title }));
}

function TubeCard({
  item,
  list,
}: {
  item: TubeItem;
  /** The playlist it is in, which plays on from it. */
  list?: TubeItem[];
}) {
  const round = item.kind === 'channel';
  const mark = item.live ? t`Live` : item.short ? t`Short` : item.length;
  return (
    <button
      type="button"
      data-ui="tube-card"
      data-name={item.id}
      onClick={() => open(item, list)}
      className="group block w-full text-start"
    >
      <span
        data-focus-frame
        className="relative block aspect-video overflow-hidden rounded-xl bg-white/5"
      >
        {item.picture ? (
          <img
            src={item.picture}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className={cn(
              'size-full object-cover',
              round && 'mx-auto aspect-square w-auto rounded-full p-3',
              item.short && 'object-contain'
            )}
          />
        ) : (
          <BiListUl className="m-auto mt-[12%] size-12 text-[--muted]" />
        )}
        {mark && (
          <span
            className={cn(
              'absolute bottom-2 end-2 rounded px-1.5 py-0.5 text-xs font-semibold text-white',
              item.live ? 'bg-red-600' : 'bg-black/80'
            )}
          >
            {mark}
          </span>
        )}
        {!!item.watched && (
          <span className="absolute inset-x-0 bottom-0 h-1 bg-white/30">
            <span
              className="block h-full bg-red-600"
              style={{ width: `${Math.min(100, item.watched)}%` }}
            />
          </span>
        )}
      </span>
      <span className="mt-2 line-clamp-2 text-sm font-medium">
        {item.title}
      </span>
      {item.lines.slice(0, 2).map((line) => (
        <span key={line} className="block truncate text-xs text-[--muted]">
          {line}
        </span>
      ))}
    </button>
  );
}

function Shelf({ row, id }: { row: TubeRow; id: string }) {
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
      {items.map((item) => (
        <TubeCard key={item.id} item={item} />
      ))}
    </MediaRow>
  );
}

function List({ list, name }: { list: TubeList; name: string }) {
  const [within, setWithin] = React.useState<TubeList>();
  const whole = useTubeList(list);
  const part = useTubeList(within);
  const shown = within ? part : whole;
  const tabs = whole.data?.pages[0]?.tabs ?? [];
  const rows = shown.data?.pages.flatMap((page) => page.rows) ?? [];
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
  const playlist = 'id' in list && list.id.startsWith('VL') ? rest : undefined;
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
            <Shelf key={`${i}-${row.title}`} row={row} id={`${name}-${i}`} />
          ))}
          {!!rest.length && (
            <div className={GRID} data-nav-start={!titled.length || undefined}>
              {rest.map((item) => (
                <TubeCard key={item.id} item={item} list={playlist} />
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
        description={t`Signs this profile out of YouTube on all its devices. Other profiles stay signed in.`}
      >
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
}: {
  view?: string;
  list?: string;
  name?: string;
  term?: string;
}) {
  const offered = useYouTubeOffered();
  const account = useTubeAccount();
  const [typed, setTyped] = React.useState(term ?? '');
  React.useEffect(() => setTyped(term ?? ''), [term]);
  const current = isView(view) ? view : 'home';
  const labels: Record<TubeView, string> = {
    home: t`Home`,
    subscriptions: t`Subscriptions`,
    later: t`Watch later`,
    playlists: t`Playlists`,
    history: t`History`,
  };
  const search = (text: string) => {
    const wanted = text.trim();
    if (wanted) navigate(to.youTube(undefined, { search: wanted }));
  };
  const wanted: TubeList = term
    ? { search: term }
    : list
      ? { id: list }
      : viewList(current);
  const inside = !!term || !!list;
  return (
    <PageBody>
      <PageHeader
        // eslint-disable-next-line lingui/no-unlocalized-strings -- a brand
        title={list ? (name ?? 'YouTube') : 'YouTube'}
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
            {!list && (
              <TextInput
                type="search"
                autoComplete="off"
                enterKeyHint="search"
                value={typed}
                onValueChange={setTyped}
                onKeyDown={(e) => e.key === 'Enter' && search(typed)}
                placeholder={t`Search YouTube`}
                leftIcon={<BiSearch className="text-xl" />}
                data-ui="tube-search"
                fieldClass="w-64"
              />
            )}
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
      ) : account.data || inside ? (
        <List key={JSON.stringify(wanted)} list={wanted} name={current} />
      ) : (
        <SignIn />
      )}
    </PageBody>
  );
}
