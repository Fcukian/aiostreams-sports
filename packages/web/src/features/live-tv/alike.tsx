import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@aiostreams/ui/button';
import { LoadingSpinner } from '@aiostreams/ui/loading-spinner';
import { Modal } from '@aiostreams/ui/modal';
import { useSession } from '@/lib/jellyfin/session';
import { useKey } from '@/lib/jellyfin/queries';
import { QualityBadge } from './channel-marks';
import { useChangeLayout } from './layout';

interface Listed {
  id: string;
  name: string;
  number?: string;
  quality?: string;
}
interface Pair {
  channel: Listed;
  other: Listed;
  /** Their guides agree; else there was none to compare. */
  guide: boolean;
}

const idOf = ({ channel, other }: Pair) => `${channel.id}|${other.id}`;

const Name = ({ channel: { name, number, quality } }: { channel: Listed }) => (
  <span className="flex min-w-0 items-center gap-2">
    <span className="w-10 flex-none text-end text-xs tabular-nums text-[--muted]">
      {number}
    </span>
    <span className="min-w-0 truncate text-sm font-medium">{name}</span>
    {quality && <QualityBadge quality={quality} />}
  </span>
);

/** Channels listed apart that may be one, each asked about once. */
export function AlikeDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose(): void;
}) {
  return (
    <Modal
      data-ui="dialog"
      data-name="alike"
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t`Possible duplicates`}
      description={t`These have similar names. Merged, they are listed as one channel, with the others behind it for when the best one is down.`}
      contentClass="max-w-2xl"
    >
      <Pairs />
    </Modal>
  );
}

/** Drawn only while the dialog is open, so each opening asks afresh. */
function Pairs() {
  const { client } = useSession();
  const key = useKey();
  const change = useChangeLayout();
  const [said, setSaid] = React.useState<ReadonlySet<string>>(new Set());
  const pairs = useQuery({
    // Not among the channels' lists, which each merge has read again.
    queryKey: [...key, 'live-alike'],
    queryFn: async () =>
      (await client.get<{ pairs: Pair[] }>('/AIOStreams/LiveTv/Alike')).pairs,
    gcTime: 0,
    staleTime: Infinity,
  });
  const answer = async (pair: Pair, alike: boolean) => {
    const id = idOf(pair);
    setSaid((old) => new Set([...old, id]));
    const saved = await change({
      op: 'alike',
      channel: pair.other.id,
      to: pair.channel.id,
      alike,
    });
    if (!saved) setSaid((old) => new Set([...old].filter((o) => o !== id)));
  };
  const left = pairs.data?.filter((pair) => !said.has(idOf(pair))) ?? [];
  return (
    <>
      {pairs.isLoading ? (
        <div className="flex items-center gap-3 text-sm text-[--muted]">
          <LoadingSpinner className="size-6" />
          <Trans>Comparing their guides…</Trans>
        </div>
      ) : pairs.isError ? (
        <p className="text-sm text-[--muted]">
          <Trans>The guides could not be compared just now.</Trans>
        </p>
      ) : left.length ? (
        <ul className="space-y-2">
          {left.map((pair) => (
            <li
              key={idOf(pair)}
              data-ui="alike"
              className="flex flex-wrap items-center gap-3 rounded-xl bg-white/[0.03] p-3"
            >
              <span className="min-w-0 flex-1 basis-64 space-y-1">
                <Name channel={pair.channel} />
                <Name channel={pair.other} />
                <span className="block ps-12 text-xs text-[--muted]">
                  {pair.guide
                    ? t`The same programmes in the guide`
                    : t`No guide to compare`}
                </span>
              </span>
              <span className="flex flex-none gap-2">
                <Button
                  size="sm"
                  intent="white"
                  className="rounded-full"
                  onClick={() => void answer(pair, true)}
                >
                  <Trans>Merge</Trans>
                </Button>
                <Button
                  size="sm"
                  intent="gray-subtle"
                  className="rounded-full"
                  onClick={() => void answer(pair, false)}
                >
                  <Trans>Keep separate</Trans>
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-[--muted]">
          <Trans>Nothing left to look at.</Trans>
        </p>
      )}
    </>
  );
}
