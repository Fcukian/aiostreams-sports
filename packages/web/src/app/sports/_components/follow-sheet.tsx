import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiCheck, BiPlus } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { Modal } from '@aiostreams/ui/modal';
import { LoadingSpinner } from '@aiostreams/ui/loading-spinner';
import { TextInput } from '@aiostreams/ui/text-input';
import { cn } from '@aiostreams/ui/core/styling';
import { FilterChip } from '@/components/filter-bar';
import { PillTabs } from '@/components/pill-tabs';
import {
  useTeams,
  type Follows,
  type SportsLeague,
  type SportsTeam,
} from '@/features/sports/sports';
import { Crest } from './game-card';

function Choice({
  chosen,
  onPress,
  children,
}: {
  chosen: boolean;
  onPress(): void;
  children: React.ReactNode;
}) {
  const Mark = chosen ? BiCheck : BiPlus;
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onPress}
      className={cn(
        'flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-start transition-colors hover:bg-white/10',
        chosen ? 'bg-white/10' : 'bg-white/[0.03]'
      )}
    >
      {children}
      <Mark
        className={cn(
          'ms-auto size-5 flex-none',
          chosen ? 'text-green-300' : 'text-[--muted]'
        )}
        aria-hidden
      />
    </button>
  );
}

/** Players, fighters and events, found where the guide names them. */
function Names({
  names,
  onToggle,
}: {
  names: string[];
  onToggle(name: string): void;
}) {
  const [name, setName] = React.useState('');
  const typed = name.trim();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (typed.length > 2 && !names.includes(typed)) onToggle(typed);
        setName('');
      }}
    >
      <p className="text-sm text-[--muted]">
        <Trans>
          A player, driver, fighter or event, as Luke Littler. Live programmes
          whose guide names them show in My sports.
        </Trans>
      </p>
      <div className="flex items-center gap-2">
        <TextInput
          value={name}
          onValueChange={setName}
          placeholder={t`Name to follow`}
          aria-label={t`Name to follow`}
          fieldClass="max-w-xs"
        />
        <Button
          type="submit"
          intent="white"
          className="rounded-full"
          disabled={typed.length < 3}
        >
          <Trans>Follow</Trans>
        </Button>
      </div>
      <div className={GRID}>
        {names.map((followed) => (
          <Choice key={followed} chosen onPress={() => onToggle(followed)}>
            <span className="truncate">{followed}</span>
          </Choice>
        ))}
      </div>
    </form>
  );
}

const GRID = 'grid gap-2 sm:grid-cols-2';

export function bySport(leagues: SportsLeague[]): [string, SportsLeague[]][] {
  const groups = new Map<string, SportsLeague[]>();
  for (const league of leagues)
    groups.set(league.sport, [...(groups.get(league.sport) ?? []), league]);
  return [...groups];
}

export function FollowSheet({
  open,
  onClose,
  leagues,
  follows,
  onToggleTeam,
  onToggleLeague,
  onToggleName,
}: {
  open: boolean;
  onClose(): void;
  leagues: SportsLeague[];
  follows: Follows;
  onToggleTeam(team: SportsTeam): void;
  onToggleLeague(id: string): void;
  onToggleName(name: string): void;
}) {
  const [tab, setTab] = React.useState<'teams' | 'leagues' | 'names'>('teams');
  const [picked, setPicked] = React.useState('soccer/eng.1');
  const [term, setTerm] = React.useState('');
  const teams = useTeams(open && tab === 'teams' ? picked : undefined);
  const shown = (teams.data ?? []).filter((team) =>
    team.name.toLowerCase().includes(term.trim().toLowerCase())
  );
  const withTeams = leagues.filter((l) => !l.event);
  const has = (team: SportsTeam) => follows.teams.some((f) => f.id === team.id);
  return (
    <Modal
      data-ui="dialog"
      data-name="follow"
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t`What you follow`}
      contentClass="max-w-3xl"
    >
      <div className="space-y-4">
        <PillTabs
          name="follow"
          pick="press"
          options={[
            { value: 'teams' as const, label: t`Teams` },
            { value: 'leagues' as const, label: t`Leagues` },
            { value: 'names' as const, label: t`Names` },
          ]}
          value={tab}
          onChange={setTab}
        />
        {tab === 'names' ? (
          <Names names={follows.names ?? []} onToggle={onToggleName} />
        ) : tab === 'leagues' ? (
          <div className="max-h-[55dvh] space-y-5 overflow-y-auto p-1">
            {bySport(leagues).map(([sport, list]) => (
              <section key={sport} className="space-y-2">
                <h3 className="font-semibold">{sport}</h3>
                <div className={GRID}>
                  {list.map((league) => (
                    <Choice
                      key={league.id}
                      chosen={follows.leagues.includes(league.id)}
                      onPress={() => onToggleLeague(league.id)}
                    >
                      <span className="truncate">{league.name}</span>
                    </Choice>
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <FilterChip
                name="league"
                label={t`League`}
                bare
                sections={bySport(withTeams).map(([title, list]) => ({
                  title,
                  options: list.map((l) => ({ value: l.id, label: l.name })),
                }))}
                value={picked}
                onChange={setPicked}
              />
              <TextInput
                value={term}
                onValueChange={setTerm}
                placeholder={t`Find a team`}
                aria-label={t`Find a team`}
                fieldClass="max-w-xs"
              />
            </div>
            <div className="max-h-[50dvh] overflow-y-auto p-1">
              {teams.isLoading ? (
                <LoadingSpinner />
              ) : teams.isError ? (
                <p className="text-[--muted]">
                  <Trans>Could not load this league's teams.</Trans>
                </p>
              ) : shown.length ? (
                <div className={GRID}>
                  {shown.map((team) => (
                    <Choice
                      key={team.id}
                      chosen={has(team)}
                      onPress={() => onToggleTeam(team)}
                    >
                      <Crest side={team} />
                      <span className="truncate">{team.name}</span>
                    </Choice>
                  ))}
                </div>
              ) : (
                <p className="text-[--muted]">
                  <Trans>No teams found.</Trans>
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
