import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NoPicture, probeLive, readPlaylist } from './live-probe.js';

vi.mock('../utils/index.js', () => ({
  appConfig: { mediaInfo: { ffprobePath: 'ffprobe' } },
  makeRequest: (url: string, init: RequestInit) => fetch(url, init),
}));

const BASE = 'https://tv.example/live/a/index.m3u8?token=1';

describe('reading a playlist', () => {
  it('takes the largest variant', () => {
    const text = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=900000,CODECS="avc1.4d,mp4a.40"
low.m3u8
#EXT-X-STREAM-INF:PROGRAM-ID=1,BANDWIDTH=8000000,RESOLUTION=1920x1080
/hd/high.m3u8`;
    expect(readPlaylist(text, BASE)).toEqual({
      variant: 'https://tv.example/hd/high.m3u8',
    });
  });
  it('takes the latest segment, and what it starts from', () => {
    const text = `#EXTM3U
#EXT-X-MAP:URI="init.mp4"
#EXTINF:6,
1.m4s
#EXTINF:6,
2.m4s
`;
    expect(readPlaylist(text, BASE)).toEqual({
      parts: [
        'https://tv.example/live/a/init.mp4',
        'https://tv.example/live/a/2.m4s',
      ],
      locked: false,
    });
    expect(readPlaylist('#EXTM3U\n#EXT-X-VERSION:3', BASE)).toBeUndefined();
  });
});

const tool = (name: string) => {
  try {
    execFileSync(name, ['-version']);
    return true;
  } catch {
    return false;
  }
};

describe.runIf(tool('ffmpeg') && tool('ffprobe'))('reading a channel', () => {
  let server: Server;
  let at = '';
  const agents: (string | undefined)[] = [];
  beforeAll(async () => {
    const ts = execFileSync(
      'ffmpeg',
      '-v error -f lavfi -i testsrc=s=1920x1080:r=50 -f lavfi -i sine -t 2 -c:v mpeg2video -g 25 -c:a mp2 -f mpegts -'.split(
        ' '
      ),
      { maxBuffer: 50_000_000 }
    );
    server = createServer((req, res) => {
      agents.push(req.headers['user-agent']);
      if (req.url === '/moved')
        res.writeHead(302, { location: '/x/a.m3u8' }).end();
      else if (req.url === '/x/a.m3u8') res.end('#EXTM3U\n#EXTINF:2,\nb.ts\n');
      else if (req.url === '/x/b.ts') res.end(ts);
      // As it airs: what there is, and then no more for now.
      else if (req.url === '/live.ts') res.write(ts);
      else res.writeHead(403).end();
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });
  const seen = { height: 1080, fps: 50, surround: false };
  it('through a playlist it was sent on to', async () => {
    expect(await probeLive(`${at}/moved`)).toEqual(seen);
    expect(new Set(agents)).toEqual(new Set(['libmpv']));
  });
  it('from a stream that never ends', async () => {
    expect(await probeLive(`${at}/live.ts`)).toEqual(seen);
  }, 20_000);
  it('says what the provider answered', async () => {
    const error = await probeLive(`${at}/no`).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NoPicture);
    expect(error).toMatchObject({ message: 'it answered 403', refused: true });
  });
});
