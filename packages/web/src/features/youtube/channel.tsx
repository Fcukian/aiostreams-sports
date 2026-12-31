import { t } from '@lingui/core/macro';
import React from 'react';
import { BiBell, BiSearch, BiSolidBellRing } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { TextInput } from '@aiostreams/ui/text-input';
import { FilterChip } from '@/components/filter-bar';
import { PillTabs } from '@/components/pill-tabs';
import { navigate, to } from '@/lib/paths';
import { useSubscribed, useTubeLibrary } from './library';
import {
  SEARCH_PART,
  useTubeChannel,
  useTubeList,
  type TubeList,
} from './lists';

const HOME = 'home';

export function SubscribeButton({ channel }: { channel: string }) {
  const { signedIn, subscribe } = useTubeLibrary();
  const subscribed = useSubscribed(channel);
  if (!signedIn) return null;
  return (
    <Button
      data-ui="tube-subscribe"
      intent={subscribed ? 'gray-subtle' : 'white'}
      className="rounded-full"
      leftIcon={subscribed ? <BiSolidBellRing /> : <BiBell />}
      aria-pressed={!!subscribed}
      onClick={() => void subscribe(channel, !subscribed)}
    >
      {subscribed ? t`Subscribed` : t`Subscribe`}
    </Button>
  );
}

/** A channel's page: its head, its lists, and the order they come in. */
export function Channel({
  id,
  name,
  view,
  render,
}: {
  id: string;
  name?: string;
  view?: string;
  render(list: TubeList): React.ReactNode;
}) {
  const page = useTubeChannel(id);
  const { banner, picture, about, parts = [] } = page.data ?? {};
  const part = parts.find(({ kind }) => kind === view);
  const [order, setOrder] = React.useState<string>();
  const [typed, setTyped] = React.useState('');
  const [find, setFind] = React.useState('');
  const start: TubeList | undefined = part && { channel: id, ask: part.ask };
  const orders = useTubeList(start).data?.pages[0]?.orders ?? [];
  // Asked for by the first one's words, as each answer names them anew.
  const chosen = orders.find((each) => each.name === order);
  const title = page.data?.name || name || '';
  const labels = {
    videos: t`Videos`,
    shorts: t`Shorts`,
    live: t`Live`,
    playlists: t`Playlists`,
  };
  const go = (next: string) => {
    setOrder(undefined);
    setTyped('');
    setFind('');
    navigate(
      to.youTube(next === HOME ? undefined : next, { list: id, name: title }),
      { replace: true }
    );
  };
  return (
    <div className="space-y-6">
      <header data-ui="tube-channel" className="space-y-4">
        {banner && (
          <img
            src={banner}
            alt=""
            referrerPolicy="no-referrer"
            className="aspect-[6/1] w-full rounded-2xl object-cover"
          />
        )}
        <div className="flex items-center gap-5">
          {picture && (
            <img
              src={picture}
              alt=""
              referrerPolicy="no-referrer"
              className="size-20 flex-none rounded-full object-cover"
            />
          )}
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-3xl font-bold">{title}</h1>
            {about && <p className="truncate text-[--muted]">{about}</p>}
          </div>
          <SubscribeButton channel={id} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {parts.length > 0 && (
            <PillTabs
              name="tube-channel"
              pick="press"
              options={[
                { value: HOME, label: t`Home` },
                ...parts.map(({ kind }) => ({
                  value: kind as string,
                  label: labels[kind],
                })),
              ]}
              value={find ? '' : (part?.kind ?? HOME)}
              onChange={go}
            />
          )}
          {orders.length > 1 && !find && (
            <FilterChip
              name="order"
              label={t`Order`}
              sections={[
                {
                  options: orders.map(({ name }) => ({
                    value: name,
                    label: name,
                  })),
                },
              ]}
              value={chosen?.name ?? orders[0].name}
              onChange={(next: string) =>
                setOrder(next === orders[0].name ? undefined : next)
              }
            />
          )}
          <TextInput
            type="search"
            autoComplete="off"
            enterKeyHint="search"
            value={typed}
            onValueChange={setTyped}
            onKeyDown={(e) => e.key === 'Enter' && setFind(typed.trim())}
            placeholder={t`Search this channel`}
            leftIcon={<BiSearch className="text-xl" />}
            data-ui="tube-channel-search"
            fieldClass="w-64"
          />
        </div>
      </header>
      {render(
        find
          ? { channel: id, ask: SEARCH_PART, find }
          : part
            ? { channel: id, ask: part.ask, order: chosen?.ask }
            : { id }
      )}
    </div>
  );
}
