import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useSession } from '@/lib/jellyfin/session';
import { useFranchise, useSimilar } from '@/lib/jellyfin/queries';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { posterUrl, animatedPosterOf } from '@/lib/artwork/urls';
import { itemSubtitle } from '@/lib/format';
import { href, itemPath } from '@/lib/paths';
import { useNear } from '@/hooks/use-in-view';
import { MediaRow } from '@/components/media/media-row';
import { PosterCard } from '@/components/media/cards';
import { ItemMenu } from '@/components/media/item-menu';

function Title({ item, mark }: { item: BaseItemDto; mark?: React.ReactNode }) {
  const { client } = useSession();
  return (
    <ItemMenu item={item}>
      <PosterCard
        href={href(itemPath(item))}
        image={(width) => posterUrl(client, item, { maxWidth: width })}
        animated={animatedPosterOf(item)}
        title={item.Name ?? ''}
        subtitle={itemSubtitle(item)}
        itemType={item.Type}
        watched={item.UserData?.Played}
        favourite={item.UserData?.IsFavorite}
        mark={mark}
      />
    </ItemMenu>
  );
}

/** The rest of its franchise, then what else is like it. Loaded once scrolled near. */
export function Similar({ itemId }: { itemId: string }) {
  const [ref, near] = useNear<HTMLDivElement>('400px');
  const franchise = useFranchise(itemId, near);
  const similar = useSimilar(itemId, near);
  const parts = franchise.data?.Items ?? [];
  // A row coming in above would push down the one being looked through.
  const loading = similar.isLoading || franchise.isLoading;
  const listed = new Set(parts.map((item) => item.Id));
  const others = similar.data?.Items?.filter((item) => !listed.has(item.Id));
  return (
    <div
      ref={ref}
      hidden={!loading && !!others && !others.length && !parts.length}
      className="min-h-[2rem] space-y-10"
    >
      {parts.length > 1 && (
        <MediaRow
          id="franchise"
          title={franchise.data?.Name || t`In this series`}
          shape="poster"
        >
          {parts.map((item) => (
            <Title
              key={item.Id}
              item={item}
              mark={
                item.Id !== itemId ? undefined : item.Type === 'Movie' ? (
                  <Trans>This film</Trans>
                ) : (
                  <Trans>This show</Trans>
                )
              }
            />
          ))}
        </MediaRow>
      )}
      {near && (loading || !!others?.length) && (
        <MediaRow
          id="similar"
          title={t`More like this`}
          shape="poster"
          loading={loading}
        >
          {!loading &&
            others?.map((item) => <Title key={item.Id} item={item} />)}
        </MediaRow>
      )}
    </div>
  );
}
