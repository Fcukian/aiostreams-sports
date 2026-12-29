/* eslint-disable lingui/no-unlocalized-strings -- guide text to read */
import { describe, expect, it } from 'vitest';
import {
  namedTitle,
  pickEpisode,
  pickTitle,
  wantedOf,
  type Candidate,
} from './find-title';

const c = (name: string, year: number, movie = false): Candidate => ({
  id: `${name}${year}${movie}`,
  name,
  year,
  movie,
});

describe('reading a programme', () => {
  it('leaves only the name', () => {
    for (const [title, name] of [
      ['New: Pointless', 'Pointless'],
      ['FILM: The Shawshank Redemption (1994)', 'The Shawshank Redemption'],
      ['The Rookie ᴺᴱᵂ', 'The Rookie'],
      ['Line of Duty S5 E3', 'Line of Duty'],
      ['Live: New: Taskmaster HD', 'Taskmaster'],
      ['Casualty (AD) [S]', 'Casualty'],
      ['1917', '1917'],
      ['2012 (2009)', '2012'],
      ['24', '24'],
    ])
      expect(wantedOf({ title }).name).toBe(name);
  });
  it('finds season and episode however guides write them', () => {
    for (const overview of [
      '(S5 Ep3) Tense.',
      'Series 5, Episode 3. Tense.',
      'S05E03 - Tense',
      'Season 5 Episode 3',
      '5x03 Tense',
      '[S5, E3]',
    ])
      expect(wantedOf({ title: 'Line of Duty', overview })).toMatchObject({
        season: 5,
        episode: 3,
        movie: false,
      });
  });
  it('knows a film by its label, or its year and length', () => {
    expect(wantedOf({ title: 'Movie: Heat' }).movie).toBe(true);
    expect(
      wantedOf({ title: 'Heat', overview: '1995 crime drama.', minutes: 200 })
    ).toMatchObject({ movie: true, year: 1995 });
    expect(wantedOf({ title: 'Heat', minutes: 30 }).movie).toBe(false);
    expect(wantedOf({ title: 'Heat', minutes: 65 }).movie).toBeUndefined();
  });
});

describe('choosing the title', () => {
  const pick = (p: Parameters<typeof wantedOf>[0], found: Candidate[]) => {
    const { sure, maybe } = pickTitle(wantedOf(p), found);
    return sure ? `${sure.name} ${sure.year}` : maybe.length;
  };
  it('opens the only one of that name', () => {
    expect(
      pick({ title: 'New: The Rookie', minutes: 45 }, [
        c('The Rookie', 2018),
        c('The Rookie: Feds', 2022),
        c('The Rookie', 1990, true),
      ])
    ).toBe('The Rookie 2018');
  });
  it('tells remakes apart by year, and asks without one', () => {
    const dune = [
      c('Dune', 2021, true),
      c('Dune', 1984, true),
      c('Dune: Part Two', 2024, true),
    ];
    expect(pick({ title: 'Dune (1984)', minutes: 150 }, dune)).toBe(
      'Dune 1984'
    );
    expect(pick({ title: 'Film: Dune' }, dune)).toBe(2);
  });
  it('asks between shows of one name', () => {
    expect(
      pick({ title: 'The Office', overview: 'S2 Ep1', minutes: 30 }, [
        c('The Office', 2005),
        c('The Office', 2001),
      ])
    ).toBe(2);
  });
  it('takes nothing that only shares a word', () => {
    expect(
      pick({ title: 'Heat' }, [
        c('Heathers', 1989, true),
        c('The Heat', 2013, true),
      ])
    ).not.toBe('Heathers 1989');
    expect(pick({ title: 'BBC News' }, [c('The Newsroom', 2012)])).toBe(0);
  });
  it('sees past spelling', () => {
    expect(
      pick({ title: "Marvel's Agents of SHIELD" }, [
        c("Marvel's Agents of S.H.I.E.L.D.", 2013),
      ])
    ).toBe("Marvel's Agents of S.H.I.E.L.D. 2013");
    expect(
      pick({ title: 'Law and Order', minutes: 50 }, [c('Law & Order', 1990)])
    ).toBe('Law & Order 1990');
  });
});

describe('choosing the episode', () => {
  const e = (s: number, n: number, Name: string) => ({
    ParentIndexNumber: s,
    IndexNumber: n,
    Name,
  });
  const list = [
    e(1, 1, 'Pilot'),
    e(1, 2, 'The Long Night'),
    e(2, 1, 'Episode 1'),
  ];
  it('goes by number, then by a name in the overview', () => {
    expect(
      pickEpisode(wantedOf({ title: 'X', overview: 'S1 Ep2' }), 'S1 Ep2', list)
        ?.Name
    ).toBe('The Long Night');
    expect(
      pickEpisode(
        wantedOf({ title: 'X' }),
        'The Long Night. A storm hits.',
        list
      )?.IndexNumber
    ).toBe(2);
    expect(
      pickEpisode(
        wantedOf({ title: 'X' }),
        'The pilot is ill in episode 1.',
        list
      )
    ).toBeUndefined();
  });
});

describe('namedTitle', () => {
  const of = (id: string, name: string, movie: boolean, year?: number) => ({
    id,
    name,
    movie,
    year,
  });

  it('takes the first of a show listed under several ids', () => {
    const wanted = wantedOf({ title: 'Line of Duty', minutes: 45 });
    const found = [
      of('tt3', 'Line of Duty', true, 2019),
      of('tmdb:1', 'Line of Duty', false, 2012),
      of('tvdb:2', 'Line of Duty', false, 2012),
    ];
    expect(namedTitle(wanted, found)?.id).toBe('tmdb:1');
  });

  it('takes a film for what is as long as one', () => {
    const wanted = wantedOf({ title: 'Paddington', minutes: 110 });
    const found = [
      of('a', 'Paddington', false, 1976),
      of('b', 'Paddington', true, 2014),
    ];
    expect(namedTitle(wanted, found)?.id).toBe('b');
  });

  it('leaves out another name and another year', () => {
    const wanted = wantedOf({ title: 'Film: Dune (1984)', minutes: 150 });
    expect(namedTitle(wanted, [of('a', 'Dune', true, 2021)])).toBeUndefined();
    expect(
      namedTitle(wanted, [of('a', 'Dune Messiah', true, 1984)])
    ).toBeUndefined();
  });
});
