/**
 * Every API path the admin panel calls, in one place.
 * The full list with request and response shapes is in apps/admin/README.md.
 */

import { ALL } from '../constants';
import type { BranchFilter } from '../types';

function withBranch(path: string, branchId: BranchFilter): string {
  return branchId === ALL ? path : `${path}?branchId=${encodeURIComponent(branchId)}`;
}

export const ENDPOINTS = {
  login: '/auth/login',
  me: '/me',
  items: (orgId: string, branchId: BranchFilter) =>
    withBranch(`/organizations/${encodeURIComponent(orgId)}/items`, branchId),
  handovers: (orgId: string, branchId: BranchFilter) =>
    withBranch(`/organizations/${encodeURIComponent(orgId)}/handovers`, branchId),
};
