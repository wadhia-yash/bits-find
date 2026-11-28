/**
 * TanStack Query hooks over the backend facade.
 *
 * They go through backend.ts rather than api.ts directly, so they work the same
 * on the REST API, Firebase or the on-device pilot. Mutations invalidate the
 * queries they touch instead of patching the cache by hand.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import * as backend from '../services/backend';
import { CampusAlert, CampusId, Handover, Item, Match, User } from '../types';

export const queryKeys = {
  items: (campusId: CampusId) => ['items', campusId] as const,
  item: (id: string) => ['item', id] as const,
  matches: (uid: string) => ['matches', uid] as const,
  handovers: (itemId: string) => ['handovers', itemId] as const,
  alerts: (campusId: CampusId) => ['alerts', campusId] as const,
};

/* ---------------------------------------------------------------- queries */

export function useCampusItems(campusId: CampusId | undefined) {
  return useQuery({
    queryKey: queryKeys.items(campusId!),
    queryFn: () => backend.items.byCampus(campusId!),
    enabled: !!campusId,
  });
}

export function useItem(id: string | undefined, campusId: CampusId | undefined) {
  return useQuery({
    queryKey: queryKeys.item(id!),
    queryFn: async () => (await backend.items.byId(id!, campusId!)) ?? null,
    enabled: !!id && !!campusId,
  });
}

/** Needs the campus feed first — on Firebase and the pilot it is scoped to it. */
export function useMatches(uid: string | undefined, visibleItems: Item[] | undefined) {
  return useQuery({
    queryKey: queryKeys.matches(uid!),
    queryFn: () => backend.matches.forUser(uid!, visibleItems!),
    enabled: !!uid && !!visibleItems,
  });
}

export function useItemHandovers(itemId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.handovers(itemId!),
    queryFn: () => backend.handovers.forItem(itemId!),
    enabled: !!itemId,
  });
}

export function useCampusAlerts(campusId: CampusId | undefined) {
  return useQuery({
    queryKey: queryKeys.alerts(campusId!),
    queryFn: () => backend.alerts.byCampus(campusId!),
    enabled: !!campusId,
  });
}

/* -------------------------------------------------------------- mutations */

export function useCreateItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<Item, 'id' | 'createdAt' | 'expiresAt' | 'status'>) =>
      backend.items.create(input),
    onSuccess: (item) => qc.invalidateQueries({ queryKey: queryKeys.items(item.campusId) }),
  });
}

export function useUpdateItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; actorId: string; patch: Partial<Item> }) =>
      backend.items.update(v.id, v.actorId, v.patch),
    onSuccess: (_, v) => {
      qc.invalidateQueries({ queryKey: ['items'] });
      qc.invalidateQueries({ queryKey: queryKeys.item(v.id) });
    },
  });
}

export function useCreateMatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<Match, 'id' | 'createdAt' | 'status'>) =>
      backend.matches.create(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['matches'] }),
  });
}

export function useUpdateMatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { itemId: string; matchId: string; patch: Partial<Match> }) =>
      backend.matches.update(v.itemId, v.matchId, v.patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['matches'] }),
  });
}

export function useCreateHandover() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<Handover, 'id' | 'submittedAt'>) => backend.handovers.create(input),
    onSuccess: (h) => qc.invalidateQueries({ queryKey: queryKeys.handovers(h.itemId) }),
  });
}

export function useUpdateHandover() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; patch: Partial<Handover> }) =>
      backend.handovers.update(v.id, v.patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['handovers'] }),
  });
}

export function useMarkAlertsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (campusId: CampusId) => backend.alerts.markAllRead(campusId),
    onSuccess: (_, campusId) => {
      // Flip the badge straight away; the refetch confirms it.
      qc.setQueryData<CampusAlert[]>(queryKeys.alerts(campusId), (prev) =>
        prev?.map((a) => ({ ...a, read: true })),
      );
      qc.invalidateQueries({ queryKey: queryKeys.alerts(campusId) });
    },
  });
}

export function useUpdateUser() {
  return useMutation({
    mutationFn: (v: { uid: string; patch: Partial<User>; current: User }) =>
      backend.users.update(v.uid, v.patch, v.current),
  });
}
