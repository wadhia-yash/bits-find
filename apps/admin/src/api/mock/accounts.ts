/**
 * Admin accounts the mock API accepts. Demo only: the real API checks passwords itself
 * and the admin panel never stores them.
 */

import type { MockAccount } from '../../types';

export const DEMO_ACCOUNT = {
  email: 'admin@silverscreen.demo',
  password: 'demo1234',
};

export const MOCK_ACCOUNTS: MockAccount[] = [
  {
    password: DEMO_ACCOUNT.password,
    user: {
      id: 'admin-1',
      email: DEMO_ACCOUNT.email,
      name: 'Silverscreen Admin',
      orgIds: ['silverscreen'],
    },
  },
];
