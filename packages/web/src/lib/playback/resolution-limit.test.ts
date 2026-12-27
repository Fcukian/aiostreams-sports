import { expect, it } from 'vitest';
import type { SourceInfo } from '@/lib/jellyfin/types';
import { withinLimit } from './resolution-limit';

/* eslint-disable lingui/no-unlocalized-strings -- names for whoever reads a failure */
const version = (resolution?: string, live = false) =>
  ({ IsInfiniteStream: live, aiostreams: { resolution } }) as SourceInfo;
const uhd = version('2160p');
const qhd = version('1440p');
const fhd = version('1080p');
const unknown = version('Unknown');

it('lists what the device plays, and any of unknown size', () => {
  expect(withinLimit([uhd, qhd, fhd, unknown], 1080)).toEqual([fhd, unknown]);
  expect(withinLimit([uhd, fhd], 2160)).toEqual([uhd, fhd]);
});

it('lists everything without a limit, or where nothing fits', () => {
  expect(withinLimit([uhd, fhd], undefined)).toEqual([uhd, fhd]);
  expect(withinLimit([uhd, qhd], 1080)).toEqual([uhd, qhd]);
});

it('leaves channels alone', () => {
  const channel = version('2160p', true);
  expect(withinLimit([channel, fhd], 1080)).toEqual([channel, fhd]);
});
