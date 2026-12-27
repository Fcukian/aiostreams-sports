import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiChevronRight } from 'react-icons/bi';
import { MediaRow } from '@/components/media/media-row';
import { navigate, to } from '@/lib/paths';
import type { SportsGame } from '@/features/sports/sports';

export interface SportsRow {
  id: string;
  title: string;
  /** Why it is here. */
  note: string;
  logo?: React.ReactNode;
  /** Whose table it links to. */
  league?: string;
  games: SportsGame[];
}

/** What is on, else next, else the last there was. */
function opensAt(games: SportsGame[]): number {
  const on = games.findIndex((g) => g.state === 'in');
  const next = on < 0 ? games.findIndex((g) => g.state === 'pre') : on;
  return next < 0 ? games.length - 1 : next;
}

/** A team's or league's games, opened on the game that matters now. */
export function GamesRow({
  row: { id, title, note, logo, league, games },
  hideTable,
  loadingMore,
  children,
}: {
  row: SportsRow;
  hideTable: boolean;
  loadingMore: boolean;
  children: React.ReactNode;
}) {
  return (
    <MediaRow
      id={`sports-${id}`}
      shape="wide"
      itemClass="basis-[min(22rem,86vw)]"
      startIndex={opensAt(games)}
      loadingMore={loadingMore}
      action={
        league &&
        !hideTable && (
          <button
            type="button"
            onClick={() => navigate(to.sports('tables', { league }))}
            className="flex h-10 flex-none items-center gap-1 rounded-full px-4 font-semibold hover:bg-white/10"
          >
            <Trans>Table</Trans>
            <BiChevronRight className="size-5" aria-hidden />
          </button>
        )
      }
      header={
        <div
          data-ui="sports-row-header"
          className="flex min-w-0 items-center gap-3"
        >
          {logo}
          <div className="min-w-0">
            <h2 className="truncate text-xl font-semibold leading-tight">
              {title}
            </h2>
            <p className="truncate text-sm text-[--muted]">{note}</p>
          </div>
        </div>
      }
    >
      {children}
    </MediaRow>
  );
}
