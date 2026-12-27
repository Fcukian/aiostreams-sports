import { execFile } from 'node:child_process';
import { Readable } from 'node:stream';
import { withLoopbackUrl } from '../media-info/loopback.js';
import { appConfig, makeRequest } from '../utils/index.js';
import type { Seen } from './stations.js';

/*
 * What a live channel's picture is, from its first moments. They are fetched
 * here and handed to ffprobe, as the server's own opens neither https nor HLS.
 */

/** As the apps' own player calls itself, as some providers let only players in. */
const PLAYER = 'libmpv';
const READ_MS = 12_000;
const PROBE_MS = 10_000;
/** Enough for a picture's size at the bitrates channels are sent at. */
const START_BYTES = 4_000_000;
const PLAYLIST_BYTES = 1_000_000;

/** Why there was no picture, in words for whoever asked. */
export class NoPicture extends Error {
  /** The provider turned it down, as one with no connection to spare does. */
  constructor(
    message: string,
    readonly refused = false
  ) {
    super(message);
  }
}

interface Start {
  url: string;
  bytes: Buffer;
}

async function startOf(
  url: string,
  headers: Record<string, string>,
  most: number
): Promise<Start> {
  if (!/^https?:\/\//i.test(url)) throw new NoPicture('no web address');
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), READ_MS);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    const res = await makeRequest(url, {
      timeout: READ_MS,
      signal: stop.signal,
      headers: { 'user-agent': PLAYER, ...headers },
      // Every channel is on the one server, which isn't a loop.
      ignoreRecursion: true,
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new NoPicture(`it answered ${res.status}`, true);
    }
    try {
      for await (const chunk of res.body ?? []) {
        chunks.push(chunk);
        size += chunk.length;
        if (size >= most) break;
      }
    } catch (error) {
      // Sent as it airs, so what came in time is all there is.
      if (!size) throw error;
    }
    return { url: res.url || url, bytes: Buffer.concat(chunks) };
  } catch (error) {
    if (error instanceof NoPicture) throw error;
    throw new NoPicture(
      stop.signal.aborted
        ? 'it sent nothing in time'
        : 'it could not be reached'
    );
  } finally {
    clearTimeout(timer);
    // Lets go of the provider's connection at once.
    stop.abort();
  }
}

const attribute = (line: string, name: string) =>
  new RegExp(`[:,]${name}=(?:"([^"]*)"|([^,]*))`).exec(line);

/** A playlist's largest variant, or what its latest segment needs to be read. */
export function readPlaylist(
  text: string,
  base: string
): { variant: string } | { parts: string[]; locked: boolean } | undefined {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const at = (path: string) => new URL(path, base).toString();
  let best: { uri: string; bandwidth: number } | undefined;
  let init: string | undefined;
  let last: string | undefined;
  let locked = false;
  lines.forEach((line, i) => {
    if (line.startsWith('#EXT-X-STREAM-INF')) {
      const uri = lines.slice(i + 1).find((l) => l && !l.startsWith('#'));
      const bandwidth = Number(attribute(line, 'BANDWIDTH')?.[2] ?? 0);
      if (uri && bandwidth >= (best?.bandwidth ?? 0)) best = { uri, bandwidth };
    } else if (line.startsWith('#EXT-X-KEY'))
      locked = attribute(line, 'METHOD')?.[2] !== 'NONE';
    else if (line.startsWith('#EXT-X-MAP'))
      init = attribute(line, 'URI')?.[1] ?? init;
    else if (line && !line.startsWith('#')) last = line;
  });
  if (best) return { variant: at(best.uri) };
  if (!last) return undefined;
  return { parts: [...(init ? [init] : []), last].map(at), locked };
}

/** The first moments of a stream, by way of its playlists where it has them. */
async function moments(
  url: string,
  headers: Record<string, string>
): Promise<Buffer> {
  let from = await startOf(url, headers, START_BYTES);
  // A playlist of playlists, then one of segments.
  for (let deep = 0; deep < 3; deep++) {
    const text = from.bytes.subarray(0, PLAYLIST_BYTES).toString('utf8');
    if (!text.trimStart().startsWith('#EXTM3U')) return from.bytes;
    const list = readPlaylist(text, from.url);
    if (!list) throw new NoPicture('it sent an empty playlist');
    if ('variant' in list) {
      from = await startOf(list.variant, headers, PLAYLIST_BYTES);
      continue;
    }
    if (list.locked) throw new NoPicture('its picture is encrypted');
    const parts: Buffer[] = [];
    for (const part of list.parts)
      parts.push((await startOf(part, headers, START_BYTES)).bytes);
    return Buffer.concat(parts);
  }
  throw new NoPicture('it sent no picture');
}

interface Stream {
  codec_type?: string;
  channels?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
}

const probe = (url: string) =>
  new Promise<Stream[]>((resolve, reject) => {
    execFile(
      appConfig.mediaInfo.ffprobePath,
      [
        '-v',
        'error',
        '-protocol_whitelist',
        'http,tcp',
        '-analyzeduration',
        '10000000',
        '-probesize',
        String(START_BYTES),
        '-show_entries',
        'stream=codec_type,channels,height,avg_frame_rate,r_frame_rate',
        '-of',
        'json',
        url,
      ],
      { timeout: PROBE_MS, maxBuffer: 1_000_000 },
      (error, stdout) => {
        if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT')
          return reject(new NoPicture('the server has no ffprobe'));
        try {
          resolve((JSON.parse(stdout) as { streams?: Stream[] }).streams ?? []);
        } catch {
          resolve([]);
        }
      }
    );
  });

const rate = (text?: string) => {
  const [n, d] = (text ?? '').split('/').map(Number);
  const fps = d ? n / d : 0;
  return fps > 0 && fps <= 120 ? Math.round(fps) : 0;
};

/** The picture of a live stream; throws `NoPicture` where it shows none. */
export async function probeLive(
  url: string,
  headers: Record<string, string> = {}
): Promise<Seen> {
  const bytes = await moments(url, headers);
  const streams = await withLoopbackUrl(
    {
      size: bytes.length,
      open: async (start, end) => Readable.from([bytes.subarray(start, end)]),
    },
    probe
  );
  const video = streams.find((s) => s.codec_type === 'video');
  if (!video?.height) throw new NoPicture('it sent no picture');
  // Sound not worked out in the first moments says nothing about it.
  const channels = Math.max(
    0,
    ...streams.map((s) => (s.codec_type === 'audio' ? (s.channels ?? 0) : 0))
  );
  const fps = rate(video.avg_frame_rate) || rate(video.r_frame_rate);
  return {
    height: video.height,
    ...(fps && { fps }),
    ...(channels && { surround: channels > 5 }),
  };
}
