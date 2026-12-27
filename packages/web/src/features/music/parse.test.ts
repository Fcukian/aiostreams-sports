import { describe, expect, it } from 'vitest';
import { parsePage } from '../youtube/parse';
import {
  musicFrom,
  parseMusic,
  lyricsPage,
  lyricsText,
  songsFirst,
  pairOf,
  relatedPage,
} from './parse';

/* eslint-disable lingui/no-unlocalized-strings -- YouTube Music's answers */
const text = (...parts: string[]) => ({
  runs: parts.map((t) => ({ text: t })),
});
const art = (url: string) => ({
  musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url, width: 544 }] } },
});
const card = (title: string, subtitle: string[], endpoint: object) => ({
  musicTwoRowItemRenderer: {
    title: text(title),
    subtitle: text(...subtitle),
    thumbnailRenderer: art('https://lh3/a'),
    navigationEndpoint: endpoint,
  },
});
const song = (id: string, columns: object[], extra: object = {}) => ({
  musicResponsiveListItemRenderer: {
    playlistItemData: { videoId: id },
    flexColumns: columns.map((c) => ({
      musicResponsiveListItemFlexColumnRenderer: { text: c },
    })),
    ...extra,
  },
});

it('reads the home page: albums, playlists, artists and songs', () => {
  const page = parseMusic({
    contents: {
      sectionListRenderer: {
        contents: [
          {
            musicCarouselShelfRenderer: {
              header: {
                musicCarouselShelfBasicHeaderRenderer: { title: text('New') },
              },
              contents: [
                card('Album', ['Album', ' • ', 'Band'], {
                  browseEndpoint: { browseId: 'MPREb_1' },
                }),
                card('Mix', ['Playlist'], {
                  browseEndpoint: { browseId: 'VLPL1' },
                }),
                card('Band', ['1M subscribers'], {
                  browseEndpoint: { browseId: 'UC1' },
                }),
                card('Podcast', [], {
                  browseEndpoint: { browseId: 'MPSPPL1' },
                }),
              ],
            },
          },
        ],
        continuations: [{ nextContinuationData: { continuation: 'more' } }],
      },
    },
  });
  expect(page.more).toBe('more');
  expect(page.rows[0].title).toBe('New');
  expect(page.rows[0].items.map((i) => [i.kind, i.id])).toEqual([
    ['album', 'MPREb_1'],
    ['playlist', 'VLPL1'],
    ['artist', 'UC1'],
  ]);
});

it("gives an album's songs its cover", () => {
  const page = parseMusic({
    contents: {
      twoColumnBrowseResultsRenderer: {
        secondaryContents: {
          musicShelfRenderer: {
            contents: [
              song('aaaaaaaaaaa', [text('One'), text('Band')], {
                fixedColumns: [
                  {
                    musicResponsiveListItemFixedColumnRenderer: {
                      text: text('3:45'),
                    },
                  },
                ],
              }),
            ],
          },
        },
        tabs: [
          {
            musicResponsiveHeaderRenderer: {
              title: text('The Album'),
              straplineTextOne: text('Band'),
              subtitle: text('Album', ' • ', '2020'),
              thumbnail: art('https://lh3/cover'),
            },
          },
        ],
      },
    },
  });
  expect(page.title).toBe('The Album');
  expect(page.about).toBe('Band • Album • 2020');
  expect(page.rows[0].items[0]).toEqual({
    kind: 'song',
    id: 'aaaaaaaaaaa',
    title: 'One',
    lines: ['Band'],
    picture: 'https://lh3/cover',
    length: '3:45',
  });
});

it('puts the artist first in a search, not what it found', () => {
  const page = parseMusic({
    musicShelfRenderer: {
      title: text('Songs'),
      contents: [
        song('bbbbbbbbbbb', [
          text('Two'),
          text('Song', ' • ', 'Band', ' • ', 'Album', ' • ', '4:05'),
        ]),
      ],
    },
  });
  expect(page.rows[0].title).toBe('Songs');
  expect(page.rows[0].items[0]).toMatchObject({
    lines: ['Band', 'Album'],
    length: '4:05',
  });
});

it("reads what a radio lines up, without each song's video", () => {
  const panel = (id: string) => ({
    playlistPanelVideoRenderer: {
      videoId: id,
      title: text(`Song ${id}`),
      longBylineText: text('Band', ' • ', 'Album'),
      lengthText: text('3:00'),
    },
  });
  const { rows } = parseMusic({
    playlistPanelRenderer: {
      contents: [
        panel('ccccccccccc'),
        {
          playlistPanelVideoWrapperRenderer: {
            primaryRenderer: panel('ddddddddddd'),
            counterpart: [{ counterpartRenderer: panel('videovideov') }],
          },
        },
      ],
    },
  });
  expect(rows[0].items.map((i) => [i.id, i.lines[0]])).toEqual([
    ['ccccccccccc', 'Band'],
    ['ddddddddddd', 'Band'],
  ]);
});

it("takes the library from the TV app's lists", () => {
  const page = musicFrom(
    parsePage({
      gridRenderer: {
        items: [
          {
            tileRenderer: {
              header: {
                trackTileHeaderRenderer: {
                  title: text('Liked one'),
                  duration: text('2:10'),
                },
              },
              onSelectCommand: { watchEndpoint: { videoId: 'eeeeeeeeeee' } },
            },
          },
          {
            tileRenderer: {
              metadata: {
                tileMetadataRenderer: { title: text('Liked album') },
              },
              onSelectCommand: { browseEndpoint: { browseId: 'MPREb_2' } },
            },
          },
        ],
        continuations: [{ nextContinuationData: { continuation: 'grid' } }],
      },
    })
  );
  expect(page.more).toBe('grid');
  expect(page.rows[0].items.map((i) => [i.kind, i.title, i.length])).toEqual([
    ['song', 'Liked one', '2:10'],
    ['album', 'Liked album', undefined],
  ]);
});

describe('songs and their clips', () => {
  const row = (id: string, type: string) => ({
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId: id },
      flexColumns: [
        {
          runs: [
            {
              text: id,
              navigationEndpoint: {
                watchEndpoint: {
                  videoId: id,
                  watchEndpointMusicSupportedConfigs: {
                    watchEndpointMusicConfig: {
                      musicVideoType: `MUSIC_VIDEO_TYPE_${type}`,
                    },
                  },
                },
              },
            },
          ],
        },
        {
          runs: [
            {
              text: 'Band',
              navigationEndpoint: { browseEndpoint: { browseId: 'UCband' } },
            },
            { text: ' • ' },
            {
              text: 'Album',
              navigationEndpoint: { browseEndpoint: { browseId: 'MPREb_a' } },
            },
          ],
        },
      ].map((text) => ({
        musicResponsiveListItemFlexColumnRenderer: { text },
      })),
    },
  });
  it('tells them apart, and knows where each leads', () => {
    const { rows } = parseMusic({
      contents: [
        { musicShelfRenderer: { contents: [row('clip', 'OMV')] } },
        { musicShelfRenderer: { contents: [row('song', 'ATV')] } },
      ],
    });
    expect(songsFirst(rows).map((r) => r.items[0].id)).toEqual([
      'song',
      'clip',
    ]);
    expect(rows[0].items[0].video).toBe(true);
    expect(rows[1].items[0]).toMatchObject({
      by: { id: 'UCband', name: 'Band' },
      album: { id: 'MPREb_a', name: 'Album' },
    });
    expect(rows[1].items[0].video).toBeUndefined();
  });
  it('finds what comes beside one', () => {
    const panel = (id: string, type: string, length: string) => ({
      videoId: id,
      title: text('Song'),
      longBylineText: text('Band'),
      lengthText: text(length),
      navigationEndpoint: {
        watchEndpoint: {
          videoId: id,
          watchEndpointMusicSupportedConfigs: {
            watchEndpointMusicConfig: {
              musicVideoType: `MUSIC_VIDEO_TYPE_${type}`,
            },
          },
        },
      },
    });
    const next = {
      tabs: [
        {
          tabRenderer: {
            endpoint: { browseEndpoint: { browseId: 'MPTRt_1' } },
          },
        },
        {
          tabRenderer: {
            endpoint: { browseEndpoint: { browseId: 'MPLYt_1' } },
          },
        },
        {
          playlistPanelVideoWrapperRenderer: {
            primaryRenderer: {
              playlistPanelVideoRenderer: panel('clip', 'OMV', '5:39'),
            },
            counterpart: [
              {
                counterpartRenderer: {
                  playlistPanelVideoRenderer: panel('song', 'ATV', '3:50'),
                },
              },
            ],
          },
        },
      ],
    };
    // Whichever of the two was asked for.
    for (const id of ['clip', 'song'])
      expect(pairOf(next, id)).toMatchObject({
        song: { id: 'song', length: '3:50' },
        clip: 'clip',
      });
    expect(pairOf(next, 'other')).toEqual({ song: undefined, clip: undefined });
    expect(relatedPage(next)).toBe('MPTRt_1');
    expect(lyricsPage(next)).toBe('MPLYt_1');
    expect(
      lyricsText({
        x: {
          musicDescriptionShelfRenderer: {
            description: { runs: [{ text: 'La' }] },
          },
        },
      })
    ).toBe('La');
  });
});

it('reads an artist: who, how to hear more, and where the rest is', () => {
  const page = parseMusic({
    header: {
      musicImmersiveHeaderRenderer: {
        title: text('Band'),
        description: text('From Leeds.'),
        monthlyListenerCount: text('2M monthly audience'),
        startRadioButton: {
          buttonRenderer: {
            navigationEndpoint: { watchEndpoint: { playlistId: 'RDEMx' } },
          },
        },
      },
    },
    contents: [
      {
        musicShelfRenderer: {
          title: {
            runs: [
              {
                text: 'Songs',
                navigationEndpoint: { browseEndpoint: { browseId: 'VLOLx' } },
              },
            ],
          },
          contents: [song('a', [text('A'), text('Band')])],
        },
      },
    ],
  });
  expect(page).toMatchObject({
    title: 'Band',
    about: '2M monthly audience',
    words: 'From Leeds.',
    radio: 'RDEMx',
  });
  expect(page.rows[0]).toMatchObject({ title: 'Songs', all: { id: 'VLOLx' } });
});

it('keeps moods apart, which are one page asked in many ways', () => {
  const mood = (title: string, colour: number) => ({
    musicNavigationButtonRenderer: {
      buttonText: text(title),
      solid: { leftStripeColor: colour },
      clickCommand: {
        browseEndpoint: {
          browseId: 'FEmusic_moods_and_genres_category',
          params: title,
        },
      },
    },
  });
  const [row] = parseMusic({
    gridRenderer: { items: [mood('Chill', 4278255360), mood('Party', 1)] },
  }).rows;
  expect(row.items.map((i) => [i.title, i.colour])).toEqual([
    ['Chill', '#00ff00'],
    ['Party', '#000001'],
  ]);
});
