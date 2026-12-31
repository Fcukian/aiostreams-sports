/* How YouTube's players say what was watched: a request when it starts, then one for each part. */

export interface Tracked {
  videoId: string;
  /** Where YouTube's answer for the video says to tell. */
  playback?: string;
  watchtime?: string;
  /** Ties the parts of one viewing together. */
  nonce: string;
}

function pathOf(
  url: string | undefined,
  name: string,
  tracked: Tracked,
  seconds: number,
  more: Record<string, string>
): string {
  const query = new URLSearchParams(url?.split('?')[1] ?? '');
  const set: Record<string, string> = {
    ns: 'yt',
    ver: '2',
    docid: tracked.videoId,
    cpn: tracked.nonce,
    len: seconds.toFixed(3),
    el: 'detailpage',
    ...more,
  };
  for (const [key, value] of Object.entries(set)) query.set(key, value);
  return `/api/stats/${name}?${query}`;
}

export const startPath = (tracked: Tracked, seconds: number) =>
  pathOf(tracked.playback, 'playback', tracked, seconds, { cmt: '0' });

export const segmentPath = (
  tracked: Tracked,
  { from, to }: { from: number; to: number },
  seconds: number
) =>
  pathOf(tracked.watchtime, 'watchtime', tracked, seconds, {
    cmt: to.toFixed(3),
    st: from.toFixed(3),
    et: to.toFixed(3),
    state: 'playing',
  });
