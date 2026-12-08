import { test as base, expect } from '@playwright/test';
import { adminApi, createStayHotel, type Stay } from './admin-api';
import { adminToken } from './auth';

interface E2eFixtures {
  /**
   * A fresh hotel with one room type and one room per night, created as the admin before the test (see
   * createStayHotel). Test-scoped on purpose: the book, sold-out and expired flows each consume or watch that one
   * room, so they must never share it. Costs one admin sign-in (a few seconds) per test that uses it.
   */
  stay: Stay;
}

export const test = base.extend<E2eFixtures>({
  stay: async ({ browser }, use) => {
    const api = await adminApi(await adminToken(browser));
    let stay: Stay;
    try {
      stay = await createStayHotel(api);
    } finally {
      await api.dispose();
    }
    await use(stay);
  },
});

export { expect };
