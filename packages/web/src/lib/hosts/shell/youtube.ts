import type { YouTubeQuestion, YouTubeStream } from '..';
import { ask } from './bridge';

let requests = 0;

/** `skip` has the app try that many ways of asking last. */
export function resolveYouTube(
  id: string,
  skip = 0,
  height?: number
): Promise<YouTubeStream | null> {
  const request = String(++requests);
  return ask(
    { type: 'youtube-resolve', request, id, skip, height },
    'youtube-resolved',
    {
      timeoutMs: 20_000,
      matches: (m) => m.request === request,
    }
  )
    .then(({ url, originalLanguage }) =>
      url ? { url, originalLanguage } : null
    )
    .catch(() => null);
}

export async function askYouTube(question: YouTubeQuestion) {
  const request = String(++requests);
  const { status, body } = await ask(
    { type: 'youtube-ask', request, ...question },
    'youtube-answer',
    { timeoutMs: 25_000, matches: (m) => m.request === request }
  );
  return { status, body };
}
