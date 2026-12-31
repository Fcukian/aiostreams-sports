import { Trans } from '@lingui/react/macro';
import { t } from '@lingui/core/macro';
import React from 'react';
import { BiPlay, BiShuffle } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { goBackInApp, to } from '@/lib/paths';
import { toast } from '@/lib/toast';
import { EditPlaylist } from './edit-playlist';
import { useOwnTubePlaylists, useTubeLibrary } from './library';
import { useWholeList } from './lists';
import type { TubeItem } from './parse';
import { grow } from './run';
import { openVideo } from './up-next';

function shuffled<T>(items: T[]): T[] {
  const all = [...items];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all;
}

/** Plays all of a playlist, and changes it where it is the account's own. */
export function PlaylistActions({
  id,
  name,
  items,
}: {
  id: string;
  name: string;
  /** Those of it loaded so far. */
  items: TubeItem[];
}) {
  const whole = useWholeList();
  const { rename, erase } = useTubeLibrary();
  const [title, setTitle] = React.useState(name);
  const [finding, setFinding] = React.useState(false);
  const videos = items.filter((item) => item.kind === 'video');
  const own = useOwnTubePlaylists(videos[0]?.id).data?.some(
    (playlist) => `VL${playlist.id.replace(/^VL/, '')}` === id
  );
  if (!videos.length) return null;
  const playAll = () => {
    openVideo(videos[0], videos);
    // The rest of a long one, while the first plays.
    void whole(id)
      .then((all) => grow(videos[0].id, all))
      .catch((error) => console.warn('youtube playlist', error));
  };
  const shuffle = async () => {
    setFinding(true);
    const all = await whole(id).catch((error) => {
      console.warn('youtube playlist', error);
      toast.error(t`YouTube didn't answer.`);
      return videos;
    });
    setFinding(false);
    const list = shuffled(all.length ? all : videos);
    openVideo(list[0], list);
  };
  return (
    <div
      data-ui="tube-playlist"
      data-nav-group
      className="flex flex-wrap items-center gap-2"
    >
      <Button
        intent="white"
        className="rounded-full"
        leftIcon={<BiPlay className="text-xl" />}
        data-nav-start
        onClick={playAll}
      >
        <Trans>Play all</Trans>
      </Button>
      <Button
        intent="gray-subtle"
        className="rounded-full"
        leftIcon={<BiShuffle className="text-xl" />}
        loading={finding}
        onClick={() => void shuffle()}
      >
        <Trans>Shuffle</Trans>
      </Button>
      {own && (
        <EditPlaylist
          title={title}
          onRename={async (next) => {
            if (await rename(id, next)) setTitle(next);
          }}
          onErase={async () => {
            if (await erase(id)) goBackInApp(to.youTube('playlists'));
          }}
        />
      )}
    </div>
  );
}
