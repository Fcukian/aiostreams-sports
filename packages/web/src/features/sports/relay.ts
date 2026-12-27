import type { JellyfinClient } from '@/lib/jellyfin/client';

/*
 * The sports feed can refuse the server and still answer the viewer, so where
 * the server says what it couldn't read, this device asks for it instead.
 */

type Query = Parameters<JellyfinClient['get']>[1];

/** A game's page needs its game before the page itself. */
const MOST_ROUNDS = 4;
const AT_ONCE = 8;
const TIMEOUT_MS = 12_000;
/** Sent on in parts, as whole leagues' months are large. */
const PART_CHARS = 1_500_000;
const PART_ANSWERS = 40;

/** One asking for all of a page's requests that need the same. */
const asking = new Map<string, Promise<void>>();

/** What the feed says, as JSON for the server. */
async function answerOf(url: string): Promise<string> {
  try {
    const res = await fetch(url, {
      credentials: 'omit',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return JSON.stringify({ url, error: String(res.status) });
    const body = await res.text();
    JSON.parse(body);
    return `{"url":${JSON.stringify(url)},"body":${body}}`;
  } catch (error) {
    return JSON.stringify({ url, error: String(error) });
  }
}

async function packed(text: string): Promise<Blob> {
  const plain = new Blob([text], { type: 'text/plain' });
  if (typeof CompressionStream === 'undefined') return plain;
  const zipped = plain.stream().pipeThrough(new CompressionStream('gzip'));
  return new Blob([await new Response(zipped).arrayBuffer()], {
    type: 'application/gzip',
  });
}

async function fetchFor(client: JellyfinClient, urls: string[]) {
  const left = [...urls];
  let part: string[] = [];
  let chars = 0;
  const send = async () => {
    if (!part.length) return;
    const text = `[${part.join()}]`;
    part = [];
    chars = 0;
    await client.request('POST', '/AIOStreams/Sports/Relay', {
      blob: await packed(text),
    });
  };
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let url = left.shift(); url; url = left.shift()) {
        const answer = await answerOf(url);
        part.push(answer);
        chars += answer.length;
        if (chars > PART_CHARS || part.length >= PART_ANSWERS) await send();
      }
    })
  );
  await send();
}

async function askFor(client: JellyfinClient, urls: string[]) {
  const mine = urls.filter((url) => !asking.has(url));
  const others = urls.flatMap((url) => asking.get(url) ?? []);
  if (mine.length) {
    const done = fetchFor(client, mine).finally(() => {
      for (const url of mine) asking.delete(url);
    });
    for (const url of mine) asking.set(url, done);
    others.push(done);
  }
  await Promise.all(others);
}

/** Reads one of the server's sports pages, asking the feed for it where it can't. */
export async function askSports<T>(
  client: JellyfinClient,
  path: string,
  query?: Query,
  signal?: AbortSignal
): Promise<T> {
  for (let round = 0; round < MOST_ROUNDS; round++) {
    const found = await client.get<T | { ask: string[] }>(
      path,
      { ...query, Relay: 1 },
      signal
    );
    const ask = (found as { ask?: string[] } | undefined)?.ask;
    if (!ask) return found as T;
    await askFor(client, ask);
    signal?.throwIfAborted();
  }
  // Without being able to ask, the server says what it can.
  return client.get<T>(path, query, signal);
}
