import { describe, expect, it } from 'vitest';
import {
  parseAbout,
  parseAccount,
  parseChannel,
  parseNext,
  parseOrders,
  parseOwnPlaylists,
  parsePage,
  parseRelated,
  parseSuggestions,
  parseWatch,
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
                    {
                      text: { content: '1M' },
                      leadingIcon: { name: 'PLAY_ARROW_OUTLINED' },
                    },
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

describe('the shape searches on a TV came in from December 2026', () => {
  const lockup = (
    type: string,
    id: string,
    { image = {}, onTap = {}, parts = [] as object[] } = {}
  ) => ({
    lockupViewModel: {
      contentImage: image,
      metadata: {
        lockupMetadataViewModel: {
          title: { content: `Title ${id}` },
          metadata: {
            contentMetadataViewModel: {
              metadataRows: [{ metadataParts: parts, maxLines: 1 }],
            },
          },
        },
      },
      contentId: id,
      contentType: `LOCKUP_CONTENT_TYPE_${type}`,
      rendererContext: {
        commandContext: {
          onTap: { innertubeCommand: onTap },
          onLongPress: {
            innertubeCommand: {
              showMenuCommand: {
                menu: {
                  menuRenderer: {
                    items: [
                      {
                        menuNavigationItemRenderer: {
                          text: text('Go to channel'),
                          navigationEndpoint: {
                            browseEndpoint: { browseId: 'UCsomeone' },
                          },
                        },
                      },
                    ],
                  },
                },
              },
            },
          },
        },
      },
    },
  });
  const badge = (mark: object) => ({
    image: { sources: [{ url: 'https://i.ytimg.com/a.jpg', width: 320 }] },
    overlays: [
      {
        thumbnailBottomOverlayViewModel: {
          badges: [{ thumbnailBadgeViewModel: mark }],
        },
      },
    ],
  });
  const said = [
    { text: { content: 'KoothBrush' } },
    {
      text: { content: '535k' },
      leadingIcon: { name: 'PLAY_ARROW_OUTLINED' },
    },
    { text: { content: '1 yr ago' } },
  ];
  const page = parsePage({
    contents: {
      sectionListRenderer: {
        contents: [
          {
            shelfRenderer: {
              headerRenderer: {
                shelfHeaderRenderer: { title: text('Results') },
              },
              content: {
                horizontalListRenderer: {
                  items: [
                    lockup('VIDEO', 'vid', {
                      image: { thumbnailViewModel: badge({ text: '7:03' }) },
                      onTap: { watchEndpoint: { videoId: 'vid' } },
                      parts: said,
                    }),
                    lockup('SHORT', 'sho', {
                      image: { thumbnailViewModel: badge({}) },
                      onTap: { reelWatchEndpoint: { videoId: 'sho' } },
                    }),
                    lockup('COURSE', 'PLc', {
                      image: {
                        collectionThumbnailViewModel: {
                          primaryThumbnail: {
                            thumbnailViewModel: badge({ text: '16 lessons' }),
                          },
                        },
                      },
                      onTap: { browseEndpoint: { browseId: 'VLPLc' } },
                    }),
                  ],
                },
              },
            },
          },
        ],
      },
    },
  });
  it('is read as cards always were', () => {
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0].title).toBe('Results');
    expect(page.rows[0].items).toEqual([
      {
        kind: 'video',
        id: 'vid',
        title: 'Title vid',
        lines: ['KoothBrush', '535k views · 1 yr ago'],
        picture: 'https://i.ytimg.com/a.jpg',
        length: '7:03',
        by: 'UCsomeone',
      },
      expect.objectContaining({ id: 'sho', kind: 'video', short: true }),
      expect.objectContaining({
        id: 'VLPLc',
        kind: 'playlist',
        length: '16 lessons',
      }),
    ]);
  });
});

describe('parseWatch', () => {
  const answer = {
    contents: {
      singleColumnWatchNextResults: {
        results: {
          results: {
            contents: [
              {
                videoMetadataRenderer: {
                  owner: {
                    videoOwnerRenderer: {
                      title: { simpleText: '3Blue1Brown' },
                      navigationEndpoint: {
                        browseEndpoint: { browseId: 'UCx' },
                      },
                      subscriberCountText: { simpleText: '8.86m subscribers' },
                      subscribeButton: {
                        subscribeButtonRenderer: {
                          subscribed: true,
                          channelId: 'UCx',
                        },
                      },
                    },
                  },
                },
              },
            ],
          },
        },
      },
    },
    transportControls: {
      likeButtonRenderer: {
        target: { videoId: 'v' },
        likeStatus: 'LIKE',
        likeCountText: { simpleText: '246k' },
      },
    },
    engagementPanels: [
      {
        expandableVideoDescriptionBodyRenderer: {
          descriptionBodyText: text('About vectors'),
        },
      },
    ],
    frameworkUpdates: {
      entityBatchUpdate: {
        mutations: [
          {
            payload: {
              macroMarkersListEntity: {
                markersList: {
                  markerType: 'MARKER_TYPE_CHAPTERS',
                  markers: [
                    { title: { simpleText: 'One' }, startMillis: '0' },
                    { title: { simpleText: 'Two' }, startMillis: '172480' },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  };
  it('reads what a video says of itself', () => {
    expect(parseWatch(answer)).toEqual({
      channel: {
        id: 'UCx',
        name: '3Blue1Brown',
        about: '8.86m subscribers',
        subscribed: true,
      },
      rating: 'like',
      likes: '246k',
      description: 'About vectors',
      chapters: [
        { title: 'One', startMs: 0 },
        { title: 'Two', startMs: 172480 },
      ],
    });
  });
  it('makes do with nothing', () => {
    expect(parseWatch({})).toEqual({ rating: 'none', chapters: [] });
  });
});

describe("a channel's page", () => {
  const chip = (name: string, token: string) => ({
    chipViewModel: {
      text: name,
      tapCommand: { innertubeCommand: { continuationCommand: { token } } },
    },
  });
  const tab = (title: string, params: string) => ({
    tabRenderer: { title, endpoint: { browseEndpoint: { params } } },
  });
  const answer = {
    metadata: {
      channelMetadataRenderer: {
        title: '3Blue1Brown',
        avatar: {
          thumbnails: [{ url: 'https://yt3.ggpht.com/a', width: 900 }],
        },
      },
    },
    header: {
      pageHeaderRenderer: {
        content: {
          pageHeaderViewModel: {
            banner: {
              imageBannerViewModel: {
                image: {
                  sources: [
                    { url: 'https://yt3/small', width: 1060 },
                    { url: 'https://yt3/large', width: 2560 },
                  ],
                },
              },
            },
            metadata: {
              contentMetadataViewModel: {
                metadataRows: [
                  { metadataParts: [{ text: { content: '@3blue1brown' } }] },
                  {
                    metadataParts: [
                      { text: { content: '8.86m subscribers' } },
                      { text: { content: '255 videos' } },
                    ],
                  },
                ],
              },
            },
          },
        },
      },
    },
    contents: {
      tabs: [
        tab('Home', 'EghmZWF0dXJlZPIGBAoCMgA%3D'),
        tab('Videos', 'EgZ2aWRlb3PyBgQKAjoA'),
        tab('Live', 'EgdzdHJlYW1z8gYECgJ6AA%3D%3D'),
        tab('Store', 'EgVzdG9yZfIGBAoCGgA%3D'),
        {
          chipBarViewModel: {
            chips: [chip('Latest', 'L'), chip('Popular', 'P')],
          },
        },
      ],
    },
  };
  it('has its head and the lists that play here', () => {
    expect(parseChannel('UCx', answer)).toEqual({
      id: 'UCx',
      name: '3Blue1Brown',
      picture: 'https://yt3.ggpht.com/a',
      about: '8.86m subscribers · 255 videos',
      banner: 'https://yt3/large',
      parts: [
        { kind: 'videos', name: 'Videos', ask: 'EgZ2aWRlb3PyBgQKAjoA' },
        { kind: 'live', name: 'Live', ask: 'EgdzdHJlYW1z8gYECgJ6AA%3D%3D' },
      ],
    });
  });
  it('has the orders its videos come in', () => {
    expect(parseOrders(answer)).toEqual([
      { name: 'Latest', ask: 'L' },
      { name: 'Popular', ask: 'P' },
    ]);
  });
});

it("reads the account's own playlists", () => {
  const option = (id: string, has: string) => ({
    playlistAddToOptionRenderer: {
      playlistId: id,
      title: { simpleText: id },
      containsSelectedVideos: has,
    },
  });
  expect(
    parseOwnPlaylists({
      contents: [option('WL', 'NONE'), option('PL1', 'ALL')],
    })
  ).toEqual([
    { id: 'WL', title: 'WL', has: false },
    { id: 'PL1', title: 'PL1', has: true },
  ]);
});

it('reads suggestions, and nothing from a page of anything else', () => {
  expect(
    parseSuggestions(
      '["linear a",[["linear actuator",0,[512]],["linear algebra",0]],{"k":1}]'
    )
  ).toEqual(['linear actuator', 'linear algebra']);
  expect(parseSuggestions('<html>')).toEqual([]);
});

it("takes a channel's playlist for one, though the website's plays at once", () => {
  const page = parsePage({
    contents: [
      {
        lockupViewModel: {
          contentId: 'PLone',
          contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST',
          metadata: {
            lockupMetadataViewModel: {
              title: { content: 'Puzzles' },
              metadata: {
                contentMetadataViewModel: {
                  metadataRows: [
                    { metadataParts: [{ text: { content: 'Playlist' } }] },
                    {
                      metadataParts: [
                        {
                          text: {
                            content: 'View full playlist',
                            commandRuns: [
                              {
                                onTap: {
                                  innertubeCommand: {
                                    browseEndpoint: { browseId: 'VLPLone' },
                                  },
                                },
                              },
                            ],
                          },
                        },
                      ],
                    },
                  ],
                },
              },
            },
          },
          rendererContext: {
            commandContext: {
              onTap: {
                innertubeCommand: {
                  watchEndpoint: { videoId: 'first', playlistId: 'PLone' },
                },
              },
            },
          },
        },
      },
    ],
  });
  expect(page.rows[0].items).toEqual([
    { kind: 'playlist', id: 'VLPLone', title: 'Puzzles', lines: ['Playlist'] },
  ]);
});
