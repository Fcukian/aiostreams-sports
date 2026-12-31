import { t } from '@lingui/core/macro';
import React from 'react';
import { cn } from '@aiostreams/ui/core/styling';
import { FilterBar, FilterChip } from '@/components/filter-bar';
import type { TubeFilters } from './search';

/** One of a few in a row, of which one is on. */
export function FilterChipButton({
  on = false,
  onClick,
  children,
}: {
  on?: boolean;
  onClick(): void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      data-ui="tube-chip"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'h-9 max-w-xs flex-none truncate rounded-full px-4 text-sm font-medium transition-colors',
        on ? 'bg-white text-black' : 'bg-white/[0.08] hover:bg-white/[0.14]'
      )}
    >
      {children}
    </button>
  );
}

const ANY = 'any';

/** What YouTube's search can be narrowed to. */
export function SearchFilters({
  value,
  onChange,
}: {
  value: TubeFilters;
  onChange(value: TubeFilters): void;
}) {
  const chip = <K extends keyof TubeFilters>(
    key: K,
    label: string,
    any: string,
    options: [NonNullable<TubeFilters[K]>, string][]
  ) => (
    <FilterChip<string>
      name={`tube-${key}`}
      label={label}
      sections={[
        {
          options: [
            { value: ANY, label: any },
            ...options.map(([value, label]) => ({
              value: value as string,
              label,
            })),
          ],
        },
      ]}
      value={(value[key] as string | undefined) ?? ANY}
      onChange={(next) =>
        onChange({ ...value, [key]: next === ANY ? undefined : next })
      }
    />
  );
  return (
    <FilterBar>
      {chip('kind', t`Type`, t`All`, [
        ['video', t`Videos`],
        ['short', t`Shorts`],
        ['channel', t`Channels`],
        ['playlist', t`Playlists`],
      ])}
      {chip('length', t`Length`, t`Any`, [
        ['short', t`Under 3 minutes`],
        ['medium', t`3 to 20 minutes`],
        ['long', t`Over 20 minutes`],
      ])}
      {chip('posted', t`Posted`, t`Any time`, [
        ['day', t`Today`],
        ['week', t`This week`],
        ['month', t`This month`],
        ['year', t`This year`],
      ])}
      {chip('feature', t`Only`, t`Everything`, [
        ['live', t`Live`],
        // eslint-disable-next-line lingui/no-unlocalized-strings -- as YouTube has it
        ['4k', '4K'],
        // eslint-disable-next-line lingui/no-unlocalized-strings -- as YouTube has it
        ['hd', 'HD'],
        // eslint-disable-next-line lingui/no-unlocalized-strings -- as YouTube has it
        ['hdr', 'HDR'],
        ['subtitles', t`With subtitles`],
      ])}
      {chip('order', t`Order`, t`Best match`, [['popular', t`Most popular`]])}
    </FilterBar>
  );
}
