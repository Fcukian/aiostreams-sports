import { t } from '@lingui/core/macro';
import React from 'react';
import { BiMicrophone } from 'react-icons/bi';
import { IconButton } from '@aiostreams/ui/button';
import { tvLayout } from '@/lib/device';
import { currentHost, type Hearing } from '@/lib/hosts';
import { useAction } from '@/lib/input';
import { toast } from '@/lib/toast';

/** Offers the suggestions on the on-screen keyboard too, where a remote can reach them while typing. */
export function useKeyboardCompletions(names: string[]) {
  const show = currentHost().keyboardCompletions;
  const key = names.join('\n');
  React.useEffect(() => {
    show?.(key ? key.split('\n') : []);
  }, [show, key]);
  React.useEffect(() => () => show?.([]), [show]);
}

/** A microphone for a search, where the device hears; TVs begin on it unless `quiet`. */
export function useVoice(
  onHeard: (heard: string) => void,
  onWords: (words: string) => void,
  quiet = false
) {
  const listen = currentHost().listen;
  const [hearing, setHearing] = React.useState<Hearing | null>(null);
  const listening = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => listening.current?.abort(), []);
  useAction(
    'back',
    () => {
      listening.current?.abort();
    },
    !!hearing
  );
  if (!listen) return null;
  const toggle = () => {
    if (listening.current) return listening.current.abort();
    const current = new AbortController();
    listening.current = current;
    setHearing({ level: 0, text: null });
    listen({
      hearing: (heard) => {
        setHearing(heard);
        if (heard.text) onWords(heard.text);
      },
      signal: current.signal,
    })
      .then((heard) => heard && onHeard(heard))
      .catch((e: Error) => toast(e.message))
      .finally(() => {
        listening.current = null;
        setHearing(null);
      });
  };
  const button = (
    <div className="relative flex-none">
      {hearing && (
        <span
          aria-hidden
          className="absolute inset-0 rounded-full bg-brand-500/40 transition-transform duration-100"
          style={{ transform: `scale(${1 + hearing.level * 0.6})` }}
        />
      )}
      <IconButton
        data-ui="search-voice"
        data-listening={!!hearing || undefined}
        autoFocus={!quiet && tvLayout()}
        intent={hearing ? 'primary' : 'gray-subtle'}
        className="relative rounded-full"
        icon={<BiMicrophone className="text-xl" />}
        aria-label={hearing ? t`Stop listening` : t`Search by voice`}
        aria-pressed={!!hearing}
        onClick={toggle}
      />
    </div>
  );
  return { hearing, button };
}
