import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiPencil, BiTrash } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { Modal } from '@aiostreams/ui/modal';
import { TextInput } from '@aiostreams/ui/text-input';

/** Renames or deletes one of the account's own playlists, asking before the latter. */
export function EditPlaylist({
  title,
  onRename,
  onErase,
}: {
  title: string;
  onRename(name: string): Promise<unknown>;
  onErase(): Promise<unknown>;
}) {
  const [asking, setAsking] = React.useState<'name' | 'delete' | null>(null);
  const [name, setName] = React.useState(title);
  const done = () => {
    const next = name.trim();
    if (!next) return;
    setAsking(null);
    if (next !== title) void onRename(next);
  };
  return (
    <>
      <Button
        data-ui="playlist-rename"
        intent="gray-subtle"
        className="rounded-full"
        leftIcon={<BiPencil className="text-xl" />}
        onClick={() => {
          setName(title);
          setAsking('name');
        }}
      >
        <Trans>Rename</Trans>
      </Button>
      <Button
        data-ui="playlist-delete"
        intent="gray-subtle"
        className="rounded-full"
        leftIcon={<BiTrash className="text-xl" />}
        onClick={() => setAsking('delete')}
      >
        <Trans>Delete</Trans>
      </Button>
      <Modal
        data-ui="dialog"
        data-name="rename-playlist"
        open={asking === 'name'}
        onOpenChange={(open) => !open && setAsking(null)}
        title={t`Rename playlist`}
        contentClass="max-w-md"
      >
        <div className="flex gap-2">
          <TextInput
            autoFocus
            value={name}
            onValueChange={setName}
            placeholder={t`Name`}
            onKeyDown={(e) => e.key === 'Enter' && done()}
          />
          <Button
            intent="white"
            className="flex-none rounded-full"
            disabled={!name.trim()}
            onClick={done}
          >
            <Trans>Save</Trans>
          </Button>
        </div>
      </Modal>
      <Modal
        data-ui="dialog"
        data-name="delete-playlist"
        open={asking === 'delete'}
        onOpenChange={(open) => !open && setAsking(null)}
        title={t`Delete “${title}”?`}
        description={t`It goes from this YouTube account for good. What is in it stays on YouTube.`}
        contentClass="max-w-md"
      >
        <div className="flex gap-2">
          <Button
            autoFocus
            intent="gray-subtle"
            className="rounded-full"
            onClick={() => setAsking(null)}
          >
            <Trans>Keep it</Trans>
          </Button>
          <Button
            intent="alert-subtle"
            className="rounded-full"
            onClick={() => {
              setAsking(null);
              void onErase();
            }}
          >
            <Trans>Delete</Trans>
          </Button>
        </div>
      </Modal>
    </>
  );
}
