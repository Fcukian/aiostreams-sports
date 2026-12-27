const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

interface Show {
  leagues: RegExp;
  title: RegExp;
  /** On a channel of its own name only, as a title alone could be another country's. */
  on: RegExp;
  /** How long after a game its show comes. */
  within: number;
}

/** Highlights shows by the leagues they cover, the daily ones first. */
export const SHOWS: Show[] = [
  {
    leagues: /^soccer\/eng\.1$/,
    title:
      /^(match of the day|motd)( ?2)?( |$)(?!.*(top 10|kickabout|wembley|live|fa cup|women))/i,
    on: /^bbc/,
    within: 36 * HOUR_MS,
  },
  {
    leagues: /^soccer\/eng\.1$/,
    title: /^premier league (review|highlights)/i,
    on: /^(sky sports|tnt)/,
    within: 4 * DAY_MS,
  },
  {
    leagues: /^soccer\/eng\.([234]|league_cup|trophy)$/,
    title: /^(english football league|efl|carabao cup).*(highlights|goals)/i,
    on: /^(itv|sky sports)/,
    within: 3 * DAY_MS,
  },
  {
    leagues: /^soccer\/eng\.fa$/,
    title: /^(match of the day|motd|fa cup|the fa cup).*(highlights|fa cup)/i,
    on: /^(bbc|tnt)/,
    within: 3 * DAY_MS,
  },
  {
    leagues: /^soccer\/eng\.w\.1$/,
    title:
      /(women.?s (football show|super league.*highlights)|wsl.*highlights)/i,
    on: /^(bbc|sky sports)/,
    within: 4 * DAY_MS,
  },
  {
    leagues: /^soccer\/sco\./,
    title:
      /^(sportscene|spfl round.?up|scottish (football|premiership).*highlights)/i,
    on: /^(bbc|sky sports|premier sports)/,
    within: 5 * DAY_MS,
  },
  {
    leagues: /^soccer\/esp\.1$/,
    title: /^la ?liga.*highlights/i,
    on: /./,
    within: 6 * DAY_MS,
  },
  {
    leagues: /^soccer\/ger\.1$/,
    title: /^bundesliga.*highlights/i,
    on: /./,
    within: 6 * DAY_MS,
  },
  {
    leagues: /^soccer\/ita\.1$/,
    title: /^serie a.*highlights/i,
    on: /./,
    within: 6 * DAY_MS,
  },
  {
    leagues: /^soccer\/uefa\.champions$/,
    title: /champions league.*highlights/i,
    on: /./,
    within: 3 * DAY_MS,
  },
  {
    leagues: /^soccer\/uefa\.europa(\.conf)?$/,
    title: /(europa|conference) league.*highlights/i,
    on: /./,
    within: 4 * DAY_MS,
  },
  {
    leagues: /^racing\/f1$/,
    title: /^(formula 1|f1|.*grand prix).*highlights/i,
    on: /./,
    within: 2 * DAY_MS,
  },
  {
    leagues: /^rugby\/267979$/,
    title: /(premiership|prem) rugby.*highlights/i,
    on: /./,
    within: 6 * DAY_MS,
  },
  {
    leagues: /^rugby\/270559$/,
    title: /^top 14 highlights/i,
    on: /./,
    within: 6 * DAY_MS,
  },
];

export const hasShow = (league: string) =>
  SHOWS.some((show) => show.leagues.test(league));
