/*
 * What a provider writes in a channel's name beyond the station: a country, a
 * quality, a codec, a copy. Read apart, so copies of a station can be told as
 * one, and its name shown without them.
 */

export interface ChannelName {
  /** The name without its quality, as `UK: BBC One`. */
  shown: string;
  /** The same for every copy of a station, and for no other. */
  station: string;
  /**
   * The station's name without its country, nor what may be a copy's mark and
   * may be its own, as the 2 of `FHD2`. A hint, for the guide to bear out.
   */
  like: string;
  /** Its words, for names written another way. */
  words: string[];
  /** Ireland's own feed of it. */
  irish: boolean;
  /** Lines of picture the name promises, 0 where it doesn't say. */
  height: number;
  /** Frames a second it promises, 0 where it doesn't say. */
  fps: number;
  /** Sent on as the broadcaster made it, so better than a copy of the same size. */
  raw: boolean;
  backup: boolean;
  /** Says its sound is 5.1 or better. */
  surround: boolean;
}

/** What a promise of a size stands for, as sets are sold by. */
const SIZES: [RegExp, number][] = [
  [/^(8k|4320p?)$/, 4320],
  [/^(4k|uhd|ultra ?hd|2160p?|3840p?)$/, 2160],
  [/^(qhd|1440p?)$/, 1440],
  [/^(fhd|full ?hd|1080[pi]?(\d\d)?)$/, 1080],
  [/^(hd|hq|720p?(\d\d)?)$/, 720],
  [/^(sd|lq|576[pi]?|540p?|480[pi]?|360p?)$/, 576],
];

const WORD =
  '8k|4k|uhd|ultra ?hd|qhd|fhd|full ?hd|hd|hq|sd|lq|hdr(?:10)?|hlg|hevc|avc|h\\.? ?26[45]|x26[45]|raw|vip|backup|bkp|' +
  '(?:dd\\+?|ddp|dolby|ac3|eac3|aac)? ?[57]\\.1(?: ?ch)?|dolby(?: ?(?:digital|audio|atmos))?|atmos|surround|e?ac3|' +
  '(?:4320|3840|2160|1440|1080|720|576|540|480|360)[pi]?(?:[256][050])?|(?:2[45]|30|50|60)(?:\\.\\d+)? ?fps';
const TOKEN = `[\\[({|]?\\s*(?:${WORD})\\s*[\\])}|]?`;
/** Only where a name ends or begins, so `Sky Sports UHD 1` keeps its own. */
const TRAILING = new RegExp(`(?:[\\s:|_-]+|(?<=[\\])}]))(${TOKEN})\\s*$`, 'i');
const LEADING = new RegExp(`^(${TOKEN})(?:\\s*[:|-]\\s*|\\s+)`, 'i');
const COUNTRY =
  /^\s*(?:[[(|]\s*([a-z]{2,3})\s*[\])|]\s*[:|-]?|([a-z]{2,3})\s*[:|]|([A-Z]{2,3})\s+-\s)\s*/i;

/** `FHD2`: a second copy, or a channel's own number. */
const NUMBERED =
  /(?:[\s:|_-]+|(?<=[\])}]))[[({|]?((?:8k|4k|uhd|qhd|fhd|hd|hq|sd|hevc|raw|vip) ?\d{1,2})[\])}|]?\s*$/i;
const IRISH = /[\s:|_-]+[[(|]?(?:roi|ire)[\])|]?\s*$/i;

const joined = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    // An hour behind is another channel, as is one with a plus of its own.
    .replace(/\+/g, ' plus ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

const bare = (token: string) =>
  token
    .replace(/[[\](){}|]/g, '')
    .trim()
    .toLowerCase();

export function readChannelName(name: string): ChannelName {
  // Raised letters, as in ᶠᴴᴰ, are the same ones to a reader.
  let rest = name.normalize('NFKC').replace(/\s+/g, ' ').trim();
  const country = COUNTRY.exec(rest);
  let prefix = '';
  if (country) {
    prefix = rest.slice(0, country[0].length);
    rest = rest.slice(country[0].length);
  }
  const tokens: string[] = [];
  for (let found = TRAILING.exec(rest); found; found = TRAILING.exec(rest)) {
    const left = rest.slice(0, found.index).trim();
    if (!left) break;
    tokens.push(bare(found[1]));
    rest = left;
  }
  for (let found = LEADING.exec(rest); found; found = LEADING.exec(rest)) {
    const left = rest.slice(found[0].length).trim();
    // "4K 1" is a channel's name; "FHD BBC One" is a quality's before one.
    if (!/\p{L}{2}/u.test(left)) break;
    tokens.push(bare(found[1]));
    rest = left;
  }
  let like = rest;
  let irish = false;
  let numbered = '';
  for (;;) {
    const mark = NUMBERED.exec(like) ?? TRAILING.exec(like);
    const found = mark ?? IRISH.exec(like);
    const left = found && like.slice(0, found.index).trim();
    if (!left) break;
    if (mark) numbered ||= mark[1].replace(/ ?\d{1,2}$/, '');
    else irish = true;
    like = left;
  }
  let height = 0;
  let fps = 0;
  for (const token of tokens) {
    const size = SIZES.find(([re]) => re.test(token));
    if (size) height = Math.max(height, size[1]);
    const rate =
      /^(\d\d)(?:\.\d+)? ?fps$/.exec(token) ?? /^\d{3,4}p(\d\d)$/.exec(token);
    if (rate) fps = Math.max(fps, Number(rate[1]));
  }
  // Told of no other size, a numbered copy says its own.
  if (!height) height = SIZES.find(([re]) => re.test(bare(numbered)))?.[1] ?? 0;
  const code = (country?.[1] ?? country?.[2] ?? country?.[3] ?? '')
    .toLowerCase()
    .replace(/^gb$/, 'uk');
  const station = joined(rest).join('');
  const words = joined(like);
  return {
    shown: `${prefix}${rest}`.trim() || name,
    station: station && `${code}|${station}`,
    like: words.join(''),
    words,
    irish,
    height,
    fps,
    raw: tokens.includes('raw'),
    surround: tokens.some((t) => /[57]\.1|dolby|atmos|surround/.test(t)),
    backup: tokens.includes('backup') || tokens.includes('bkp'),
  };
}

/** A size as it is called, from the picture's real lines too. */
export function qualityLabel(height: number): string | undefined {
  if (height >= 4000) return '8K';
  if (height >= 1800) return '4K';
  if (height >= 1000) return 'FHD';
  if (height >= 700) return 'HD';
  return height > 0 ? 'SD' : undefined;
}
