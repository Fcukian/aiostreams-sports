import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '@aiostreams/ui/modal';
import { LoadingSpinner } from '@aiostreams/ui/loading-spinner';
import { TextInput } from '@aiostreams/ui/text-input';
import { PillTabs } from '@/components/pill-tabs';
import { useSession } from '@/lib/jellyfin/session';
import { useKey } from '@/lib/jellyfin/queries';
import type { BaseItemDto, BaseItemDtoQueryResult } from '@/lib/jellyfin/types';
import { ChannelMarks } from '@/features/live-tv/channel-marks';
import { toast } from '@/lib/toast';
import { useFixChannel, type SportsGame } from '@/features/sports/sports';

function useFoundChannels(term: string) {
  const { client, user } = useSession();
  const search = React.useDeferredValue(term.trim());
  return useQuery({
    queryKey: [...useKey(), 'live-channels', 'search', search],
    queryFn: ({ signal }) =>
      client.get<BaseItemDtoQueryResult>(
        '/Items',
        {
          userId: user.Id,
          SearchTerm: search,
          Recursive: true,
          IncludeItemTypes: 'TvChannel',
          Limit: 30,
        },
        signal
      ),
    enabled: search.length > 1,
  });
}

type For = 'game' | 'home' | 'away' | 'league';

/** Picks the channel that shows a game, and whether its team's or league's from now on. */
export function FixDialog({
  game,
  league,
  onClose,
}: {
  game: SportsGame | undefined;
  league: string;
  onClose(): void;
}) {
  const fix = useFixChannel();
  const [term, setTerm] = React.useState('');
  const [scope, setScope] = React.useState<For>('game');
  const found = useFoundChannels(term);
  const id = game?.id;
  React.useEffect(() => {
    setTerm('');
    setScope('game');
  }, [id]);
  const save = async (channel: BaseItemDto | null) => {
    if (!game) return;
    const target =
      scope === 'game'
        ? { for: 'game' as const, id: game.id, start: game.start }
        : scope === 'league'
          ? { for: 'league' as const, id: game.league }
          : { for: 'team' as const, id: game[scope]!.id };
    try {
      await fix({ ...target, channel: channel?.Id ?? null });
      toast.success(channel ? t`Channel saved` : t`Back to finding it itself`);
      onClose();
    } catch {
      toast.error(t`Could not save that`);
    }
  };
  return (
    <Modal
      data-ui="dialog"
      data-name="fix-channel"
      open={!!game}
      onOpenChange={(open) => !open && onClose()}
      title={t`Fix channel`}
      description={t`Pick the channel that shows it. It goes first from now on.`}
      contentClass="max-w-xl"
    >
      {game && (
        <div className="space-y-4">
          <PillTabs
            name="fix-for"
            pick="press"
            options={[
              { value: 'game' as For, label: t`This game` },
              ...(game.home && game.away
                ? [
                    { value: 'home' as For, label: game.home.shortName },
                    { value: 'away' as For, label: game.away.shortName },
                  ]
                : []),
              { value: 'league' as For, label: league },
            ]}
            value={scope}
            onChange={setScope}
          />
          <TextInput
            autoFocus
            value={term}
            onValueChange={setTerm}
            placeholder={t`Find a channel`}
            aria-label={t`Find a channel`}
          />
          <div className="max-h-[40dvh] overflow-y-auto">
            {found.isLoading ? (
              <LoadingSpinner />
            ) : (
              found.data?.Items?.map((channel) => (
                <button
                  key={channel.Id}
                  type="button"
                  data-ui="fix-option"
                  onClick={() => void save(channel)}
                  className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-start hover:bg-white/10 focus-visible:bg-white/10"
                >
                  <span className="truncate">{channel.Name}</span>
                  <ChannelMarks channel={channel} />
                </button>
              ))
            )}
            {found.data && !found.data.Items?.length && (
              <p className="text-[--muted]">
                <Trans>No channel by that name.</Trans>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void save(null)}
            className="text-sm text-[--muted] underline underline-offset-4 hover:text-white"
          >
            <Trans>Undo an earlier pick</Trans>
          </button>
        </div>
      )}
    </Modal>
  );
}
