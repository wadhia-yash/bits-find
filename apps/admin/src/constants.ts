import type { ItemStatus } from './types';

/** Product name shown in the sidebar and the browser tab. */
export const PRODUCT_NAME = 'LnF';

/** Value of the branch dropdown that means "no filter". */
export const ALL = 'ALL';

/** Status buttons on the Lost items page. */
export const STATUS_FILTERS: (ItemStatus | typeof ALL)[] = [ALL, 'OPEN', 'CLAIM_PENDING', 'RETURNED', 'EXPIRED'];

/** How many rows the Overview "Recent items" table shows. */
export const RECENT_ITEMS_LIMIT = 8;

/** Label used when grouping every non-screen place together. */
export const COMMON_AREAS_LABEL = 'Common areas';

/** Browser storage key for the sign-in token. */
export const TOKEN_STORAGE_KEY = 'lnf-admin-token';

/** Mock API: tokens it hands out start with this. */
export const MOCK_TOKEN_PREFIX = 'mock-token.';

/** Mock API: random delay range for every response, so loading states show. */
export const MOCK_DELAY_MS = { min: 250, max: 650 };
