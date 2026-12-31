import { describe, expect, it } from 'vitest';
import { filterParams, filtersFrom, filtersText } from './search';

/* eslint-disable lingui/no-unlocalized-strings -- names of tests */
describe('filterParams', () => {
  // As YouTube's own page asked for them on 31 December 2026.
  it.each([
    [{ kind: 'video' }, 'EgIQAQ%3D%3D'],
    [{ kind: 'short' }, 'EgIQCQ%3D%3D'],
    [{ length: 'short' }, 'EgIYBA%3D%3D'],
    [{ length: 'long' }, 'EgIYAg%3D%3D'],
    [{ posted: 'day' }, 'EgIIAg%3D%3D'],
    [{ posted: 'year' }, 'EgIIBQ%3D%3D'],
    [{ feature: 'live' }, 'EgJAAQ%3D%3D'],
    [{ feature: '4k' }, 'EgJwAQ%3D%3D'],
    [{ feature: 'hdr' }, 'EgPIAQE%3D'],
    [{ order: 'popular' }, 'CAM%3D'],
  ] as const)('%j', (filters, params) =>
    expect(filterParams(filters)).toBe(params)
  );
  it('puts several together', () =>
    expect(
      filterParams({
        kind: 'video',
        length: 'long',
        posted: 'week',
        order: 'popular',
      })
    ).toBe(encodeURIComponent('CAMSBggDEAEYAg==')));
  it('asks for nothing with none', () =>
    expect(filterParams({})).toBeUndefined());
});

it('keeps filters in the address', () => {
  const filters = { kind: 'video', feature: '4k' } as const;
  expect(filtersFrom(filtersText(filters))).toEqual(filters);
  expect(filtersFrom('kind-nonsense.x-y')).toEqual({});
  expect(filtersText({})).toBeUndefined();
});
