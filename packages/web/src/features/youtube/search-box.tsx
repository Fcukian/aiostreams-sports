import { t } from '@lingui/core/macro';
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { BiSearch } from 'react-icons/bi';
import { TextInput } from '@aiostreams/ui/text-input';
import { useDebounce } from '@aiostreams/ui/hooks/debounce';
import { BarButton } from '@/components/filter-bar';
import { useKeyboardCompletions, useVoice } from '@/components/voice';

const SHOWN = 8;

/**
 * A search with a microphone, and what others search for that starts the same:
 * above a TV's keyboard as it is typed, and in a row under the field.
 */
export function useSearchBox({
  name,
  term,
  placeholder,
  width,
  suggest,
  onSearch,
}: {
  /** For custom CSS, and to keep one box's suggestions from another's. */
  name: string;
  term: string | undefined;
  placeholder: string;
  width: string;
  suggest(typed: string): Promise<string[]>;
  onSearch(text: string): void;
}) {
  const [typed, setTyped] = React.useState(term ?? '');
  React.useEffect(() => setTyped(term ?? ''), [term]);
  const search = (text: string) => {
    const wanted = text.trim();
    if (!wanted) return;
    setTyped(wanted);
    onSearch(wanted);
  };
  const voice = useVoice(search, setTyped, true);
  const text = useDebounce(typed.trim(), 250);
  const asking = text.length >= 2 && text !== term;
  const suggestions = useQuery({
    queryKey: ['youtube', 'suggest', name, text],
    enabled: asking,
    queryFn: () => suggest(text),
    staleTime: Infinity,
    // Only a help, which older apps can't give.
    retry: false,
  });
  const found = (asking && typed.trim() ? (suggestions.data ?? []) : []).slice(
    0,
    SHOWN
  );
  useKeyboardCompletions(found);
  return {
    field: (
      <>
        <TextInput
          type="search"
          autoComplete="off"
          enterKeyHint="search"
          value={typed}
          onValueChange={setTyped}
          onKeyDown={(e) => e.key === 'Enter' && search(typed)}
          placeholder={voice?.hearing ? t`Listening…` : placeholder}
          leftIcon={<BiSearch className="text-xl" />}
          data-ui={name}
          fieldClass={width}
        />
        {voice?.button}
      </>
    ),
    suggestions: found.length > 0 && (
      <div
        data-ui="search-suggestions"
        data-nav-group
        className="flex flex-wrap gap-2"
      >
        {found.map((each) => (
          <BarButton
            key={each}
            icon={<BiSearch />}
            onClick={() => search(each)}
          >
            {each}
          </BarButton>
        ))}
      </div>
    ),
  };
}
