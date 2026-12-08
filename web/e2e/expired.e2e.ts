import { hotelPath } from './support/admin-api';
import { myReservationsLink, signIn } from './support/auth';
import { GUEST } from './support/env';
import { expect, test } from './support/fixtures';
import { waitForEmail } from './support/mailpit';
import {
  countdown,
  reservationCard,
  reservationsSection,
  revealReservation,
  secondsOf,
} from './support/ui';

const EXPIRED_HEADING = 'Votre réservation temporaire a expiré';

// stack-up.sh runs the API with APP_HOLD_MINUTES=1 and the expiry job every 5 s (APP_EXPIRY_INTERVAL=PT5S)
test('an unpaid hold expires, says so, and gives the room back', async ({ page, stay }) => {
  test.setTimeout(180_000);
  const startedAt = new Date();

  await signIn(page, GUEST, hotelPath(stay));
  await page.getByRole('article', { name: stay.roomTypeName }).getByRole('button', { name: 'Réserver' }).click();

  // The hold page counts down from at most one minute
  await expect(page).toHaveURL(/\/reservations\/[^/]+\/hold$/);
  const reservationId = /\/reservations\/([^/]+)\/hold$/.exec(page.url())![1];
  await expect(countdown(page)).toBeVisible();
  const startSeconds = secondsOf(await countdown(page).innerText());
  const readAt = Date.now();
  expect(startSeconds).toBeGreaterThan(0);
  // 60 s, read on the client through the server's Date header (whole seconds, estimated +0.5 s: hold-clock.ts),
  // shown rounded up: up to one second over is the app's design
  expect(startSeconds).toBeLessThanOrEqual(61);

  // The guest is in the payment form when time runs out (focus then moves to the heading that says why)
  const cardNumber = page.getByLabel('Numéro de carte de test');
  await cardNumber.click();
  // It counts down...
  await expect.poll(async () => secondsOf(await countdown(page).innerText())).toBeLessThan(startSeconds);
  // ...and when it reaches 0 the held layout (countdown included) gives way to the expired state, not before
  const expiredHeading = page.getByRole('heading', { level: 2, name: EXPIRED_HEADING });
  await expect(expiredHeading).toBeVisible({ timeout: 75_000 });
  expect(Date.now() - readAt).toBeGreaterThanOrEqual((startSeconds - 2) * 1000);
  await expect(countdown(page)).toHaveCount(0);
  await expect(expiredHeading).toBeFocused();
  await expect(cardNumber).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Payer .* et confirmer$/ })).toHaveCount(0);

  // After a reload the server itself says EXPIRED (the expiry job runs every 5 s)
  await expect(async () => {
    const read = page.waitForResponse(
      (res) => new URL(res.url()).pathname === `/api/v1/reservations/${reservationId}` && res.request().method() === 'GET',
    );
    await page.reload();
    const body = (await (await read).json()) as { status: string };
    expect(body.status).toBe('EXPIRED');
  }).toPass({ timeout: 30_000, intervals: [2_000, 3_000, 5_000] });
  await expect(page.getByRole('heading', { level: 2, name: EXPIRED_HEADING })).toBeVisible();

  // My reservations lists it under past, expired
  await myReservationsLink(page).click();
  const past = await reservationsSection(page, 'Passées et annulées');
  const listed = reservationCard(past, stay.hotelName);
  await revealReservation(past, listed);
  await expect(listed).toContainText('Expirée');

  // The expiry email names the hotel and goes to the guest
  const mail = await waitForEmail({ subjectIncludes: stay.hotelName, to: GUEST.username, since: startedAt });
  expect(mail.Subject).toContain('Réservation expirée');
  expect(mail.Text).toContain(stay.hotelName);

  // The room is back on sale (a fresh page: the API's hotel-page cache keeps a page for up to 30 s)
  await page.goto(hotelPath(stay));
  const room = page.getByRole('article', { name: stay.roomTypeName });
  await expect(async () => {
    await page.reload();
    await expect(room.getByRole('button', { name: 'Réserver' })).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 45_000, intervals: [2_000, 5_000] });
});
