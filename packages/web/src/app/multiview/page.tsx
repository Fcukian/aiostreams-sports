import { t } from '@lingui/core/macro';
import React from 'react';
import { multiviewOffered } from '@/features/multiview/app-screens';
import { useLatest } from '@/hooks/use-latest';
import { goBackInApp, to } from '@/lib/paths';
import { closePlayback } from '@/lib/playback/session';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { toast } from '@/lib/toast';
import type { SportsGame } from '@/features/sports/sports';
import { GamePicker } from './_components/picker';
import { Screens } from './_components/screens';

/** A game on one of the screens, and its channels, the one to play first. */
export interface Pick {
  game: SportsGame;
  channels: BaseItemDto[];
  /** Goes up as its channel is picked by hand. */
  turn: number;
}

/** Up to three games at once, the first the main one. */
export function MultiviewPage({ game }: { game?: string }) {
  const [picks, setPicks] = React.useState<Pick[]>([]);
  const [picking, setPicking] = React.useState(true);
  const leave = () => goBackInApp(to.sports());
  const latest = useLatest(leave);
  const offered = multiviewOffered();
  React.useEffect(() => {
    // Whatever played small would take a connection, and be heard over them.
    closePlayback();
    if (!offered) {
      toast(t`Only the TV app can show several games at once`);
      latest.current();
    }
  }, [offered, latest]);
  if (!offered) return null;
  const choosing = picking || !picks.length;
  return (
    <>
      {picks.length > 0 && (
        <Screens
          picks={picks}
          covered={choosing}
          onChange={setPicks}
          onPick={() => setPicking(true)}
          onLeave={leave}
        />
      )}
      {choosing && (
        <GamePicker
          first={game}
          picks={picks}
          onBack={() => (picks.length ? setPicking(false) : leave())}
          onPicked={(next) => {
            setPicks((was) =>
              next.map(
                (pick) => was.find((p) => p.game.id === pick.game.id) ?? pick
              )
            );
            setPicking(false);
          }}
        />
      )}
    </>
  );
}
