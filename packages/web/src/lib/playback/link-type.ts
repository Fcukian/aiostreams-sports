export const HLS = 'application/vnd.apple.mpegurl';

const LINK_TYPES = new Map([
  ['m3u8', HLS],
  ['m3u', HLS],
  ['ts', 'video/mp2t'],
]);

/** What a broadcast's address says it is, which a file reader can't open. */
export function linkType(url: string): string | undefined {
  const name = url.split(/[?#]/)[0].split('/').pop() ?? '';
  return LINK_TYPES.get(name.slice(name.lastIndexOf('.') + 1).toLowerCase());
}
