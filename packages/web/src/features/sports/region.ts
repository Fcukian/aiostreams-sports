/** Where the viewer is, as the leagues say where they are watched, by their clock. */
export function viewerRegion(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  if (/^Europe\/(London|Belfast|Jersey|Guernsey|Isle_of_Man)$/.test(zone))
    return 'UK';
  if (zone === 'Europe/Dublin') return 'IE';
  if (/^Australia\//.test(zone)) return 'AU';
  if (
    /^(Canada\/|America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|Regina|St_Johns|Montreal|Moncton)$)/.test(
      zone
    )
  )
    return 'CA';
  if (
    /^(US\/|Pacific\/Honolulu$|America\/(New_York|Chicago|Denver|Phoenix|Los_Angeles|Anchorage|Detroit|Boise|Indiana\/|Kentucky\/|North_Dakota\/))/.test(
      zone
    )
  )
    return 'US';
  return 'OTHER';
}
