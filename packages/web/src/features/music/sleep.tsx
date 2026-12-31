import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiCheck, BiMoon } from 'react-icons/bi';
import { LuMoon } from 'react-icons/lu';
import { Modal } from '@aiostreams/ui/modal';
import { cn } from '@aiostreams/ui/core/styling';
import { MenuOption } from '@/components/menu-option';
import { clockTime } from '@/lib/format';
import { sleepAt, useSleep } from '@/lib/playback/sleep';
import { RoundButton } from './controls';
import { setLastSong, useLastSong } from './queue';

const MINUTES = [15, 30, 45, 60, 90];

/** When the music is to stop by itself. */
export function SleepButton() {
  const [open, setOpen] = React.useState(false);
  const sleep = useSleep();
  const last = useLastSong();
  const on = !!sleep || last;
  const time = sleep ? clockTime(sleep.at) : '';
  const pick = (run: () => void) => () => {
    setOpen(false);
    sleepAt(null);
    setLastSong(false);
    run();
  };
  const mark = (picked: boolean) => (picked ? <BiCheck /> : <BiMoon />);
  return (
    <>
      <RoundButton
        label={
          sleep
            ? t`Sleep timer: ${time}`
            : last
              ? t`Sleep timer: end of this song`
              : t`Sleep timer`
        }
        on={on}
        onClick={() => setOpen(true)}
      >
        <LuMoon className={cn(on && 'fill-current')} />
      </RoundButton>
      <Modal
        data-ui="dialog"
        data-name="music-sleep"
        open={open}
        onOpenChange={setOpen}
        title={t`Sleep timer`}
        description={
          sleep
            ? t`The music stops at ${time}.`
            : last
              ? t`The music stops after this song.`
              : t`Stops the music by itself.`
        }
        contentClass="max-w-md"
      >
        <div className="-mx-2">
          {on && (
            <MenuOption icon={<BiMoon />} onPress={pick(() => undefined)}>
              <Trans>Turn off</Trans>
            </MenuOption>
          )}
          {MINUTES.map((minutes) => (
            <MenuOption
              key={minutes}
              icon={mark(sleep?.pick === String(minutes))}
              onPress={pick(() =>
                sleepAt({
                  pick: String(minutes),
                  at: Date.now() + minutes * 60_000,
                })
              )}
            >
              {plural(minutes, { one: '# minute', other: '# minutes' })}
            </MenuOption>
          ))}
          <MenuOption icon={mark(last)} onPress={pick(() => setLastSong(true))}>
            <Trans>End of this song</Trans>
          </MenuOption>
        </div>
      </Modal>
    </>
  );
}
