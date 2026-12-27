import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiPlay } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { Modal } from '@aiostreams/ui/modal';
import { useSession } from '@/lib/jellyfin/session';
import {
  rememberChannel,
  dropReminders,
  remindersOf,
  noteTold,
  moveReminder,
  type Reminder,
} from './live-tv';
import { playbackNow, titleOf } from '@/lib/playback/session';
import { party } from '@/lib/party/party';
import { clockTime } from '@/lib/format';
import { navigate, to } from '@/lib/paths';
import { toast } from '@/lib/toast';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { useVersionPicker } from '@/features/versions/version-picker';
import { sportsPrefsOf } from '@/features/sports/prefs';
import { noteWatching } from '@/features/sports/watching';
import { useGameLookup } from '@/features/sports/sports';

/** A reminder shows this long before its programme starts, and until this long after. */
const EARLY_MS = 60_000;
const LATE_MS = 10 * 60_000;
const CHECK_MS = 15_000;
/** Put back by less than this, a game is as good as on time. */
const MOVED_MS = 3 * 60_000;
/** Time to say no before the channel changes. */
const COUNTDOWN_S = 10;

/** One nobody answers goes by itself. */
const UNANSWERED_MS = 2 * 60_000;

interface Due extends Reminder {
  /** Goes to its channel once the countdown runs out. */
  counting?: boolean;
}

/** Asks whether to watch a programme or game as it starts, or goes to it, while the app is open. */
export function ReminderHost() {
  const { user } = useSession();
  const userId = user.Id!;
  const picker = useVersionPicker();
  const lookUp = useGameLookup();
  const [due, setDue] = React.useState<Due | null>(null);
  const [left, setLeft] = React.useState(COUNTDOWN_S);
  const latest = React.useRef({ due, lookUp });
  latest.current = { due, lookUp };

  React.useEffect(() => {
    let busy = false;
    let gone = false;
    /** The reminder as it stands now, or null where there is nothing left to say. */
    const settle = async (r: Reminder): Promise<Due | null> => {
      if (!r.game) return r;
      const { title } = r;
      const found = await latest.current
        .lookUp(r.game, r.start)
        .catch(() => undefined);
      // Without an answer the reminder still stands as it was set.
      if (!found)
        return {
          ...r,
          counting: r.switches && !!r.channelId && !party.state(),
        };
      const { game, channels } = found;
      if (game.off || game.state === 'post') {
        toast(game.off ? t`${title} was called off` : t`${title} is over`);
        return null;
      }
      if (game.state === 'pre' && game.start - r.start > MOVED_MS) {
        moveReminder(userId, r.id, game.start);
        const time = clockTime(game.start);
        toast(t`${title} now starts at ${time}`);
        return null;
      }
      const picked = channels.find((c) => c.channel.Id === r.channelId);
      const best = r.channelId ? picked : channels[0];
      return {
        ...r,
        channelId: r.channelId || best?.channel.Id || '',
        channelName: r.channelName || best?.channel.Name || '',
        // A channel that only might have it isn't worth leaving another for.
        counting:
          r.switches &&
          (!!r.channelId || best?.kind === 'showing') &&
          !party.state(),
      };
    };
    const check = async () => {
      const open = latest.current.due;
      if (busy || open?.counting) return;
      const now = Date.now();
      const early = sportsPrefsOf(userId).remindMinutes * 60_000;
      const current = remindersOf(userId);
      const kept = current.filter((r) => r.start + LATE_MS >= now);
      if (kept.length !== current.length)
        dropReminders(
          userId,
          current.filter((r) => !kept.includes(r)).map((r) => r.id)
        );
      const ready = kept.find(
        (r) =>
          r.start - (r.game && !r.told ? early : EARLY_MS) <= now &&
          // Time to switch, whatever is still asked.
          (!open || (r.told && r.switches))
      );
      if (!ready) return;
      busy = true;
      noteTold(userId, ready, true);
      const settled = await settle(ready);
      busy = false;
      const ahead =
        !!settled?.game && !ready.told && settled.start - now > EARLY_MS * 1.5;
      const next = settled && ahead ? { ...settled, counting: false } : settled;
      if (settled && ahead && ready.switches) noteTold(userId, ready, false);
      // Already on that channel, there is nothing to ask.
      if (
        gone ||
        !next ||
        // It was told of, and what it would switch to isn't sure any more.
        (ready.told && !next.counting) ||
        (next.channelId && titleOf(playbackNow())?.itemId === next.channelId)
      )
        return;
      setLeft(COUNTDOWN_S);
      setDue(next);
    };
    void check();
    const timer = setInterval(() => void check(), CHECK_MS);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [userId]);

  // Kept as it was while the dialog fades.
  const last = React.useRef<Due | null>(null);
  if (due) last.current = due;
  const shown = due ?? last.current;
  const at = shown ? clockTime(shown.start) : '';
  const channelName = shown?.channelName ?? '';
  React.useEffect(() => {
    if (!due || due.counting) return;
    const timer = setTimeout(() => setDue(null), UNANSWERED_MS);
    return () => clearTimeout(timer);
  }, [due]);
  const dontSwitch = () => {
    if (due) noteTold(userId, due, true);
    setDue(null);
  };
  const watch = () => {
    if (!due) return;
    const channel = {
      Id: due.channelId,
      Name: due.channelName,
      Type: 'TvChannel',
    } as BaseItemDto;
    dontSwitch();
    if (due.game)
      noteWatching({ ...due.game, start: due.start }, due.channelId);
    rememberChannel(due.channelId);
    picker.play(channel);
  };
  const go = React.useRef(watch);
  go.current = watch;
  const counting = !!due?.counting;
  React.useEffect(() => {
    if (!counting) return;
    const timer = setInterval(() => setLeft((s) => s - 1), 1_000);
    return () => clearInterval(timer);
  }, [counting]);
  React.useEffect(() => {
    if (counting && left <= 0) go.current();
  }, [counting, left]);

  return (
    <Modal
      data-ui="dialog"
      data-name="reminder"
      open={!!due}
      onOpenChange={(open) => !open && setDue(null)}
      title={shown?.title}
      description={
        !shown
          ? undefined
          : shown.counting
            ? t`Switching to ${channelName} in ${left}`
            : channelName && shown.switches && shown.start > Date.now()
              ? t`${at} on ${channelName}. It switches there by itself.`
              : channelName
                ? t`${at} on ${channelName}`
                : t`${at}. None of your channels name it yet.`
      }
      contentClass="max-w-md"
      footer={
        <>
          <Button
            intent="gray-outline"
            className="rounded-full"
            onClick={dontSwitch}
          >
            {shown?.counting || shown?.switches ? t`Don't switch` : t`Dismiss`}
          </Button>
          {shown?.channelId ? (
            <Button
              data-name="watch"
              intent="white"
              className="rounded-full"
              leftIcon={<BiPlay />}
              autoFocus
              onClick={watch}
            >
              {shown?.counting ? t`Switch now` : t`Watch`}
            </Button>
          ) : (
            <Button
              intent="white"
              className="rounded-full"
              autoFocus
              onClick={() => {
                setDue(null);
                navigate(to.sports());
              }}
            >
              <Trans>Open Sports</Trans>
            </Button>
          )}
        </>
      }
    />
  );
}
