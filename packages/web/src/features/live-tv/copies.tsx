import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BiSolidStar, BiStar } from 'react-icons/bi';
import type { QualityCheck } from '@aiostreams/core';
import { Button } from '@aiostreams/ui/button';
import { LoadingSpinner } from '@aiostreams/ui/loading-spinner';
import { Modal } from '@aiostreams/ui/modal';
import { cn } from '@aiostreams/ui/core/styling';
import { useSession } from '@/lib/jellyfin/session';
import { useKey } from '@/lib/jellyfin/queries';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { toast } from '@/lib/toast';
import { QualityBadge } from './channel-marks';
import { useChangeLayout } from './layout';

interface Copy {
  id: string;
  name: string;
  quality?: string;
  fps?: number;
  measured: boolean;
  surround?: boolean;
  down: boolean;
  first: boolean;
  apart: boolean;
  listed: boolean;
}

/** A station's copies, in the order they are tried. */
export function CopiesDialog({
  channel,
  onClose,
}: {
  channel: BaseItemDto | undefined;
  onClose(): void;
}) {
  const { client } = useSession();
  const key = useKey();
  const change = useChangeLayout();
  const copies = useQuery({
    queryKey: [...key, 'live-channels', 'copies', channel?.Id],
    queryFn: async () =>
      (
        await client.get<{ copies: Copy[] }>('/AIOStreams/LiveTv/Copies', {
          ItemId: channel!.Id,
        })
      ).copies,
    enabled: !!channel,
  });
  return (
    <Modal
      data-ui="dialog"
      data-name="copies"
      open={!!channel}
      onOpenChange={(open) => !open && onClose()}
      title={channel?.Name ?? undefined}
      description={t`The first that works is played. Star one to have it go first.`}
      contentClass="max-w-xl"
    >
      {copies.isLoading ? (
        <LoadingSpinner />
      ) : (
        <ol className="space-y-1">
          {copies.data?.map(({ fps, ...copy }, i) => (
            <li
              key={copy.id}
              data-ui="copy"
              className={cn(
                'flex items-center gap-3 rounded-xl bg-white/[0.03] p-2 ps-3',
                copy.apart && 'opacity-70'
              )}
            >
              <span className="w-4 flex-none text-sm tabular-nums text-[--muted]">
                {copy.apart ? '' : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">
                    {copy.name}
                  </span>
                  {copy.quality && (
                    <QualityBadge
                      quality={copy.quality}
                      measured={copy.measured}
                    />
                  )}
                  {copy.surround && <QualityBadge quality="5.1" />}
                </span>
                <span className="block text-xs text-[--muted]">
                  {copy.apart
                    ? t`Listed by itself`
                    : copy.down
                      ? t`Didn't play lately, so it is tried last`
                      : copy.measured
                        ? fps
                          ? t`Checked, ${fps} frames a second`
                          : t`Checked`
                        : t`Not checked yet`}
                </span>
              </span>
              {!copy.apart && (
                <Button
                  size="sm"
                  intent={copy.first ? 'white' : 'gray-subtle'}
                  className="flex-none rounded-full"
                  aria-pressed={copy.first}
                  leftIcon={copy.first ? <BiSolidStar /> : <BiStar />}
                  onClick={() =>
                    void change({
                      op: 'playFirst',
                      of: channel!.Id!,
                      channel: copy.first ? null : copy.id,
                    })
                  }
                >
                  <Trans>First</Trans>
                </Button>
              )}
              {!copy.listed && (
                <Button
                  size="sm"
                  intent="gray-subtle"
                  className="flex-none rounded-full"
                  onClick={() =>
                    void change({
                      op: 'separate',
                      channel: copy.id,
                      apart: !copy.apart,
                    })
                  }
                >
                  {copy.apart ? t`Merge` : t`Separate`}
                </Button>
              )}
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
}

const POLL_MS = 3_000;
const SHOWN_EACH = 10;

/** Checks what a group's copies really are, on the server. */
export function useQualityCheck() {
  const { client } = useSession();
  const queries = useQueryClient();
  const key = useKey();
  const status = useQuery({
    queryKey: [...key, 'live-check'],
    queryFn: async () =>
      (
        await client.get<{ check: QualityCheck | null }>(
          '/AIOStreams/LiveTv/Check'
        )
      ).check,
    refetchInterval: (query) => (query.state.data?.running ? POLL_MS : false),
  });
  const check = status.data;
  // The badges come as it goes, a few channels at a time.
  const part = Math.floor((check?.done ?? 0) / SHOWN_EACH);
  const { running } = check ?? {};
  React.useEffect(() => {
    if (running && part)
      void queries.invalidateQueries({ queryKey: [...key, 'live-channels'] });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each part
  }, [part, running]);
  const was = React.useRef(false);
  React.useEffect(() => {
    if (was.current && !check?.running) {
      void queries.invalidateQueries({ queryKey: [...key, 'live-channels'] });
      const why = check?.refused;
      if (why)
        toast.error(
          t`The check ended, as several channels in a row didn't open. The last one: ${why}.`
        );
      else if (check) toast.success(t`Channel quality checked`);
    }
    was.current = !!check?.running;
  }, [check, queries, key]);
  const send = async (body: object) => {
    try {
      const { check } = await client.post<{ check: QualityCheck | null }>(
        '/AIOStreams/LiveTv/Check',
        body
      );
      queries.setQueryData([...key, 'live-check'], check);
      if (check && !check.running && !check.total)
        toast(t`Everything here was checked this week`);
    } catch {
      toast.error(t`Could not start the check`);
    }
  };
  return {
    check,
    /** `anyway` carries on while something plays. */
    start: (group: string, anyway: boolean) =>
      void send({ Group: group, Anyway: anyway }),
    stop: () => void send({ Stop: true }),
  };
}
