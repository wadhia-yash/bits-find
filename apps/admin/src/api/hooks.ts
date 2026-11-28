/**
 * SWR hooks: the only way pages get data.
 *
 * Each hook's key is the API path, so SWR caches per organization and branch, removes
 * duplicate requests, and refreshes in the background (for example when the tab regains
 * focus). `keepPreviousData` keeps the current numbers on screen while a new branch loads.
 */

import useSWR from 'swr';
import type { AdminHandover, AdminItem, AdminUser, BranchFilter } from '../types';
import { apiFetch } from './client';
import { ENDPOINTS } from './endpoints';

/** Fetcher for every SWR hook: the key is the API path. */
export const fetcher = <T>(path: string) => apiFetch<T>(path);

/** The signed-in admin. Pass `enabled = false` when there is no token yet. */
export function useMe(enabled: boolean) {
  return useSWR<AdminUser>(enabled ? ENDPOINTS.me : null, fetcher, { shouldRetryOnError: false });
}

/** Lost item requests for one organization, optionally one branch. Newest first. */
export function useItems(orgId: string | null, branchId: BranchFilter) {
  return useSWR<AdminItem[]>(orgId ? ENDPOINTS.items(orgId, branchId) : null, fetcher, { keepPreviousData: true });
}

/** Handovers for one organization, optionally one branch. */
export function useHandovers(orgId: string | null, branchId: BranchFilter) {
  return useSWR<AdminHandover[]>(orgId ? ENDPOINTS.handovers(orgId, branchId) : null, fetcher, {
    keepPreviousData: true,
  });
}
