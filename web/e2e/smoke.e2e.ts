import { hotelPath } from './support/admin-api';
import { myReservationsLink, signIn } from './support/auth';
import { GUEST } from './support/env';
import { expect, test } from './support/fixtures';
import { listEmails } from './support/mailpit';

// Proves the foundation the booking specs stand on: Keycloak sign-in, admin setup through the API, Mailpit access.
test.describe('e2e foundation', () => {
  test('a guest signs in and lands on their reservations', async ({ page }) => {
    await signIn(page, GUEST);

    await expect(page).toHaveURL(/\/reservations$/);
    await expect(page.getByRole('heading', { level: 1, name: /^(Mes réservations|My reservations)$/ })).toBeVisible();
    await expect(myReservationsLink(page)).toHaveAttribute('aria-current', 'page');
  });

  test('an admin-made hotel shows its room type with a Reserve button', async ({ page, stay }) => {
    await page.goto(hotelPath(stay));

    await expect(page.getByRole('heading', { level: 1, name: stay.hotelName })).toBeVisible();
    const room = page.getByRole('article', { name: stay.roomTypeName });
    await expect(room).toBeVisible();
    await expect(room.getByRole('button', { name: /^(Réserver|Reserve)$/ })).toBeVisible();
  });

  test('Mailpit answers', async () => {
    const page = await listEmails(5);

    expect(page.total).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(page.messages)).toBe(true);
  });
});
