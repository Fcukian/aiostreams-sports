import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import {
  BiDuplicate,
  BiEditAlt,
  BiFolderPlus,
  BiHide,
  BiLayer,
  BiLayerMinus,
  BiMove,
  BiPulse,
  BiPlus,
  BiReset,
  BiShow,
  BiTrash,
  BiVerticalTop,
} from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { Modal } from '@aiostreams/ui/modal';
import { Skeleton } from '@aiostreams/ui/skeleton';
import { LuffyError } from '@aiostreams/ui/shared/luffy-error';
import { cn } from '@aiostreams/ui/core/styling';
import { useMediaQuery } from '@aiostreams/ui/hooks/media-query';
import { BarButton, FilterChip } from '@/components/filter-bar';
import {
  FIT_WINDOW,
  PAGE_TOP,
  PageHeader,
  PageMessage,
} from '@/components/shell/page';
import { posterUrl } from '@/lib/artwork/urls';
import { tvLayout } from '@/lib/device';
import { focusOn, move } from '@/lib/input';
import { useSession } from '@/lib/jellyfin/session';
import { useFeature } from '@/lib/jellyfin/server-info';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { ALL, useChannelPages } from '@/features/live-tv/live-tv';
import {
  isHidden,
  useChangeLayout,
  useLayoutGroups,
  useMerged,
  type LiveGroup,
} from '@/features/live-tv/layout';
import { ChannelMarks, marksOf } from '@/features/live-tv/channel-marks';
import { AlikeDialog } from '@/features/live-tv/alike';
import { Switch } from '@/components/switch';
import { CopiesDialog, useQualityCheck } from '@/features/live-tv/copies';
import { openLayoutDialog } from '@/features/live-tv/layout-dialogs';
import { ArrangeList, type ArrangeRow } from './_components/arrange-list';

type Options =
  { kind: 'group'; row: ArrangeRow } | { kind: 'channel'; row: ArrangeRow };

function Option({
  icon,
  onPress,
  children,
}: {
  icon: React.ReactNode;
  onPress(): void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onPress}
      className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-start transition-colors hover:bg-white/10 [&_svg]:size-5"
    >
      {icon}
      {children}
    </button>
  );
}

/** Rows changed here, ahead of the server's answer. */
function useFlips() {
  const [flips, setFlips] = React.useState<ReadonlyMap<string, boolean>>(
    new Map()
  );
  return {
    hidden: (id: string, was: boolean) => flips.get(id) ?? was,
    during(ids: string[], hidden: boolean, work: Promise<unknown>) {
      setFlips(
        (old) => new Map([...old, ...ids.map((id) => [id, hidden] as const)])
      );
      void work.finally(() =>
        setFlips((old) => new Map([...old].filter(([id]) => !ids.includes(id))))
      );
    },
  };
}

export function ArrangeChannelsPage({
  group: requested,
  channel: carried,
}: {
  group?: string;
  /** A channel to open with picked up. */
  channel?: string;
}) {
  const { client } = useSession();
  const offered = useFeature('liveLayout');
  const groupsQuery = useLayoutGroups();
  const change = useChangeLayout();
  const flips = useFlips();
  const wide = useMediaQuery('(min-width: 768px)');
  const [picked, setPicked] = React.useState(requested ?? ALL);
  const groups = groupsQuery.data ?? [];
  const group = groups.some((g) => g.id === picked) ? picked : ALL;
  const pages = useChannelPages(group, { arranging: true, enabled: offered });
  const channels = React.useMemo(
    () => pages.data?.pages.flatMap((p) => p.Items ?? []) ?? [],
    [pages.data]
  );
  const [options, setOptions] = React.useState<Options | null>(null);
  const [resetting, setResetting] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const [anyway, setAnyway] = React.useState(true);
  const [copiesOf, setCopiesOf] = React.useState<BaseItemDto>();
  const [comparing, setComparing] = React.useState(false);
  const compares = useFeature('liveAlike');
  const merged = useMerged();
  const quality = useQualityCheck();
  const { done: checked = 0, total: toCheck = 0 } = quality.check ?? {};
  const [carryChannel, setCarryChannel] = React.useState(carried);
  const [carryGroup, setCarryGroup] = React.useState<string>();
  const root = React.useRef<HTMLDivElement>(null);
  const focusList = (name: string) => {
    const list = root.current?.querySelector<HTMLElement>(
      `[data-list=${name}] [data-ui=arrange-list]`
    );
    if (list) focusOn(list);
    return !!list;
  };

  // A channel to move can be past the first page.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = pages;
  React.useEffect(() => {
    if (
      carryChannel &&
      hasNextPage &&
      !isFetchingNextPage &&
      !channels.some((c) => c.Id === carryChannel)
    )
      void fetchNextPage();
  }, [carryChannel, channels, hasNextPage, isFetchingNextPage, fetchNextPage]);

  if (!offered)
    return (
      <PageMessage>
        <LuffyError title={t`This server can't arrange channels`} />
      </PageMessage>
    );

  const groupRow = (g: LiveGroup): ArrangeRow => ({
    id: g.id,
    name: g.name,
    hidden: flips.hidden(g.id, g.hidden),
    note: g.own ? t`Yours` : undefined,
  });
  const channelRow = (c: BaseItemDto): ArrangeRow => ({
    id: c.Id!,
    name: c.Name ?? '',
    hidden: flips.hidden(c.Id!, isHidden(c)),
    note: c.ChannelNumber ?? undefined,
    logo: posterUrl(client, c, { maxWidth: 96 }) ?? undefined,
    marks: <ChannelMarks channel={c} />,
  });
  const hideGroups = (ids: string[] | null, hidden: boolean) =>
    flips.during(
      ids ?? groups.map((g) => g.id),
      hidden,
      change({ op: 'hideGroups', groups: ids, hidden })
    );
  const hideChannel = (row: ArrangeRow) =>
    flips.during(
      [row.id],
      !row.hidden,
      change({ op: 'hideChannels', channels: [row.id], hidden: !row.hidden })
    );
  const act = (run: () => void) => () => {
    setOptions(null);
    run();
  };
  const own = groups.find((g) => g.id === group)?.own ?? false;
  const leaveUp = () => {
    const button = root.current?.querySelector<HTMLElement>(
      '[data-ui=filter-bar] button'
    );
    if (button) focusOn(button);
    else move('up');
  };
  const groupName = groups.find((g) => g.id === group)?.name ?? t`All channels`;
  const optionsChannel = channels.find((c) => c.Id === options?.row.id);
  const copiesCount = (optionsChannel && marksOf(optionsChannel).copies) ?? 1;
  const allShown = groups.every((g) => !g.hidden);

  return (
    <div
      ref={root}
      data-ui="arrange-channels"
      className={cn(
        'relative z-[1] flex flex-col gap-4 px-4 pb-4 lg:ps-0 lg:pe-10',
        PAGE_TOP,
        FIT_WINDOW
      )}
    >
      <PageHeader
        title={t`Arrange channels`}
        bar={
          <>
            {!wide && (
              <FilterChip
                name="group"
                label={t`Group`}
                bare
                sections={[
                  {
                    options: [
                      { value: ALL, label: t`All channels` },
                      ...groups.map((g) => ({ value: g.id, label: g.name })),
                    ],
                  },
                ]}
                value={group}
                onChange={setPicked}
              />
            )}
            <BarButton
              icon={<BiPlus />}
              onClick={() => openLayoutDialog({ kind: 'new-group' })}
            >
              <Trans>New group</Trans>
            </BarButton>
            {groups.length > 0 && (
              <BarButton
                icon={allShown ? <BiHide /> : <BiShow />}
                onClick={() => hideGroups(null, allShown)}
              >
                {allShown ? t`Hide all groups` : t`Show all groups`}
              </BarButton>
            )}
            <BarButton
              icon={merged ? <BiLayerMinus /> : <BiLayer />}
              onClick={() => void change({ op: 'mergeCopies', merge: !merged })}
            >
              {merged ? t`List every copy` : t`Merge copies`}
            </BarButton>
            {merged && compares && (
              <BarButton
                icon={<BiDuplicate />}
                onClick={() => setComparing(true)}
              >
                <Trans>Possible duplicates</Trans>
              </BarButton>
            )}
            <BarButton
              icon={<BiPulse />}
              onClick={() =>
                quality.check?.running ? quality.stop() : setChecking(true)
              }
            >
              {!quality.check?.running
                ? t`Check quality`
                : quality.check.waiting
                  ? t`Paused at ${checked} of ${toCheck}`
                  : t`Checking ${checked} of ${toCheck}`}
            </BarButton>
            <BarButton icon={<BiReset />} onClick={() => setResetting(true)}>
              <Trans>Start over</Trans>
            </BarButton>
          </>
        }
      />
      <p className="text-sm text-[--muted]">
        {tvLayout() ? (
          <Trans>
            Press OK on a row to move, hide or rename it. Left goes to the
            groups, and right to their channels.
          </Trans>
        ) : (
          <Trans>
            Press a row to hide or show it. Hold it to move, rename or group it.
          </Trans>
        )}
      </p>
      <div className="flex min-h-0 flex-1 gap-6">
        {wide && (
          <div
            data-list="groups"
            className="flex min-h-0 w-72 flex-none flex-col gap-2"
          >
            <button
              type="button"
              onClick={() => setPicked(ALL)}
              aria-pressed={group === ALL}
              className={cn(
                'flex h-11 flex-none items-center rounded-lg px-4 text-start text-sm font-medium hover:bg-white/10',
                group === ALL && 'bg-white/[0.07]'
              )}
            >
              <Trans>All channels</Trans>
            </button>
            <ArrangeList
              className="min-h-0 flex-1"
              label={t`Groups`}
              rows={groups.map(groupRow)}
              current={group}
              carry={carryGroup}
              onCarried={() => setCarryGroup(undefined)}
              onActive={(row) => setPicked(row.id)}
              onToggle={(row) => hideGroups([row.id], !row.hidden)}
              onMove={(row, to) =>
                change({ op: 'moveGroup', group: row.id, to })
              }
              onOptions={(row) => setOptions({ kind: 'group', row })}
              onSide={(side) =>
                side === 'right' ? focusList('channels') : move('left')
              }
              onLeaveUp={() => move('up')}
            />
          </div>
        )}
        <div
          data-list="channels"
          data-nav-start
          className="flex min-h-0 min-w-0 flex-1 flex-col gap-2"
        >
          {wide && (
            <h2 className="flex h-11 flex-none items-center truncate px-4 text-base font-semibold">
              {groupName}
            </h2>
          )}
          {pages.isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="h-11 w-full rounded-lg" />
              ))}
            </div>
          ) : channels.length ? (
            <ArrangeList
              key={group}
              className="min-h-0 flex-1"
              label={t`Channels`}
              rows={channels.map(channelRow)}
              carry={carryChannel}
              onCarried={() => setCarryChannel(undefined)}
              onToggle={hideChannel}
              onMove={(row, to) =>
                change({ op: 'moveChannel', group, channel: row.id, to })
              }
              onOptions={(row) => setOptions({ kind: 'channel', row })}
              onSide={(side) => {
                if (side === 'left' && !focusList('groups')) move('left');
              }}
              onNearEnd={() => {
                if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
              }}
              onLeaveUp={leaveUp}
            />
          ) : (
            <p className="p-4 text-[--muted]">
              {own ? (
                <Trans>
                  Empty so far. Hold a channel in another group to add it here.
                </Trans>
              ) : (
                <Trans>No channels in this group.</Trans>
              )}
            </p>
          )}
        </div>
      </div>
      <Modal
        data-ui="dialog"
        data-name="arrange-options"
        open={!!options}
        onOpenChange={(open) => !open && setOptions(null)}
        title={options?.row.name}
        contentClass="max-w-sm"
      >
        {options?.kind === 'channel' && (
          <div className="space-y-1">
            <Option
              icon={<BiMove />}
              onPress={act(() => setCarryChannel(options.row.id))}
            >
              <Trans>Move</Trans>
            </Option>
            <Option
              icon={<BiVerticalTop />}
              onPress={act(
                () =>
                  void change({
                    op: 'moveChannel',
                    group,
                    channel: options.row.id,
                    to: 0,
                  })
              )}
            >
              <Trans>Move to the top</Trans>
            </Option>
            <Option
              icon={<BiEditAlt />}
              onPress={act(() => {
                const channel = channels.find((c) => c.Id === options.row.id);
                if (channel)
                  openLayoutDialog({ kind: 'rename-channel', channel });
              })}
            >
              <Trans>Rename</Trans>
            </Option>
            <Option
              icon={<BiFolderPlus />}
              onPress={act(() => {
                const channel = channels.find((c) => c.Id === options.row.id);
                if (channel) openLayoutDialog({ kind: 'groups', channel });
              })}
            >
              <Trans>Add to a group</Trans>
            </Option>
            {own && (
              <Option
                icon={<BiTrash />}
                onPress={act(
                  () =>
                    void change({
                      op: 'groupChannel',
                      group,
                      channel: options.row.id,
                      member: false,
                    })
                )}
              >
                <Trans>Take out of this group</Trans>
              </Option>
            )}
            {merged && (
              <Option
                icon={<BiLayer />}
                onPress={act(() =>
                  setCopiesOf(channels.find((c) => c.Id === options.row.id))
                )}
              >
                {copiesCount > 1 ? t`Copies (${copiesCount})` : t`Copies`}
              </Option>
            )}
            <Option
              icon={options.row.hidden ? <BiShow /> : <BiHide />}
              onPress={act(() => hideChannel(options.row))}
            >
              {options.row.hidden ? t`Show` : t`Hide`}
            </Option>
          </div>
        )}
        {options?.kind === 'group' && (
          <div className="space-y-1">
            <Option
              icon={<BiMove />}
              onPress={act(() => setCarryGroup(options.row.id))}
            >
              <Trans>Move</Trans>
            </Option>
            <Option
              icon={<BiVerticalTop />}
              onPress={act(
                () =>
                  void change({
                    op: 'moveGroup',
                    group: options.row.id,
                    to: 0,
                  })
              )}
            >
              <Trans>Move to the top</Trans>
            </Option>
            <Option
              icon={<BiEditAlt />}
              onPress={act(() => {
                const found = groups.find((g) => g.id === options.row.id);
                if (found)
                  openLayoutDialog({ kind: 'rename-group', group: found });
              })}
            >
              <Trans>Rename</Trans>
            </Option>
            <Option
              icon={options.row.hidden ? <BiShow /> : <BiHide />}
              onPress={act(() =>
                hideGroups([options.row.id], !options.row.hidden)
              )}
            >
              {options.row.hidden ? t`Show` : t`Hide`}
            </Option>
            {options.row.id.startsWith('own:') && (
              <Option
                icon={<BiTrash />}
                onPress={act(
                  () =>
                    void change({ op: 'deleteGroup', group: options.row.id })
                )}
              >
                <Trans>Delete group</Trans>
              </Option>
            )}
          </div>
        )}
      </Modal>
      <AlikeDialog open={comparing} onClose={() => setComparing(false)} />
      <CopiesDialog channel={copiesOf} onClose={() => setCopiesOf(undefined)} />
      <Modal
        data-ui="dialog"
        data-name="check-quality"
        open={checking}
        onOpenChange={setChecking}
        title={t`Check the quality of ${groupName}?`}
        description={t`The server opens each channel for a few seconds to see its real picture. It takes one connection from your provider while it runs, starts with the sports channels, and skips any it checked this week. A long list takes hours, and you can close the app meanwhile.`}
        contentClass="max-w-md"
        footer={
          <>
            <Button
              intent="gray-outline"
              className="rounded-full"
              onClick={() => setChecking(false)}
            >
              <Trans>Cancel</Trans>
            </Button>
            <Button
              intent="white"
              className="rounded-full"
              onClick={() => {
                setChecking(false);
                quality.start(group, anyway);
              }}
            >
              <Trans>Check</Trans>
            </Button>
          </>
        }
      >
        <Switch
          side="right"
          label={t`Carry on while something plays`}
          help={t`Needs a connection to spare from your provider. Off, it pauses whenever anyone watches anything.`}
          value={anyway}
          onValueChange={setAnyway}
        />
      </Modal>
      <Modal
        data-ui="dialog"
        data-name="arrange-reset"
        open={resetting}
        onOpenChange={setResetting}
        title={t`Start over?`}
        description={t`Every channel and group goes back to how your provider has it, and your own groups are deleted.`}
        contentClass="max-w-md"
        footer={
          <>
            <Button
              intent="gray-outline"
              className="rounded-full"
              onClick={() => setResetting(false)}
            >
              <Trans>Cancel</Trans>
            </Button>
            <Button
              intent="alert"
              className="rounded-full"
              onClick={() => {
                setResetting(false);
                void change({ op: 'reset' });
              }}
            >
              <Trans>Start over</Trans>
            </Button>
          </>
        }
      />
    </div>
  );
}
