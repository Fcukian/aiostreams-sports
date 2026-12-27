import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import {
  BiEditAlt,
  BiFolderPlus,
  BiHide,
  BiMove,
  BiPlus,
  BiCheck,
} from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import {
  ContextMenuItem,
  ContextMenuSeparator,
} from '@aiostreams/ui/context-menu';
import { Modal } from '@aiostreams/ui/modal';
import { TextInput } from '@aiostreams/ui/text-input';
import { cn } from '@aiostreams/ui/core/styling';
import { useFeature } from '@/lib/jellyfin/server-info';
import { createLive, useLive } from '@/lib/live-value';
import { navigate, to } from '@/lib/paths';
import { toast } from '@/lib/toast';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { ALL, FAVOURITES, lastGroup, RECENT } from './live-tv';
import { useChangeLayout, useLayoutGroups, type LiveGroup } from './layout';

type Dialog =
  | { kind: 'rename-channel'; channel: BaseItemDto }
  | { kind: 'rename-group'; group: LiveGroup }
  | { kind: 'new-group'; channel?: BaseItemDto }
  | { kind: 'groups'; channel: BaseItemDto };

const dialog = createLive<Dialog | null>(null);
export const openLayoutDialog = (next: Dialog) => dialog.set(next);
const close = () => dialog.set(null);

/** What a channel's menu offers for arranging it. */
export function ChannelMenuEntries({ channel }: { channel: BaseItemDto }) {
  const offered = useFeature('liveLayout');
  const change = useChangeLayout();
  if (!offered) return null;
  const name = channel.Name ?? '';
  const group = lastGroup();
  const hide = async () => {
    const channels = [channel.Id!];
    if (await change({ op: 'hideChannels', channels, hidden: true }))
      toast(t`${name} is hidden`, {
        action: {
          label: t`Undo`,
          onClick: () =>
            void change({ op: 'hideChannels', channels, hidden: false }),
        },
      });
  };
  return (
    <>
      <ContextMenuSeparator />
      <ContextMenuItem
        data-name="add-to-group"
        onSelect={() => openLayoutDialog({ kind: 'groups', channel })}
      >
        <BiFolderPlus /> <Trans>Add to a group</Trans>
      </ContextMenuItem>
      <ContextMenuItem
        data-name="rename"
        onSelect={() => openLayoutDialog({ kind: 'rename-channel', channel })}
      >
        <BiEditAlt /> <Trans>Rename</Trans>
      </ContextMenuItem>
      <ContextMenuItem
        data-name="move"
        onSelect={() =>
          navigate(
            to.arrangeChannels(
              group === FAVOURITES || group === RECENT ? ALL : group,
              channel.Id!
            )
          )
        }
      >
        <BiMove /> <Trans>Move</Trans>
      </ContextMenuItem>
      <ContextMenuItem data-name="hide" onSelect={() => void hide()}>
        <BiHide /> <Trans>Hide channel</Trans>
      </ContextMenuItem>
    </>
  );
}

function NameForm({
  initial,
  label,
  onSave,
  onReset,
}: {
  initial: string;
  label: string;
  onSave(name: string): void;
  /** Goes back to the addon's own name. */
  onReset?: () => void;
}) {
  const [name, setName] = React.useState(initial);
  const ready = !!name.trim();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onSave(name.trim());
      }}
    >
      <TextInput
        autoFocus
        value={name}
        onValueChange={setName}
        maxLength={80}
        aria-label={label}
      />
      <div className="flex flex-wrap justify-end gap-2">
        {onReset && (
          <Button
            type="button"
            intent="gray-outline"
            className="rounded-full"
            onClick={onReset}
          >
            <Trans>Original name</Trans>
          </Button>
        )}
        <Button
          type="submit"
          intent="white"
          className="rounded-full"
          disabled={!ready}
        >
          <Trans>Save</Trans>
        </Button>
      </div>
    </form>
  );
}

const ROW =
  'flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-start transition-colors hover:bg-white/10';

function OwnGroups({ channel }: { channel: BaseItemDto }) {
  const own = (useLayoutGroups().data ?? []).filter((g) => g.own);
  const change = useChangeLayout();
  const name = channel.Name ?? '';
  return (
    <div className="space-y-1">
      {own.map((group) => (
        <button
          key={group.id}
          type="button"
          className={cn(ROW, 'bg-white/[0.03]')}
          onClick={() => {
            close();
            void change({
              op: 'groupChannel',
              group: group.id,
              channel: channel.Id!,
              member: true,
            }).then((done) => {
              const groupName = group.name;
              if (done) toast.success(t`${name} is in ${groupName}`);
            });
          }}
        >
          <BiCheck className="size-5 flex-none opacity-0" aria-hidden />
          <span className="truncate">{group.name}</span>
        </button>
      ))}
      <button
        type="button"
        className={ROW}
        onClick={() => openLayoutDialog({ kind: 'new-group', channel })}
      >
        <BiPlus className="size-5 flex-none" aria-hidden />
        <Trans>New group</Trans>
      </button>
    </div>
  );
}

function titleOf(open: Dialog): string {
  switch (open.kind) {
    case 'rename-channel':
      return t`Rename channel`;
    case 'rename-group':
      return t`Rename group`;
    case 'new-group':
      return t`New group`;
    case 'groups':
      return t`Add to a group`;
  }
}

/** The one place these open, so a menu that closes doesn't take them with it. */
export function LayoutDialogs() {
  const open = useLive(dialog);
  const change = useChangeLayout();
  // Kept while it closes, so its words don't go before it does.
  const last = React.useRef<Dialog | null>(null);
  if (open) last.current = open;
  const shown = open ?? last.current;
  const save = (edit: Parameters<typeof change>[0]) => {
    close();
    void change(edit);
  };
  return (
    <Modal
      data-ui="dialog"
      data-name="live-layout"
      open={!!open}
      onOpenChange={(next) => !next && close()}
      title={shown ? titleOf(shown) : undefined}
      contentClass="max-w-md"
    >
      {shown?.kind === 'rename-channel' && (
        <NameForm
          key={shown.channel.Id}
          initial={shown.channel.Name ?? ''}
          label={t`Channel name`}
          onSave={(name) =>
            save({ op: 'renameChannel', channel: shown.channel.Id!, name })
          }
          onReset={() =>
            save({
              op: 'renameChannel',
              channel: shown.channel.Id!,
              name: null,
            })
          }
        />
      )}
      {shown?.kind === 'rename-group' && (
        <NameForm
          key={shown.group.id}
          initial={shown.group.name}
          label={t`Group name`}
          onSave={(name) =>
            save({ op: 'renameGroup', group: shown.group.id, name })
          }
          onReset={
            shown.group.own
              ? undefined
              : () =>
                  save({
                    op: 'renameGroup',
                    group: shown.group.id,
                    name: null,
                  })
          }
        />
      )}
      {shown?.kind === 'new-group' && (
        <NameForm
          key="new"
          initial=""
          label={t`Group name`}
          onSave={(name) =>
            save({ op: 'addGroup', name, channel: shown.channel?.Id })
          }
        />
      )}
      {shown?.kind === 'groups' && <OwnGroups channel={shown.channel} />}
    </Modal>
  );
}
