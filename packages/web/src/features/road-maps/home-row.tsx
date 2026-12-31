import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { BiMapAlt } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { MediaRow } from '@/components/media/media-row';
import { navigate, to } from '@/lib/paths';
import { RoadTile } from './card';
import { forHome } from './road';
import { useRoadMapsShown, useRoadPrefs, useRoads } from './use-roads';

const ON_HOME = 20;

/** Home's row of franchises, those under way first. */
export function HomeRoadMapsRow() {
  const shown = useRoadMapsShown();
  const { prefs } = useRoadPrefs();
  const roads = useRoads(shown);
  if (!shown) return null;
  return (
    <MediaRow
      id="road-maps"
      title={t`Road maps`}
      shape="poster"
      loading={roads.isLoading}
      action={
        <Button
          size="sm"
          intent="gray-subtle"
          className="rounded-full"
          leftIcon={<BiMapAlt />}
          onClick={() => navigate(to.roadMaps())}
        >
          <Trans>All franchises</Trans>
        </Button>
      }
    >
      {forHome(roads.data?.Items ?? [], prefs)
        .slice(0, ON_HOME)
        .map((road) => (
          <RoadTile
            key={road.Id}
            road={road}
            onOpen={() => navigate(to.roadMaps(road.Id))}
          />
        ))}
    </MediaRow>
  );
}
