import { expect, it } from 'vitest';
import { segmentPath, startPath } from './stats';

/* eslint-disable lingui/no-unlocalized-strings -- names of tests */
const tracked = {
  videoId: 'abcdefghijk',
  playback:
    'https://s.youtube.com/api/stats/playback?docid=abcdefghijk&ei=E1&vm=V',
  watchtime:
    'https://s.youtube.com/api/stats/watchtime?docid=abcdefghijk&ei=E1',
  nonce: 'NONCENONCENONCE1',
};
const read = (path: string) =>
  Object.fromEntries(new URL(path, 'https://www.youtube.com').searchParams);

it('says a video started, keeping what YouTube asked back', () => {
  const path = startPath(tracked, 90);
  expect(path).toMatch(/^\/api\/stats\/playback\?/);
  expect(read(path)).toMatchObject({
    docid: 'abcdefghijk',
    ei: 'E1',
    vm: 'V',
    cpn: 'NONCENONCENONCE1',
    ver: '2',
    len: '90.000',
  });
});

it('says which part was watched', () => {
  const path = segmentPath(tracked, { from: 10, to: 70.5 }, 90);
  expect(path).toMatch(/^\/api\/stats\/watchtime\?/);
  expect(read(path)).toMatchObject({
    st: '10.000',
    et: '70.500',
    cmt: '70.500',
  });
});

it('still says so where the answer named nowhere', () => {
  expect(read(startPath({ videoId: 'x', nonce: 'n' }, 1))).toMatchObject({
    docid: 'x',
    cpn: 'n',
  });
});
