import { z } from 'zod';
import { JellyfinRepository } from '../db/repositories/jellyfin.js';
import { decryptString, encryptString } from '../utils/crypto.js';
import type { WatchScope } from '../watch-state/types.js';

/** Kept beside the display preferences, under an id no client asks for. */
const PREF = 'aiostreams-youtube';

const text = z.string().min(1).max(2048);

export const YouTubeAccountSchema = z.object({
  refreshToken: text,
  /** What the token was given to, as only that can renew it. */
  clientId: text,
  clientSecret: text,
  name: z.string().max(200).optional(),
  picture: z.string().url().max(2048).optional(),
});

type YouTubeAccount = z.infer<typeof YouTubeAccountSchema>;

export async function youTubeAccount(
  scope: WatchScope
): Promise<YouTubeAccount | null> {
  const stored = await JellyfinRepository.getDisplayPrefs(scope, PREF, PREF);
  if (typeof stored?.account !== 'string') return null;
  const opened = decryptString(stored.account);
  if (!opened.success) return null;
  try {
    return YouTubeAccountSchema.safeParse(JSON.parse(opened.data)).data ?? null;
  } catch {
    return null;
  }
}

export async function keepYouTubeAccount(
  scope: WatchScope,
  account: YouTubeAccount
): Promise<void> {
  const sealed = encryptString(JSON.stringify(account));
  if (!sealed.success) throw new Error('The account could not be encrypted');
  await JellyfinRepository.setDisplayPrefs(scope, PREF, PREF, {
    account: sealed.data,
  });
}

export const forgetYouTubeAccount = (scope: WatchScope): Promise<void> =>
  JellyfinRepository.setDisplayPrefs(scope, PREF, PREF, {});
