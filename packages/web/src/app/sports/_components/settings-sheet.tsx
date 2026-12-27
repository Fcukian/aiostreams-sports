import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Modal } from '@aiostreams/ui/modal';
import { Select } from '@aiostreams/ui/select';
import { Switch } from '@/components/switch';
import {
  DELAYS,
  LEADS,
  useSportsPrefs,
  type SportsPrefs,
} from '@/features/sports/prefs';

const ANY = 'any';
const COUNTRIES = ['UK', 'IE', 'US', 'CA', 'AU'];

function delayName(seconds: number): string {
  if (!seconds) return t`Off`;
  const minutes = seconds / 60;
  if (seconds < 60) return t`${seconds} seconds`;
  return minutes === 1 ? t`1 minute` : t`${minutes} minutes`;
}

export function SportsSettings({
  open,
  onClose,
  countries,
}: {
  open: boolean;
  onClose(): void;
  /** Those the user's channels begin with. */
  countries: string[];
}) {
  const { prefs, setPrefs } = useSportsPrefs();
  const toggle = (
    key: {
      [K in keyof SportsPrefs]: SportsPrefs[K] extends boolean ? K : never;
    }[keyof SportsPrefs],
    label: string,
    help: string
  ) => (
    <Switch
      side="right"
      label={label}
      help={help}
      value={prefs[key]}
      onValueChange={(value) => setPrefs({ [key]: value })}
    />
  );
  return (
    <Modal
      data-ui="dialog"
      data-name="sports-settings"
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t`Sports settings`}
      contentClass="max-w-xl"
    >
      <div className="max-h-[65dvh] space-y-5 overflow-y-auto p-1">
        <Select
          label={t`Hold scores back`}
          help={t`Your channels run behind the live scores, so this keeps a goal from showing before you see it.`}
          value={String(prefs.scoreDelay)}
          onValueChange={(value) => setPrefs({ scoreDelay: Number(value) })}
          options={DELAYS.map((value) => ({
            value: String(value),
            label: delayName(value),
          }))}
        />
        {toggle(
          'goalAlerts',
          t`Score alerts for your teams`,
          t`A card in the corner at each score in their games, and at full time.`
        )}
        {toggle(
          'teamReminders',
          t`Remind me of my teams' games`,
          t`Sets a reminder for each game of a team you follow.`
        )}
        <Select
          label={t`Remind me`}
          value={String(prefs.remindMinutes)}
          onValueChange={(value) => setPrefs({ remindMinutes: Number(value) })}
          options={LEADS.map((minutes) => ({
            value: String(minutes),
            label:
              minutes === 1
                ? t`As it starts`
                : t`${minutes} minutes before the start`,
          }))}
        />
        {toggle(
          'autoSwitch',
          t`Auto switch new reminders`,
          t`Goes to the game by itself about a minute before it starts. Each game has its own switch too.`
        )}
        <Select
          label={t`Your games on the home screen`}
          help={t`A row at the top with the next 10 games of all that you follow, the soonest first.`}
          value={prefs.homeHours ? 'on' : 'off'}
          onValueChange={(value) =>
            setPrefs({ homeHours: value === 'on' ? 48 : 0 })
          }
          options={[
            { value: 'on', label: t`On` },
            { value: 'off', label: t`Off` },
          ]}
        />
        {toggle(
          'autoplay',
          t`Play live games straight away`,
          t`Pressing a game that is on plays its best channel. Hold it to open its page.`
        )}
        {toggle(
          'onlyOnMine',
          t`Only games on my channels`,
          t`Your teams' games always show.`
        )}
        <Select
          label={t`Channels to prefer`}
          help={t`The best picture always goes first. Of channels with the same quality, this country's do.`}
          value={prefs.region || ANY}
          onValueChange={(value) =>
            setPrefs({ region: value === ANY ? '' : value })
          }
          options={[
            { value: ANY, label: t`No country` },
            ...[...new Set([...COUNTRIES, ...countries])].map((value) => ({
              value,
              label: value,
            })),
          ]}
        />
        <p className="text-sm text-[--muted]">
          <Trans>
            Alerts, reminders and switching work while the app is open.
          </Trans>
        </p>
      </div>
    </Modal>
  );
}
