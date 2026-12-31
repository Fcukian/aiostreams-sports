import React from 'react';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { currentHost } from '@/lib/hosts';
import type { JellyfinClient } from '@/lib/jellyfin/client';
import { useFeature } from '@/lib/jellyfin/server-info';
import { useSession } from '@/lib/jellyfin/session';
import { settings, useSetting } from '@/lib/settings';
import { viewerRegion } from '@/features/sports/region';
import {
  parseAccount,
  parseNext,
  parseRelated,
  parseSuggestions,
  signInClient,
  signInScript,
  type TubeItem,
} from './parse';

/*
 * Each profile's own YouTube account. The server keeps it for the profile, so
 * signing in once does for every device; the app asks YouTube itself.
 */

/* eslint-disable lingui/no-unlocalized-strings -- YouTube's API */
const DEVICE_GRANT = 'http://oauth.net/grant_type/device/1.0';
const SCOPE =
  'http://gdata.youtube.com https://www.googleapis.com/auth/youtube-paid-content';
const ACCOUNT_PATH = '/AIOStreams/YouTube/Account';
const CLIENT_VERSION = '7.20260901.15.00';
/** Renewed this long before it runs out. */
const SPARE_MS = 5 * 60_000;

interface Account {
  refreshToken: string;
  clientId: string;
  clientSecret: string;
  name?: string;
  picture?: string;
}

/** What the page shows of it. The rest stays out of the query cache, which is saved. */
type TubeAccount = Pick<Account, 'name' | 'picture'>;

interface Held {
  account: Account;
  access?: { token: string; until: number };
  renewing?: Promise<string>;
}

/** By user id, for as long as the app is open. */
const held = new Map<string, Held>();

export class SignedOutError extends Error {}

export function useYouTubeOffered(): boolean {
  return useFeature('youtube') && !!currentHost().askYouTube;
}

export function useMusicShown(): boolean {
  const [on] = useSetting(settings.interface.music);
  return useYouTubeOffered() && on;
}

export function useYouTubeShown(): boolean {
  const [on] = useSetting(settings.interface.youTube);
  return useYouTubeOffered() && on;
}

function app() {
  const { askYouTube } = currentHost();
  if (!askYouTube) throw new Error('Only the apps can ask YouTube');
  return askYouTube;
}

async function postJson(
  path: string,
  body: object,
  token?: string,
  music?: boolean
): Promise<{ status: number; json: Record<string, unknown> }> {
  const answer = await app()({
    path,
    body: JSON.stringify(body),
    token,
    music,
  });
  if (!answer.status) throw new Error('YouTube could not be reached');
  try {
    return { status: answer.status, json: JSON.parse(answer.body) };
  } catch {
    return { status: answer.status, json: {} };
  }
}

/**
 * YouTube's TV app as other players for TVs have known it for years, for when
 * its page can't be read. An account keeps what it was signed in with.
 */
const KNOWN_CLIENT = {
  id: '861556708454-d6dlm3lh05idd8npek18k6be8ba3oc68.apps.googleusercontent.com',
  secret: 'SboVhoG9s0rNafixCSGGKXAT',
};

/** What YouTube's own TV page signs in as, which changes now and then. */
async function tvClient(): Promise<{ id: string; secret: string }> {
  try {
    const page = await app()({ path: '/tv' });
    const path = signInScript(page.body);
    // The part it is in was once apart from the rest.
    const older = path
      ?.replace('/dg=0/', '/exm=base/ed=1/')
      .replace('/m=base', '/m=main');
    for (const script of new Set([path, older])) {
      if (!script) continue;
      const { body } = await app()({ path: script, find: 'clientId:' });
      const found = signInClient(body);
      if (found) return found;
    }
    console.warn('youtube sign-in: nothing in the TV page', page.status, path);
  } catch (error) {
    console.warn('youtube sign-in', error);
  }
  return KNOWN_CLIENT;
}

async function load(
  client: JellyfinClient,
  userId: string
): Promise<Held | undefined> {
  const known = held.get(userId);
  if (known) return known;
  const { account } = await client.get<{ account: Account | null }>(
    ACCOUNT_PATH
  );
  if (!account) return undefined;
  const fresh: Held = { account };
  held.set(userId, fresh);
  return fresh;
}

async function forget(client: JellyfinClient, userId: string) {
  held.delete(userId);
  await client.delete(ACCOUNT_PATH);
}

async function renew(
  client: JellyfinClient,
  userId: string,
  mine: Held
): Promise<string> {
  const { refreshToken, clientId, clientSecret } = mine.account;
  const { json } = await postJson('/o/oauth2/token', {
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  if (json.error === 'invalid_grant') {
    // Signed out at Google, or by a changed password.
    await forget(client, userId);
    throw new SignedOutError('Signed out of YouTube');
  }
  if (typeof json.access_token !== 'string')
    throw new Error('YouTube did not renew the sign-in');
  mine.access = {
    token: json.access_token,
    until: Date.now() + Number(json.expires_in ?? 3600) * 1000 - SPARE_MS,
  };
  return mine.access.token;
}

function accessOf(
  client: JellyfinClient,
  userId: string,
  mine: Held
): Promise<string> | string {
  if (mine.access && mine.access.until > Date.now()) return mine.access.token;
  mine.renewing ??= renew(client, userId, mine).finally(
    () => (mine.renewing = undefined)
  );
  return mine.renewing;
}

const REGIONS: Record<string, string> = { UK: 'GB' };

function context() {
  const region = viewerRegion();
  const gl = region === 'OTHER' ? undefined : (REGIONS[region] ?? region);
  const hl = navigator.language || 'en';
  return {
    client: {
      clientName: 'TVHTML5',
      clientVersion: CLIENT_VERSION,
      clientScreen: 'WATCH',
      hl,
      ...(gl && { gl }),
      utcOffsetMinutes: -new Date().getTimezoneOffset(),
      tvAppInfo: {
        appQuality: 'TV_APP_QUALITY_FULL_ANIMATION',
        zylonLeftNav: true,
      },
      webpSupport: false,
      animatedWebpSupport: true,
    },
    user: { enableSafetyMode: false, lockedSafetyMode: false },
  };
}

const inner = (name: string, body: object, token?: string) =>
  postJson(
    `/youtubei/v1/${name}?prettyPrint=false`,
    { context: context(), racyCheckOk: true, contentCheckOk: true, ...body },
    token
  );

/** Whom YouTube Music takes this for, so what it offers stays steady. */
let visitor: string | undefined;

/**
 * Asks YouTube Music's catalogue, as nobody: it turns down the sign-in with a
 * code, whose own library comes from the TV app's lists instead.
 */
export async function askMusic(name: string, body: object): Promise<unknown> {
  const { gl, hl } = context().client;
  const day = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const { status, json } = await postJson(
    `/youtubei/v1/${name}?prettyPrint=false`,
    {
      context: {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion: `1.${day}.01.00`,
          hl,
          ...(gl && { gl }),
          ...(visitor && { visitorData: visitor }),
        },
        user: {},
      },
      ...body,
    },
    undefined,
    true
  );
  if (status !== 200) throw new Error(`YouTube Music answered ${status}`);
  const about = json.responseContext as { visitorData?: string } | undefined;
  visitor ??= about?.visitorData;
  return json;
}

/** The website, asked as nobody: what it says is about the thing itself. */
export async function askSite(name: string, body: object): Promise<unknown> {
  const { gl, hl, utcOffsetMinutes } = context().client;
  const day = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const { status, json } = await postJson(
    `/youtubei/v1/${name}?prettyPrint=false`,
    {
      context: {
        client: {
          clientName: 'WEB',
          clientVersion: `2.${day}.01.00`,
          hl,
          ...(gl && { gl }),
          utcOffsetMinutes,
        },
      },
      racyCheckOk: true,
      contentCheckOk: true,
      ...body,
    }
  );
  if (status !== 200) throw new Error(`YouTube answered ${status}`);
  return json;
}

/**
 * What the website, then the TV app, has beside a video, asked as nobody so
 * that it is about the video and not about whose account it is.
 */
export async function askRelated(videoId: string): Promise<TubeItem[]> {
  const related = await askSite('next', { videoId }).then(
    parseRelated,
    () => []
  );
  if (related.length) return related;
  console.warn('youtube related: nothing beside it');
  return parseNext((await inner('next', { videoId })).json);
}

/** What is searched for most that starts like this. Older apps don't ask. */
export async function askSuggestions(typed: string): Promise<string[]> {
  const { hl, gl } = context().client;
  const query = new URLSearchParams({
    client: 'youtube-lr',
    ds: 'yt',
    xhr: 't',
    hl,
    ...(gl && { gl }),
    q: typed,
  });
  const { status, body } = await app()({ path: `/complete/search?${query}` });
  return status === 200 ? parseSuggestions(body) : [];
}

/** Tells YouTube of a video that plays, as the profile's account. */
export async function tellStats(
  client: JellyfinClient,
  userId: string,
  path: string
): Promise<boolean> {
  const mine = await load(client, userId);
  if (!mine) return false;
  const token = await accessOf(client, userId, mine);
  const { status } = await app()({ path, token });
  return status >= 200 && status < 300;
}

/** Asks as the profile's account, or as nobody where it has none. */
export async function askTube(
  client: JellyfinClient,
  userId: string,
  name: string,
  body: object
): Promise<unknown> {
  const mine = await load(client, userId);
  const token = mine && (await accessOf(client, userId, mine));
  let answer = await inner(name, body, token);
  if (answer.status === 401 && mine) {
    mine.access = undefined;
    answer = await inner(name, body, await accessOf(client, userId, mine));
  }
  if (answer.status !== 200)
    throw new Error(`YouTube answered ${answer.status}`);
  return answer.json;
}

export const accountKey = (userId: string) => ['youtube', userId, 'account'];

export function useTubeAccount() {
  const { client, user } = useSession();
  const userId = user.Id!;
  return useQuery(
    queryOptions({
      queryKey: accountKey(userId),
      queryFn: async (): Promise<TubeAccount | null> => {
        // Asked again, as another device may have signed in or out.
        const known = held.get(userId);
        held.delete(userId);
        const mine = await load(client, userId);
        if (mine && known?.account.refreshToken === mine.account.refreshToken)
          mine.access = known.access;
        return mine
          ? { name: mine.account.name, picture: mine.account.picture }
          : null;
      },
      staleTime: 60_000,
    })
  );
}

export function useSignOut() {
  const { client, user } = useSession();
  const queries = useQueryClient();
  return async () => {
    const token = held.get(user.Id!)?.account.refreshToken;
    await forget(client, user.Id!);
    // Best effort: it is gone from here either way.
    if (token)
      void postJson('/o/oauth2/revoke', { token }).catch(() => undefined);
    queries.setQueryData(accountKey(user.Id!), null);
    queries.removeQueries({ queryKey: ['youtube', user.Id!, 'list'] });
  };
}

interface SigningIn {
  /** What is typed at `address`, once YouTube gives one. */
  code?: string;
  address?: string;
  failed?: 'denied' | 'expired' | 'unreached';
  /** What went wrong, for a report. */
  detail?: string;
  again(): void;
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    });
  });

/** Shows a code to approve on a phone, and waits for it, while `on`. */
export function useSigningIn(on: boolean): SigningIn {
  const { client, user } = useSession();
  const queries = useQueryClient();
  const userId = user.Id!;
  const [turn, setTurn] = React.useState(0);
  const [state, setState] = React.useState<Omit<SigningIn, 'again'>>({});
  React.useEffect(() => {
    if (!on) return;
    const stop = new AbortController();
    const { signal } = stop;
    setState({});
    const run = async () => {
      const tv = await tvClient();
      const { status, json: asked } = await postJson('/o/oauth2/device/code', {
        client_id: tv.id,
        scope: SCOPE,
        device_id: crypto.randomUUID?.() ?? String(Math.random()).slice(2),
        device_model: 'ytlr::',
      });
      if (signal.aborted) return;
      if (typeof asked.user_code !== 'string')
        throw new Error(
          `YouTube gave no code (${status} ${String(asked.error ?? '')})`
        );
      setState({
        code: asked.user_code,
        address: String(
          asked.verification_url ?? 'https://www.google.com/device'
        ),
      });
      const until = Date.now() + Number(asked.expires_in ?? 1800) * 1000;
      let wait = Number(asked.interval ?? 5) * 1000;
      while (!signal.aborted) {
        await pause(wait, signal);
        if (signal.aborted) return;
        if (Date.now() > until) return setState({ failed: 'expired' });
        // One missed answer is no reason to ask for another code.
        const answer = await postJson('/o/oauth2/token', {
          client_id: tv.id,
          client_secret: tv.secret,
          code: asked.device_code,
          grant_type: DEVICE_GRANT,
        }).catch(() => undefined);
        if (signal.aborted) return;
        const json = answer?.json ?? {};
        if (json.error === 'slow_down') wait += 5000;
        if (json.error === 'access_denied')
          return setState({ failed: 'denied' });
        if (json.error === 'expired_token')
          return setState({ failed: 'expired' });
        if (
          typeof json.refresh_token !== 'string' ||
          typeof json.access_token !== 'string'
        )
          continue;
        const who = await inner(
          'account/accounts_list',
          {
            accountReadMask: {
              returnOwner: true,
              returnBrandAccounts: true,
              returnPersonaAccounts: false,
            },
          },
          json.access_token
        ).catch(() => undefined);
        const account: Account = {
          refreshToken: json.refresh_token,
          clientId: tv.id,
          clientSecret: tv.secret,
          ...parseAccount(who?.json),
        };
        await client.post(ACCOUNT_PATH, account);
        held.set(userId, {
          account,
          access: {
            token: json.access_token,
            until:
              Date.now() + Number(json.expires_in ?? 3600) * 1000 - SPARE_MS,
          },
        });
        queries.removeQueries({ queryKey: ['youtube', userId, 'list'] });
        queries.setQueryData(accountKey(userId), {
          name: account.name,
          picture: account.picture,
        });
        return;
      }
    };
    run().catch((error) => {
      console.warn('youtube sign-in', error);
      if (!signal.aborted)
        setState({
          failed: 'unreached',
          detail: error instanceof Error ? error.message : String(error),
        });
    });
    return () => stop.abort();
  }, [on, turn, client, userId, queries]);
  return { ...state, again: () => setTurn((n) => n + 1) };
}
