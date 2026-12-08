import { expect, type Browser, type Page } from '@playwright/test';
import { ADMIN, type E2eUser } from './env';

/** The header link only a signed-in GUEST sees; its label follows the UI language. */
export function myReservationsLink(page: Page) {
  return page.getByRole('link', { name: /^(Mes réservations|My reservations)$/ });
}

/**
 * Signs `user` in through the real Keycloak login page, the way a guest does: opens `path` (a guarded page by
 * default, so the app sends the browser to Keycloak and brings it back there), fills the form, and waits until the
 * app shows it is signed in. The SPA keeps tokens in memory, so a later page.goto() reload signs in again silently
 * (hidden prompt=none iframe on the Keycloak session cookie) rather than through this form.
 */
export async function signIn(page: Page, user: E2eUser, path = '/reservations'): Promise<void> {
  await page.goto(path);
  // Keycloak's form: ids are stable whatever the login page language
  await page.locator('#username').fill(user.username);
  await page.locator('#password').fill(user.password);
  await page.locator('#kc-login').click();
  await expect(myReservationsLink(page)).toBeVisible({ timeout: 30_000 });
}

/**
 * An access token for `user` (HOTEL_ADMIN by default), taken from the app itself: signs in in a fresh context,
 * lands on /reservations and reads the Authorization header of the app's own call to its API (/api/v1/..., on the
 * app's origin behind the e2e proxy).
 * No realm change, no password grant. The context is closed before returning.
 *
 * Keycloak access tokens live 5 minutes (realm accessTokenLifespan): fetch one right before a batch of admin calls,
 * never keep it for the whole run.
 */
export async function adminToken(browser: Browser, user: E2eUser = ADMIN): Promise<string> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const apiCall = page.waitForRequest(
      (req) => new URL(req.url()).pathname.startsWith('/api/v1/') && req.headers()['authorization'] !== undefined,
      { timeout: 45_000 },
    );
    // Waited for together: a failed sign-in must not leave the pending wait to reject unhandled
    const [request] = await Promise.all([apiCall, signIn(page, user)]);
    const header = request.headers()['authorization'] ?? '';
    const match = /^Bearer (\S+)$/.exec(header);
    if (!match) {
      throw new Error('adminToken: the app sent no Bearer token to the API');
    }
    return match[1];
  } finally {
    await context.close();
  }
}
