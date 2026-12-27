export interface SportsLeague {
  id: string;
  name: string;
  /** What the leagues are listed under. */
  sport: string;
  /** Where its clubs come from, so following one brings its cups. */
  region?: string;
  /** Its clubs play in Europe's cups. */
  european?: boolean;
  /** Where it is watched, as US, UK, IE, CA, AU or OTHER. */
  regions: string[];
  women?: boolean;
  /** Races, tournaments and fight cards, which have no teams to follow. */
  event?: boolean;
  /** Found in the user's own guide, as no feed has it. */
  guide?: boolean;
  /** As it is shortened on a card, like EPL. */
  short?: string;
  /** Its finished games have highlights somewhere. */
  highlights?: boolean;
  look?: LeagueLook;
}

/** A league's logo and the colours it sits on. */
interface LeagueLook {
  url?: string;
  from: string;
  to: string;
  /** Drawn all white, as its own colours would be lost. */
  white?: boolean;
  /** On white rather than its colours. */
  disc?: boolean;
}

type GameState = 'pre' | 'in' | 'post';

export interface GameSide {
  /** `<sport>:<id>`, the same for a team in every league of its sport. */
  id: string;
  name: string;
  shortName: string;
  abbreviation?: string;
  logo?: string;
  color?: string;
  /** What it wears where the first would clash. */
  altColor?: string;
  score?: string;
  winner?: boolean;
}

export interface SportsGame {
  id: string;
  league: string;
  start: number;
  /** When it ends, for a tournament of several days. */
  end?: number;
  state: GameState;
  /** The feed's own words, like `67'`, `Half Time` or `Final`. */
  detail?: string;
  /** Called off or put back, so it never shows as live. */
  off?: boolean;
  /** An event without two sides, such as a race. */
  title?: string;
  home?: GameSide;
  away?: GameSide;
  venue?: string;
  networks: string[];
}

export type SportsTeam = Omit<GameSide, 'score' | 'winner'> & {
  league: string;
};
