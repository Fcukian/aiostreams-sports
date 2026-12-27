import { useSession } from '@/lib/jellyfin/session';
import { viewerRegion } from './region';
import { kept, keptHere, useKept } from '@/lib/kept';

export interface SportsPrefs {
  /** Seconds scores wait, for a stream that runs behind them. */
  scoreDelay: number;
  /** Tells of every score in followed teams' games. */
  goalAlerts: boolean;
  /** Sets reminders for followed teams' games by itself. */
  teamReminders: boolean;
  /** Minutes before the start. */
  remindMinutes: number;
  /** New reminders switch to the game by themselves. */
  autoSwitch: boolean;
  /** Pressing a live game plays it rather than opening its page. */
  autoplay: boolean;
  /** Leaves out games no channel has, but for followed teams'. */
  onlyOnMine: boolean;
  /** Of channels with the same picture, those whose names begin with this go first, as UK. */
  region: string;
  /** 0 for no row on home. It was once how many hours ahead the row looked. */
  homeHours: number;
}

export const DELAYS = [0, 15, 30, 60, 120, 180, 300];
export const LEADS = [1, 5, 10, 15, 30, 60];
const DEFAULTS: SportsPrefs = {
  scoreDelay: 30,
  goalAlerts: false,
  teamReminders: true,
  remindMinutes: 15,
  autoSwitch: false,
  autoplay: false,
  onlyOnMine: false,
  region: '',
  homeHours: 48,
};

const stored = kept<Partial<SportsPrefs>>(
  'sports-prefs',
  'aiostreams-web-sports-prefs',
  (here, there) => ({ ...here, ...there })
);
/** Kept to the device it was set on, or every TV of a profile would switch. */
const switching = keptHere<boolean>('aiostreams-web-sports-switch');

export const sportsPrefsOf = (userId: string): SportsPrefs => ({
  ...DEFAULTS,
  // By the viewer's clock until they pick one.
  region: viewerRegion().replace('OTHER', ''),
  ...stored.get(userId),
  autoSwitch: switching.get(userId) ?? false,
});

export function useSportsPrefs() {
  const { user } = useSession();
  const userId = user.Id!;
  return {
    prefs: useKept(stored, userId, sportsPrefsOf, switching),
    setPrefs({ autoSwitch, ...edit }: Partial<SportsPrefs>) {
      if (autoSwitch !== undefined) switching.set(userId, autoSwitch);
      stored.change(userId, (now) => ({ ...now, ...edit }));
    },
  };
}
