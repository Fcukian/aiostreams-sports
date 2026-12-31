import { describe, expect, it } from 'vitest';
import {
  parseAbout,
  parseAccount,
  parseNext,
  parsePage,
  parseRelated,
  signInClient,
  signInScript,
} from './parse';

/* eslint-disable lingui/no-unlocalized-strings -- YouTube's answers */
const text = (t: string) => ({ runs: [{ text: t }] });
const tile = (id: string, extra: object = {}) => ({
  tileRenderer: {
    contentType: 'TILE_CONTENT_TYPE_VIDEO',
    header: {
      tileHeaderRenderer: {
        thumbnail: {
          thumbnails: [
            { url: '//i.ytimg.com/s.jpg', width: 168 },
            { url: '//i.ytimg.com/m.jpg', width: 480 },
            { url: '//i.ytimg.com/l.jpg', width: 1280 },
          ],
        },
        thumbnailOverlays: [
          {
            thumbnailOverlayTimeStatusRenderer: {
              style: 'DEFAULT',
              text: { simpleText: '12:34' },
            },
          },
          {
            thumbnailOverlayResumePlaybackRenderer: {
              percentDurationWatched: 40,
            },
          },
        ],
      },
    },
    metadata: {
      tileMetadataRenderer: {
        title: { simpleText: `Video ${id}` },
        lines: [
          {
            lineRenderer: {
              items: [{ lineItemRenderer: { text: text('A channel') } }],
            },
          },
        ],
      },
    },
    onSelectCommand: { watchEndpoint: { videoId: id } },
    // Repeats another video, which must not be listed.
    onLongPressCommand: {
      showMenuCommand: {
        menu: { videoRenderer: { videoId: 'x', title: text('Menu') } },
      },
    },
    ...extra,
  },
});
const shelf = (title: string, items: object[], more?: string) => ({
  shelfRenderer: {
    headerRenderer: { shelfHeaderRenderer: { title: text(title) } },
    content: {
      horizontalListRenderer: {
        items,
        ...(more && {
          continuations: [{ nextContinuationData: { continuation: more } }],
        }),
      },
    },
  },
});

it('reads rows of videos and what asks for more of each', () => {
  const page = parsePage({
    contents: {
      tvBrowseRenderer: {
        content: {
          tvSurfaceContentRenderer: {
            content: {
              sectionListRenderer: {
                contents: [
                  shelf('For you', [tile('aaaaaaaaaaa')], 'row-more'),
                  { adSlotRenderer: { inner: tile('advertadver') } },
                  shelf('New', [tile('bbbbbbbbbbb'), tile('bbbbbbbbbbb')]),
                ],
                continuations: [
                  { nextContinuationData: { continuation: 'page-more' } },
                ],
              },
            },
          },
        },
      },
    },
  });
  expect(page.more).toBe('page-more');
  expect(page.rows.map((r) => [r.title, r.items.length, r.more])).toEqual([
    ['For you', 1, 'row-more'],
    ['New', 1, undefined],
  ]);
  expect(page.rows[0].items[0]).toEqual({
    kind: 'video',
    id: 'aaaaaaaaaaa',
    title: 'Video aaaaaaaaaaa',
    lines: ['A channel'],
    picture: 'https://i.ytimg.com/m.jpg',
    length: '12:34',
    watched: 40,
  });
});

it('reads the subscriptions, with each channel as a list of its own', () => {
  const tab = (title: string, id: string, content?: object) => ({
    tabRenderer: {
      title,
      endpoint: { browseEndpoint: { browseId: id, params: 'p' } },
      ...(content && { content }),
    },
  });
  const page = parsePage({
    contents: {
      tvBrowseRenderer: {
        content: {
          tvSecondaryNavRenderer: {
            sections: [
              {
                tvSecondaryNavSectionRenderer: {
                  tabs: [
                    tab('All', 'FEsubscriptions', {
                      tvSurfaceContentRenderer: {
                        content: {
                          gridRenderer: {
                            items: [tile('ccccccccccc')],
                            continuations: [
                              {
                                nextContinuationData: { continuation: 'grid' },
                              },
                            ],
                          },
                        },
                      },
                    }),
                    tab('A channel', 'UCabc'),
                  ],
                },
              },
            ],
          },
        },
      },
    },
  });
  expect(page.tabs.map((t) => t.title)).toEqual(['All', 'A channel']);
  expect(page.rows).toHaveLength(1);
  expect(page.rows[0].more).toBe('grid');
});

it('tells channels, playlists and Shorts apart, and skips the rest', () => {
  const opened = (command: object, extra: object = {}) =>
    tile('ignored', { onSelectCommand: command, ...extra });
  const { rows } = parsePage({
    items: [
      opened({ browseEndpoint: { browseId: 'UC1' } }),
      opened({ watchPlaylistEndpoint: { playlistId: 'PL1' } }),
      opened(
        { reelWatchEndpoint: { videoId: 'ddddddddddd' } },
        { style: 'TILE_STYLE_YTLR_SHORTS' }
      ),
      opened({ searchEndpoint: { query: 'cats' } }),
    ],
  });
  expect(rows[0].items.map((i) => [i.kind, i.id, i.short])).toEqual([
    ['channel', 'UC1', undefined],
    ['playlist', 'VLPL1', undefined],
    ['video', 'ddddddddddd', true],
  ]);
});

it('takes the account in use', () => {
  expect(
    parseAccount({
      contents: [
        { accountItem: { accountName: text('Other'), isSelected: false } },
        { accountItem: { accountName: text('Mine'), isSelected: true } },
      ],
    }).name
  ).toBe('Mine');
  expect(parseAccount({}).name).toBeUndefined();
});

it('gives nothing for an answer it does not know', () => {
  expect(parsePage({ contents: { brandNew: [1, null, 'x'] } })).toEqual({
    rows: [],
    tabs: [],
  });
});

it("finds the TV page's sign-in script in each of its layouts", () => {
  const path = '/s/_/kabuki/_/js/k=kabuki.base.en_US.8vees/am=RA/d=1/m=base';
  for (const page of [
    `<script id="base-js" src="${path}" nonce="n"></script>`,
    `<script nonce="n" src="${path}" id="base-js"></script>`,
    `<script src="/s/x.js"></script><script>var s=1;a.src = '${path}'; a.id = 'base-js';</script>`,
    `b.src = 'https://www.youtube.com${path}'; b.async=true`,
    `b.src='${path.replaceAll('/', '\\/').replaceAll('=', '\\x3d')}';b.id='base-js'`,
  ])
    expect(signInScript(page), page).toBe(path);
  expect(signInScript('<script src="/s/x.js">')).toBeUndefined();
  expect(
    signInScript(`a.src = 'https://evil.example/s/x.js'; a.id = 'base-js';`)
  ).toBeUndefined();
});

it('takes the first client of the script', () => {
  const one = (id: string, secret: string) =>
    `clientId:"${id}.apps.googleusercontent.com",\nXy:"${secret}"`;
  expect(
    signInClient(
      `{clientId:"other"},{${one('1-a', 'tv')}},{${one('2-b', 'no')}}`
    )
  ).toEqual({ id: '1-a.apps.googleusercontent.com', secret: 'tv' });
  expect(signInClient('clientId:""')).toBeUndefined();
});

it('reads what plays after a video', () => {
  const tile = (id: string, title: string) => ({
    tileRenderer: {
      onSelectCommand: { watchEndpoint: { videoId: id } },
      metadata: { tileMetadataRenderer: { title: { simpleText: title } } },
    },
  });
  const answer = {
    contents: {
      singleColumnWatchNextResults: {
        autoplay: {
          autoplay: {
            sets: [
              { mode: 'LOOP_ONE' },
              {
                mode: 'NORMAL',
                autoplayVideoRenderer: {
                  autonavEndpointRenderer: {
                    endpoint: { watchEndpoint: { videoId: 'second' } },
                  },
                },
              },
            ],
          },
        },
        pivot: {
          sectionListRenderer: {
            contents: [
              {
                shelfRenderer: {
                  content: {
                    horizontalListRenderer: {
                      items: [tile('first', 'One'), tile('second', 'Two')],
                    },
                  },
                },
              },
            ],
          },
        },
      },
    },
  };
  expect(parseNext(answer).map((item) => item.title)).toEqual(['Two', 'One']);
  expect(parseNext({})).toEqual([]);
});

describe('parseAbout', () => {
  const answer = (video: object) => ({
    contents: {
      singleColumnWatchNextResults: {
        results: {
          results: {
            contents: [
              {
                itemSectionRenderer: {
                  contents: [{ videoMetadataRenderer: video }],
                },
              },
            ],
          },
        },
      },
    },
  });
  const owner = { videoOwnerRenderer: { title: { simpleText: 'Someone' } } };
  it('says whose it is, how often watched and when posted', () => {
    expect(
      parseAbout(
        answer({
          owner,
          viewCount: {
            videoViewCountRenderer: {
              shortViewCount: { simpleText: '1.2M views' },
            },
          },
          publishedTimeText: { simpleText: '3 weeks ago' },
        })
      )
    ).toEqual(['Someone', '1.2M views', '3 weeks ago']);
  });
  it('leaves it to the card without a date', () => {
    expect(parseAbout(answer({ owner }))).toEqual([]);
    expect(parseAbout({})).toEqual([]);
  });
});

describe('parseRelated', () => {
  const lockup = (id: string, badge: object, type = 'VIDEO') => ({
    lockupViewModel: {
      contentId: id,
      contentType: `LOCKUP_CONTENT_TYPE_${type}`,
      contentImage: {
        thumbnailViewModel: {
          image: {
            sources: [
              { url: 'https://i.ytimg.com/s.jpg', width: 168 },
              { url: 'https://i.ytimg.com/m.jpg', width: 480 },
            ],
          },
          overlays: [
            {
              thumbnailOverlayBadgeViewModel: {
                thumbnailBadges: [{ thumbnailBadgeViewModel: badge }],
              },
            },
          ],
        },
      },
      metadata: {
        lockupMetadataViewModel: {
          title: { content: `Title ${id}` },
          metadata: {
            contentMetadataViewModel: {
              metadataRows: [
                { metadataParts: [{ text: { content: 'Someone' } }] },
                {
                  metadataParts: [
                    { text: { content: '1M views' } },
                    { text: { content: '2 days ago' } },
                  ],
                },
              ],
            },
          },
        },
      },
    },
  });
  const beside = (results: object[]) => ({
    contents: {
      twoColumnWatchNextResults: {
        secondaryResults: { secondaryResults: { results } },
      },
    },
  });
  it('reads the videos beside one, new shape and old', () => {
    const items = parseRelated(
      beside([
        lockup('a', { text: '10:01', badgeStyle: 'DEFAULT' }),
        { itemSectionRenderer: { contents: [lockup('b', { text: '1:00' })] } },
        lockup('a', { text: '10:01' }),
        lockup('live', { text: 'LIVE', badgeStyle: 'BADGE_STYLE_LIVE' }),
        lockup('PL1', { text: '50 videos' }, 'PLAYLIST'),
        {
          compactVideoRenderer: {
            videoId: 'c',
            title: { simpleText: 'Old' },
            shortBylineText: text('Someone'),
          },
        },
      ])
    );
    expect(items.map((i) => i.id)).toEqual(['a', 'b', 'c']);
    expect(items[0]).toEqual({
      kind: 'video',
      id: 'a',
      title: 'Title a',
      lines: ['Someone', '1M views · 2 days ago'],
      picture: 'https://i.ytimg.com/m.jpg',
      length: '10:01',
    });
  });
  it('has none in another answer', () => {
    expect(parseRelated({ contents: {} })).toEqual([]);
  });
});
