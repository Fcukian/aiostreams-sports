import { t } from '@lingui/core/macro';
import {
  LuBell,
  LuBellRing,
  LuBookmark,
  LuInfo,
  LuThumbsDown,
  LuThumbsUp,
} from 'react-icons/lu';
import { ControlButton } from '@/features/player/buttons';
import { useRating, useSubscribed, useTubeLibrary } from './library';
import { openTubeMenu } from './menu';
import type { TubeWatch } from './parse';
import { known } from './run';

/** What YouTube has under a video, among the player's buttons. */
export function TubeButtons({
  id,
  name,
  about,
  watch,
}: {
  id: string;
  name: string;
  about: string;
  watch: TubeWatch | undefined;
}) {
  const { signedIn, rate, subscribe } = useTubeLibrary();
  const rating = useRating(id, watch?.rating);
  const channel = watch?.channel;
  const subscribed = useSubscribed(channel?.id, channel?.subscribed);
  const item = known(id) ?? {
    kind: 'video' as const,
    id,
    title: name,
    lines: about ? [about] : [],
  };
  const likes = watch?.likes;
  const press = (next: 'like' | 'dislike') => () =>
    void rate(id, rating, rating === next ? 'none' : next);
  const of = channel?.name ?? '';
  return (
    <>
      {signedIn && (
        <>
          <ControlButton
            name="like"
            label={
              rating === 'like'
                ? t`Liked`
                : likes
                  ? t`Like (${likes})`
                  : t`Like`
            }
            aria-pressed={rating === 'like'}
            onClick={press('like')}
          >
            <LuThumbsUp className={rating === 'like' ? 'fill-current' : ''} />
          </ControlButton>
          <ControlButton
            name="dislike"
            label={rating === 'dislike' ? t`Disliked` : t`Dislike`}
            aria-pressed={rating === 'dislike'}
            onClick={press('dislike')}
          >
            <LuThumbsDown
              className={rating === 'dislike' ? 'fill-current' : ''}
            />
          </ControlButton>
          {channel && (
            <ControlButton
              name="subscribe"
              label={
                subscribed ? t`Subscribed to ${of}` : t`Subscribe to ${of}`
              }
              aria-pressed={!!subscribed}
              onClick={() => void subscribe(channel.id, !subscribed)}
            >
              {subscribed ? (
                <LuBellRing className="fill-current" />
              ) : (
                <LuBell />
              )}
            </ControlButton>
          )}
          <ControlButton
            name="save"
            label={t`Save`}
            onClick={() =>
              openTubeMenu({
                item: { ...item, by: channel?.id ?? item.by },
                playing: true,
              })
            }
          >
            <LuBookmark />
          </ControlButton>
        </>
      )}
      {watch && (
        <ControlButton
          name="about"
          label={t`Description`}
          onClick={() => openTubeMenu({ item, part: 'about', watch, about })}
        >
          <LuInfo />
        </ControlButton>
      )}
    </>
  );
}
