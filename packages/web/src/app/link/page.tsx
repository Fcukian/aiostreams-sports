import { useSleepStop } from '@/lib/playback/sleep';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiArrowBack, BiCog, BiRefresh, BiSkipNext } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { formatBytes } from '@aiostreams/ui/core/format';
import { useSession } from '@/lib/jellyfin/session';
import {
  usePlaybackPrefs,
  type PlaybackPrefs,
} from '@/lib/jellyfin/user-config';
import type { BaseItemDto, SourceInfo } from '@/lib/jellyfin/types';
import { currentHost, type YouTubeStream } from '@/lib/hosts';
import { useAppPip } from '@/lib/hosts/shell/pip';
import { useAction } from '@/lib/input';
import { settings, useSetting } from '@/lib/settings';
import { navigate, to } from '@/lib/paths';
import { endNowPlaying, useNowPlaying } from '@/lib/playback/now-playing';
import {
  canMinimise,
  closePlayback,
  minimisePlayback,
  stopPlayback,
} from '@/lib/playback/session';
import { asMade } from '@/lib/playback/original-audio';
import { useYouTubeStream } from '@/lib/playback/stream';
import { usePlayer } from '@/lib/playback/use-player';
import type { EngineFactory } from '@/lib/playback/engine';
import type { Chapter } from '@/lib/playback/chapters';
import { linkProblem, parseLink } from '@/lib/playback/links';
import {
  waitingText,
  type EngineSource,
  type EngineStream,
  type FileChoice,
  type StreamStats,
} from '@/lib/streams';
import { useLatest } from '@/hooks/use-latest';
import { PlayerControls } from '@/features/player/controls';
import { Cover } from '@/features/player/cover';
import { PlayerFailure } from '@/features/player/failure';
import { asksFirst, countPlayedOn } from '@/features/player/next-episode';
import {
  report,
  noteLeft,
  resumeAt,
  tellsYouTube,
  watchedOf,
} from '@/features/youtube/history';
import { TubeButtons } from '@/features/youtube/player-buttons';
import { useTubeAccount } from '@/features/youtube/account';
import { Opening } from '@/features/youtube/opening';
import { Recommended } from '@/features/youtube/recommended';
import { UpNextScreen } from '@/features/youtube/up-next-screen';
import { openChannel, playsOn, useTubeNext } from '@/features/youtube/up-next';
import { known } from '@/features/youtube/run';
import { MiniPlayer } from '@/features/player/mini-player';
import {
  pageEngines,
  PlayerSurface,
  useFullWindowFor,
  useKeepAwake,
  useSessionPage,
} from '@/app/player/page';

interface LinkView {
  mini: boolean;
  back(): void;
  stop(): void;
  minimise?: () => void;
}

/** Plays a pasted link in the app's player, as any player would, outside any title. */
export function LinkPage({
  text,
  name,
  startMs,
  request,
  mini,
}: {
  text: string;
  name?: string;
  startMs?: number;
  /** What asked for it, such as the YouTube page, which plays on. */
  request?: string;
  mini: boolean;
}) {
  const link = React.useMemo(() => {
    const parsed = parseLink(text);
    return parsed && name ? { ...parsed, name } : parsed;
  }, [text, name]);
  // Kept, as a new one would open the release again.
  const engineSource = React.useMemo(
    (): EngineSource | null =>
      link?.kind === 'torrent' ? { torrent: link.torrent } : null,
    [link]
  );
  useSessionPage(mini);
  useFullWindowFor(mini);
  React.useEffect(() => endNowPlaying, []);
  const small = useLatest(mini);
  const stop = React.useCallback(() => {
    if (small.current) closePlayback();
    else stopPlayback(to.search());
  }, [small]);
  useSleepStop(stop);
  const minimise = canMinimise()
    ? () => minimisePlayback(to.search())
    : undefined;
  const view: LinkView = {
    mini,
    back: () =>
      minimise && settings.player.back.read() === 'minimise'
        ? minimise()
        : stop(),
    stop,
    minimise,
  };
  const problem = linkProblem(link);
  if (link && !problem) {
    if (link.kind === 'url' || link.kind === 'file')
      return (
        <LinkPlayer
          name={link.name}
          url={link.kind === 'url' ? link.url : link.path}
          startMs={startMs}
          view={view}
        />
      );
    if (link.kind === 'youtube' && !currentHost().resolveYouTube)
      return <YouTubeEmbed id={link.id} name={link.name} view={view} />;
    if (link.kind === 'youtube')
      return (
        <YouTubeLink
          id={link.id}
          name={link.name}
          view={view}
          on={playsOn(request)}
        />
      );
    if (engineSource)
      return <EngineLink source={engineSource} name={link.name} view={view} />;
  }
  const reason = problem?.reason ?? '';
  return (
    <Unplayed name={link?.name ?? text} error={reason} view={view}>
      <PlayerFailure
        message={reason}
        onBack={stop}
        action={
          problem?.inSettings
            ? {
                label: t`Open settings`,
                icon: <BiCog />,
                run: () => navigate(to.settings('player'), { replace: true }),
              }
            : undefined
        }
      />
    </Unplayed>
  );
}

/** What stands in for a title in the player's parts. */
const linkItem = (name: string): BaseItemDto => ({
  Id: 'link',
  Name: name,
  Type: 'Video',
});

function Unplayed({
  name,
  error,
  view,
  children,
}: {
  name: string;
  error?: string;
  view: LinkView;
  children: React.ReactNode;
}) {
  const item = React.useMemo(() => linkItem(name), [name]);
  return view.mini ? <MiniPlayer item={item} error={error} /> : children;
}

function Waiting({
  name,
  status,
  view,
}: {
  name: string;
  status?: string;
  view: LinkView;
}) {
  return (
    <Unplayed name={name} view={view}>
      <WaitingCover name={name} status={status} onBack={view.stop} />
    </Unplayed>
  );
}

function WaitingCover({
  name,
  status,
  onBack,
}: {
  name: string;
  status?: string;
  onBack(): void;
}) {
  useAction('back', onBack);
  const item = React.useMemo(() => linkItem(name), [name]);
  return <Cover item={item} status={status} />;
}

/** Videos played on to with nobody there, after which it waits to be told. */
const UNATTENDED = 20;
/** Times a YouTube link that failed is asked for again before saying so. */
const ATTEMPTS = 2;
/** How often where it is gets kept, for another device to carry on from. */
const KEEP_MS = 60_000;

/** Keeps where a video from the YouTube page is, and tells the account of it. */
function useWatching(id: string, on: boolean) {
  const { client, user } = useSession();
  const userId = user.Id!;
  const signedIn = !!useTubeAccount().data;
  const now = React.useRef({ ms: 0, lengthMs: 0, kept: Date.now() });
  const reports = on && signedIn && tellsYouTube(userId);
  const reporter = React.useMemo(
    () => (reports ? report(client, userId, id) : undefined),
    [client, userId, id, reports]
  );
  const keep = React.useCallback(() => {
    const { ms, lengthMs } = now.current;
    now.current.kept = Date.now();
    // What is live has no place to go back to.
    if (on && !known(id)?.live) noteLeft(userId, id, ms, lengthMs);
  }, [on, userId, id]);
  React.useEffect(() => () => reporter?.stop(), [reporter]);
  React.useEffect(() => keep, [keep]);
  return (ms: number, lengthMs: number) => {
    now.current.ms = ms;
    now.current.lengthMs = lengthMs;
    reporter?.playing(ms, lengthMs);
    if (Date.now() - now.current.kept > KEEP_MS) keep();
  };
}

function YouTubeLink({
  id,
  name,
  view,
  on,
}: {
  id: string;
  name: string;
  view: LinkView;
  /** Plays on to another once it ends. */
  on: boolean;
}) {
  // A link that stops playing is asked for again, and carries on from there.
  const { user } = useSession();
  const [attempt, setAttempt] = React.useState(() => ({
    n: 0,
    at: on ? resumeAt(watchedOf(user.Id!, id), known(id)) : 0,
  }));
  const onProgress = useWatching(id, on);
  const stream = useYouTubeStream(id, attempt.n);
  const { prefs } = usePlaybackPrefs();
  const {
    next,
    previous,
    about,
    picture,
    suggested,
    forYou,
    watch,
    loading,
    play,
  } = useTubeNext(id, on);
  const channel = watch?.channel;
  const [ended, setEnded] = React.useState(false);
  const over = ended && !next && !loading;
  const stop = useLatest(view.stop);
  React.useEffect(() => {
    if (over) stop.current();
  }, [over, stop]);
  const autoplay = prefs.EnableNextEpisodeAutoPlay !== false;
  // Small, there is no room to ask in.
  const straight = ended && view.mini && autoplay && next;
  const latestPlay = useLatest(play);
  React.useEffect(() => {
    if (straight) latestPlay.current(straight);
  }, [straight, latestPlay]);
  const following = {
    onEnded: on ? () => setEnded(true) : undefined,
    onNext: next && (() => play(next)),
    onPrevious: previous && (() => play(previous)),
  };
  if (ended && next && !view.mini)
    return (
      <UpNextScreen
        item={next}
        waits={!autoplay || asksFirst(UNATTENDED)}
        onPlay={() => {
          countPlayedOn();
          play(next);
        }}
        onBack={view.stop}
      />
    );
  if ((ended && loading) || stream.isLoading)
    return on ? (
      <Unplayed name={name} view={view}>
        <OpeningPage
          name={name}
          about={about}
          picture={picture}
          onBack={view.stop}
        />
      </Unplayed>
    ) : (
      <Waiting name={name} view={view} />
    );
  if (!stream.data) {
    const failed = t`This video didn't load.`;
    return (
      <Unplayed name={name} error={failed} view={view}>
        <PlayerFailure
          message={failed}
          onBack={view.stop}
          action={
            next && {
              label: t`Play the next one`,
              icon: <BiSkipNext />,
              run: () => play(next),
            }
          }
        />
      </Unplayed>
    );
  }
  return (
    <LinkPlayer
      key={attempt.n}
      {...following}
      startMs={attempt.at}
      cover={
        on
          ? (hidden) => (
              <Opening
                name={name}
                about={about}
                picture={picture}
                hidden={hidden}
              />
            )
          : undefined
      }
      caption={about}
      onAgain={(at) => setAttempt(({ n }) => ({ n: n + 1, at }))}
      tries={ATTEMPTS - attempt.n}
      over={
        <Recommended
          id={id}
          items={suggested}
          forYou={forYou}
          channel={channel}
          onPlay={play}
        />
      }
      chapters={watch?.chapters}
      extra={
        on && <TubeButtons id={id} name={name} about={about} watch={watch} />
      }
      onCaption={
        channel ? () => openChannel(channel.id, channel.name) : undefined
      }
      onProgress={onProgress}
      name={name}
      url={stream.data.url}
      youTube={stream.data}
      view={view}
    />
  );
}

function OpeningPage({
  onBack,
  ...video
}: {
  name: string;
  about: string;
  picture?: string;
  onBack(): void;
}) {
  useAction('back', onBack);
  return <Opening {...video} />;
}

/** YouTube's own player, as its streams open for no other page. */
function YouTubeEmbed({
  id,
  name,
  view,
}: {
  id: string;
  name: string;
  view: LinkView;
}) {
  useAction('back', view.stop);
  return (
    <Unplayed name={name} view={view}>
      <div className="fixed inset-0 z-20 flex flex-col bg-black">
        <div className="flex flex-none items-center gap-3 p-3">
          <Button
            intent="gray-subtle"
            className="rounded-full"
            leftIcon={<BiArrowBack className="rtl:-scale-x-100" />}
            autoFocus
            onClick={view.stop}
          >
            <Trans>Back</Trans>
          </Button>
          <p className="min-w-0 flex-1 truncate font-medium">{name}</p>
          <a
            href={`https://www.youtube.com/watch?v=${id}`}
            target="_blank"
            rel="noreferrer"
            className="flex-none text-sm text-[--muted] underline hover:text-white"
          >
            <Trans>Open on YouTube</Trans>
          </a>
        </div>
        <iframe
          data-ui="youtube-embed"
          title={name}
          src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`}
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="min-h-0 w-full flex-1 border-0"
        />
      </div>
    </Unplayed>
  );
}

const fileName = (path: string) => path.split(/[\\/]/).pop() || path;

/** Opens the release in the app's engine, asking which file where it holds several. */
function EngineLink({
  source,
  name,
  view,
}: {
  source: EngineSource;
  name: string;
  view: LinkView;
}) {
  const [opened, setOpened] = React.useState<{
    url: string;
    stream: EngineStream;
  } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [stats, setStats] = React.useState<StreamStats | null>(null);
  const [asking, setAsking] = React.useState<{
    files: FileChoice[];
    pick(file: FileChoice): void;
  } | null>(null);
  const [picked, setPicked] = React.useState<FileChoice | null>(null);
  const [reload, setReload] = React.useState({ n: 0, at: 0 });
  const onReload = React.useCallback(
    (at: number) => setReload((r) => ({ n: r.n + 1, at })),
    []
  );
  React.useEffect(() => {
    let over = false;
    const stream = currentHost().streams!.open(source, {
      choose: (files) =>
        new Promise((resolve) => {
          if (over) return;
          setAsking({
            files,
            pick: (file) => {
              setAsking(null);
              setPicked(file);
              resolve(file.selector);
            },
          });
        }),
    });
    let unlisten = stream.stats(setStats);
    const stopStats = () => {
      unlisten();
      unlisten = () => {};
    };
    stream.ready.then(
      (url) => {
        stopStats();
        if (!over) setOpened({ url, stream });
      },
      (e: Error) => {
        stopStats();
        if (!over) setError(e.message);
      }
    );
    return () => {
      over = true;
      stopStats();
      stream.close();
    };
  }, [source]);
  const shown = picked ? fileName(picked.name) : name;
  if (error) {
    const failed = t`This link didn't start: ${error}`;
    return (
      <Unplayed name={shown} error={failed} view={view}>
        <PlayerFailure message={failed} onBack={view.stop} />
      </Unplayed>
    );
  }
  if (asking)
    return (
      <Unplayed name={shown} view={view}>
        <FileList
          files={asking.files}
          onPick={asking.pick}
          onBack={view.stop}
        />
      </Unplayed>
    );
  if (!opened)
    return <Waiting name={shown} status={waitingText(stats)} view={view} />;
  return (
    <LinkPlayer
      key={reload.n}
      name={shown}
      url={opened.url}
      stream={opened.stream}
      startMs={reload.at}
      view={view}
      onReload={onReload}
    />
  );
}

function FileList({
  files,
  onPick,
  onBack,
}: {
  files: FileChoice[];
  onPick(file: FileChoice): void;
  onBack(): void;
}) {
  useAction('back', onBack);
  const sorted = React.useMemo(
    () =>
      [...files].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true })
      ),
    [files]
  );
  return (
    <div
      data-ui="link-files"
      className="fixed inset-0 z-20 flex justify-center bg-black/90 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))]"
    >
      <div className="flex min-h-0 w-full max-w-xl flex-col gap-4">
        <div className="flex items-center gap-3">
          <Button
            intent="gray-outline"
            className="rounded-full"
            leftIcon={<BiArrowBack className="rtl:-scale-x-100" />}
            onClick={onBack}
          >
            <Trans>Back</Trans>
          </Button>
          <h1 className="text-lg font-semibold">
            <Trans>Choose a file</Trans>
          </h1>
        </div>
        <ul className="-mx-2 min-h-0 overflow-y-auto">
          {sorted.map((file, i) => (
            <li key={file.selector}>
              <button
                type="button"
                data-focus="own"
                data-ui="link-file"
                autoFocus={i === 0}
                title={file.name}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-start transition-colors hover:bg-white/[0.04] focus-visible:bg-white/10 [[data-tv]_&]:py-3"
                onClick={() => onPick(file)}
              >
                <span className="min-w-0 flex-1 truncate">
                  {fileName(file.name)}
                </span>
                <span className="flex-none text-sm text-[--muted]">
                  {formatBytes(file.size)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

interface LinkPlayerProps {
  name: string;
  url: string;
  /** The app's engine serving it, whose stats get a page. */
  stream?: EngineStream;
  startMs?: number;
  /** Where it is a YouTube video, which can come dubbed. */
  youTube?: YouTubeStream;
  view: LinkView;
  /** Loads it again from there. */
  onReload?(positionMs: number): void;
  /** In place of stopping. */
  onEnded?: () => void;
  onNext?: () => void;
  onPrevious?: () => void;
  /** Drawn over the controls. */
  over?: React.ReactNode;
  /** In place of the title's, until the first frame. */
  cover?: (hidden: boolean) => React.ReactNode;
  /** Under the title, such as whose video it is. */
  caption?: string;
  /** Asks for the link again, and plays on from there. */
  onAgain?(positionMs: number): void;
  /** How often it still does so by itself. */
  tries?: number;
  chapters?: Chapter[];
  /** Buttons of its own. */
  extra?: React.ReactNode;
  onCaption?: () => void;
  /** Told where it is as it plays. */
  onProgress?(positionMs: number, durationMs: number): void;
}

function LinkPlayer(props: LinkPlayerProps) {
  const { prefs, isLoading } = usePlaybackPrefs();
  const { youTube } = props;
  const played = React.useMemo(
    () =>
      youTube
        ? asMade(prefs, youTube.originalLanguage, navigator.language)
        : prefs,
    [prefs, youTube]
  );
  if (isLoading) return <Waiting name={props.name} view={props.view} />;
  return <PlayedLink {...props} prefs={played} />;
}

/** The host's player beneath the page, else the page's own video, behind the title until the first frame. */
function PlayedLink({
  name,
  url,
  stream,
  startMs = 0,
  view,
  onReload,
  onEnded,
  onNext,
  onPrevious,
  over,
  cover,
  caption,
  onAgain,
  tries = 0,
  chapters,
  extra,
  onCaption,
  onProgress,
  prefs,
}: LinkPlayerProps & { prefs: PlaybackPrefs }) {
  const { client } = useSession();
  const video = React.useRef<HTMLVideoElement>(null);
  const [hostPlayer] = React.useState(() => currentHost().player);
  const [engines] = React.useState((): EngineFactory[] =>
    hostPlayer ? [hostPlayer] : pageEngines(video)
  );
  const [subtitleStyle] = useSetting(settings.subtitle.style);
  const item = React.useMemo(() => linkItem(name), [name]);
  // No id, so nothing is kept for a link, such as a subtitle delay.
  const source = React.useMemo(
    (): SourceInfo => ({
      Name: name,
      Container: /\.(mkv|webm|mp4|m4v|mov)(?:[?#]|$)/i.exec(url)?.[1],
    }),
    [name, url]
  );
  const player = usePlayer(engines, {
    client,
    item,
    source,
    url,
    startMs,
    onEnded: onEnded ?? view.stop,
    onFailover: async (at) => {
      if (!onAgain || tries <= 0) return false;
      onAgain(at);
      return true;
    },
    prefs,
    subtitleStyle,
    stream,
    chapters,
    // Reading ahead for pictures would fetch the release out of order.
    thumbnails: stream ? false : undefined,
  });
  const position = useLatest(() => player.playhead.positionMs);
  const { playhead } = player;
  const progress = useLatest(() => {
    const { started, durationMs } = player.state;
    if (started && durationMs) onProgress?.(playhead.positionMs, durationMs);
  });
  React.useEffect(
    () => playhead.subscribe(() => progress.current()),
    [playhead, progress]
  );
  React.useEffect(
    () => stream?.onCorrupt(() => onReload?.(position.current())),
    [stream, onReload, position]
  );
  useKeepAwake(player, !hostPlayer);
  // Without being told, a TV takes it that nothing plays, and its screensaver
  // comes over the video. It has no id, being nothing of the server's.
  const told = React.useMemo(() => ({ ...item, Id: '' }), [item]);
  useNowPlaying(told, player, { onStop: view.stop });
  const { started, error } = player.state;
  const pip = useAppPip();
  const failure = error ?? '';
  return (
    <>
      {!view.mini &&
        (cover ? (
          cover(started || pip)
        ) : (
          <Cover item={item} hidden={started || pip} />
        ))}
      <PlayerSurface
        video={hostPlayer ? undefined : video}
        player={player}
        controls={player}
        item={item}
        source={source}
        mini={view.mini}
        needsPage={!!error}
        onClose={view.stop}
      >
        {(controls) =>
          error ? (
            <PlayerFailure
              message={t`Playback failed: ${failure}`}
              onBack={view.stop}
              action={
                player.retry && {
                  label: player.retry.label,
                  icon: <BiRefresh />,
                  // The same link would only fail again.
                  run: onAgain
                    ? () => onAgain(position.current())
                    : player.retry.run,
                }
              }
            />
          ) : (
            <>
              <PlayerControls
                item={item}
                player={controls}
                onBack={view.back}
                onMinimise={view.minimise}
                onNext={onNext}
                onPrevious={onPrevious}
                steps={onNext || onPrevious ? 'playlist' : undefined}
                caption={caption || undefined}
                pauseScreens={!cover}
                extra={extra}
                onCaption={onCaption}
              />
              {over}
            </>
          )
        }
      </PlayerSurface>
    </>
  );
}
