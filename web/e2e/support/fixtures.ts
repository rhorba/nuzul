import { test as base, expect } from '@playwright/test';
import { adminApi, createStayHotel, retireHotel, type Stay, type StayOptions } from './admin-api';
import { adminToken } from './auth';

/** Reuse an admin token this long after it was taken (Keycloak access tokens live 300 s). */
const TOKEN_REUSE_MS = 4 * 60_000;

interface E2eFixtures {
  /** What the `stay` fixture creates; set per file with test.use({ stayOptions: { ... } }). */
  stayOptions: StayOptions;
  /**
   * A fresh hotel with one room type and one room per night, created as the admin before the test (see
   * createStayHotel) and retired after it, so it never crowds later runs' search results. Test-scoped on purpose:
   * the book, sold-out and expired flows each consume or watch that one room, so they must never share it. Costs one
   * admin sign-in (a few seconds) per test that uses it, two when the test outlasts the token. A failed retirement
   * is a warning annotation, never a failure.
   */
  stay: Stay;
}

export const test = base.extend<E2eFixtures>({
  stayOptions: [{}, { option: true }],
  stay: async ({ browser, stayOptions }, use, testInfo) => {
    let token = await adminToken(browser);
    const tokenAt = Date.now();
    const setup = await adminApi(token);
    let stay: Stay;
    try {
      stay = await createStayHotel(setup, stayOptions);
    } finally {
      await setup.dispose();
    }
    await use(stay);
    // Best effort: a hotel left active only lengthens later searches, so it never fails the test
    try {
      // Tokens live 300 s: reuse the setup's while it has a minute left, else sign in again
      if (Date.now() - tokenAt > TOKEN_REUSE_MS) {
        token = await adminToken(browser);
      }
      const teardown = await adminApi(token);
      try {
        await retireHotel(teardown, stay.hotelId);
      } finally {
        await teardown.dispose();
      }
    } catch (error) {
      testInfo.annotations.push({
        type: 'warning',
        description: `could not retire ${stay.hotelName} (${stay.hotelId}): ${String(error)}`,
      });
    }
  },
});

export { expect };
