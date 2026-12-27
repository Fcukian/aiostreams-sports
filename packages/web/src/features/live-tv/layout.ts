import { t } from '@lingui/core/macro';
import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { LiveGroup } from '@aiostreams/core';
import { useSession } from '@/lib/jellyfin/session';
import { useKey } from '@/lib/jellyfin/queries';
import { useFeature } from '@/lib/jellyfin/server-info';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { toast } from '@/lib/toast';

export type { LiveGroup };

/** Groups of the server's layout, unlike the app's own or a genre's id. */
export const isLayoutGroup = (group: string) => /^(g|own):/.test(group);

/** A change to the user's Live TV; channels go by their item ids. */
type LayoutChange =
  | { op: 'hideChannels'; channels: string[]; hidden: boolean }
  | { op: 'renameChannel'; channel: string; name: string | null }
  | { op: 'moveChannel'; group: string; channel: string; to: number }
  | { op: 'hideGroups'; groups: string[] | null; hidden: boolean }
  | { op: 'renameGroup'; group: string; name: string | null }
  | { op: 'moveGroup'; group: string; to: number }
  | { op: 'addGroup'; name: string; channel?: string }
  | { op: 'deleteGroup'; group: string }
  | { op: 'groupChannel'; group: string; channel: string; member: boolean }
  | { op: 'separate'; channel: string; apart: boolean }
  /** `of` is any of the station's copies. */
  | { op: 'playFirst'; of: string; channel: string | null }
  /** Whether two are one station; `channel` joins `to`. */
  | { op: 'alike'; channel: string; to: string; alike: boolean }
  | { op: 'mergeCopies'; merge: boolean }
  | { op: 'reset' };

interface Layout {
  groups: LiveGroup[];
  /** Copies of a station are listed one by one. */
  apart: boolean;
}

function useLayout<T>(select: (layout: Layout) => T) {
  const { client } = useSession();
  const offered = useFeature('liveLayout');
  return useQuery({
    queryKey: [...useKey(), 'live-groups'],
    queryFn: () => client.get<Layout>('/AIOStreams/LiveTv/Groups'),
    select,
    enabled: offered,
    staleTime: 5 * 60_000,
  });
}

const groupsOf = (layout: Layout) => layout.groups;
const mergedIn = (layout: Layout) => !layout.apart;

/** Every group in the user's order, the hidden with them. */
export const useLayoutGroups = () => useLayout(groupsOf);

/** Whether a station's copies are listed as one. */
export const useMerged = () => useLayout(mergedIn).data ?? true;

/** Resolves once the lists show the change; a failed one says so. */
export function useChangeLayout() {
  const { client } = useSession();
  const queries = useQueryClient();
  const key = useKey();
  return React.useCallback(
    async (change: LayoutChange): Promise<boolean> => {
      try {
        const layout = await client.post<Layout>(
          '/AIOStreams/LiveTv/Layout',
          change
        );
        queries.setQueryData([...key, 'live-groups'], layout);
        // The groups' order is theirs alone, so no list waits on it.
        if (change.op === 'moveGroup') return true;
        if (change.op === 'alike' && !change.alike) return true;
        void queries.invalidateQueries({
          queryKey: [...key, 'sports-channels'],
        });
        await queries.invalidateQueries({
          queryKey: [...key, 'live-channels'],
        });
        return true;
      } catch {
        toast.error(t`Could not save that change`);
        return false;
      }
    },
    [client, queries, key]
  );
}

export const isHidden = (channel: BaseItemDto) =>
  !!(channel as { aiostreams?: { hidden?: boolean } }).aiostreams?.hidden;
