import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { Button } from '@aiostreams/ui/button';
import { LuffyError } from '@aiostreams/ui/shared/luffy-error';
import { PageBody, PageHeader, PageMessage } from '@/components/shell/page';
import { RoadTile } from '@/features/road-maps/card';
import { forHome, type RoadCard } from '@/features/road-maps/road';
import {
  useRoadMapsShown,
  useRoadPrefs,
  useRoads,
} from '@/features/road-maps/use-roads';
import { useAction } from '@/lib/input/dispatch';
import { navigate, to } from '@/lib/paths';
import { FranchisePage } from './_components/franchise';
import { RoadPage } from './_components/road';

/** Every franchise, one franchise, or the road through it. */
export function RoadMapsPage({
  map,
  road,
  at,
}: {
  map?: string;
  road?: boolean;
  at?: string;
}) {
  if (map && road) return <RoadPage key={map} id={map} at={at} />;
  if (map) return <FranchisePage key={map} id={map} />;
  return <AllRoads />;
}

function sections(roads: RoadCard[]) {
  const underWay = roads.filter((road) => road.At && road.State !== 'done');
  const rest = roads.filter((road) => !underWay.includes(road));
  const known = [
    { id: 'superheroes', name: t`Superheroes` },
    { id: 'sci-fi', name: t`Science fiction` },
    { id: 'fantasy', name: t`Fantasy` },
    { id: 'horror', name: t`Horror` },
  ];
  const others = rest.filter(
    (road) => !known.some((kind) => kind.id === road.Category)
  );
  return [
    { id: 'under-way', name: t`Under way`, roads: underWay },
    ...known.map((kind) => ({
      ...kind,
      roads: rest.filter((road) => road.Category === kind.id),
    })),
    { id: 'other', name: t`Drama, crime and more`, roads: others },
  ].filter((section) => section.roads.length);
}

function AllRoads() {
  const shown = useRoadMapsShown();
  const roads = useRoads(shown);
  const { prefs, setOnHome } = useRoadPrefs();
  const [choosing, setChoosing] = React.useState(false);
  useAction('back', () => setChoosing(false), choosing);
  const all = React.useMemo(
    () => forHome(roads.data?.Items ?? [], {}),
    [roads.data]
  );
  const onHome = (id: string) => prefs.home?.[id] !== false;
  const none = all.every((road) => !onHome(road.Id));
  if (!shown || roads.isError)
    return (
      <PageMessage>
        <LuffyError title={t`Road maps couldn't be read`} className="mt-0">
          <p className="text-sm text-[--muted]">
            <Trans>The server may need its update first.</Trans>
          </p>
        </LuffyError>
      </PageMessage>
    );
  return (
    <PageBody>
      <PageHeader
        title={t`Road maps`}
        bar={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              intent={choosing ? 'white' : 'gray-subtle'}
              className="rounded-full"
              onClick={() => setChoosing(!choosing)}
            >
              {choosing ? t`Done` : t`Choose what Home shows`}
            </Button>
            {choosing && (
              <Button
                intent="gray-subtle"
                className="rounded-full"
                onClick={() =>
                  setOnHome(
                    all.map((road) => road.Id),
                    none
                  )
                }
              >
                {none ? t`Show all` : t`Hide all`}
              </Button>
            )}
          </div>
        }
      />
      {sections(all).map((section) => (
        <section key={section.id} className="space-y-4">
          <h2 className="text-xl font-semibold">{section.name}</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-5">
            {section.roads.map((road) => (
              <RoadTile
                key={road.Id}
                road={road}
                picked={choosing ? onHome(road.Id) : undefined}
                onOpen={() =>
                  choosing
                    ? setOnHome([road.Id], !onHome(road.Id))
                    : navigate(to.roadMaps(road.Id))
                }
              />
            ))}
          </div>
        </section>
      ))}
      <p className="max-w-3xl text-sm text-[--muted]">
        <Trans>
          Watch orders from the Doomsday project by tjklint (GPL-3.0), with TV
          families from Kometa (MIT) and more added here. Emblems from
          game-icons.net by Lorc, Delapouite and contributors (CC BY 3.0).
        </Trans>
      </p>
    </PageBody>
  );
}
