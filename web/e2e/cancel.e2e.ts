import { hotelPath } from './support/admin-api';
import { myReservationsLink, signIn } from './support/auth';
import { GUEST } from './support/env';
import { expect, test } from './support/fixtures';
import { waitForEmail } from './support/mailpit';
import {
  loadWholeSection,
  loosePattern,
  payWithTestCard,
  reservationCard,
  reservationsSection,
  revealReservation,
} from './support/ui';

// The stay fixture's rates are refundable (createStayHotel) and its stay starts 30 days ahead, well inside the free
// cancellation window: the guest gets the whole total back.
test('a guest cancels a confirmed reservation for free, is refunded, and the room is back on sale', async ({
  page,
  stay,
}) => {
  test.setTimeout(120_000);
  const startedAt = new Date();

  // Straight to the hotel page with the stay dates (book.e2e.ts covers search)
  await signIn(page, GUEST, hotelPath(stay));
  await expect(page.getByRole('heading', { level: 1, name: stay.hotelName })).toBeVisible();
  const room = page.getByRole('article', { name: stay.roomTypeName });
  const total = (await room.locator('.total').innerText()).trim();
  expect(total).toMatch(/\d/);
  await room.getByRole('button', { name: 'Réserver' }).click();

  // Hold page, then pay with the approved test card; the confirmation is the reservation's own page
  await expect(page).toHaveURL(/\/reservations\/[^/]+\/hold$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Finalisez votre réservation' })).toBeVisible();
  await payWithTestCard(page, total);
  await expect(page).toHaveURL(/\/reservations\/[^/]+$/);

  // The cancel dialog says what the guest gets back before anything happens
  await page.getByRole('button', { name: 'Annuler la réservation' }).click();
  const dialog = page.getByRole('dialog', { name: 'Annuler cette réservation ?' });
  await expect(dialog).toBeVisible();
  const amount = loosePattern(total);
  await expect(dialog).toContainText(new RegExp(`Annulation gratuite : ${amount} vous seront remboursés\\.`));
  await expect(dialog.getByRole('button', { name: 'Garder la réservation' })).toBeVisible();
  const confirm = dialog.getByRole('button', { name: 'Annuler la réservation' });
  await expect(confirm).toBeVisible();

  // Confirm: the page turns into the cancelled state and says the refund. The payment provider may answer later
  // (PENDING), so either refund line is right; "nothing refunded" is not.
  await confirm.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cette réservation a été annulée' })).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('paragraph').filter({ hasText: /rembours/ })).toHaveText(
    new RegExp(`^\\s*(${amount} remboursés sur votre carte\\.|Votre remboursement de ${amount} est en cours\\.)\\s*$`),
  );

  // My reservations: under past and cancelled, "Annulée"; no longer under upcoming (every page loaded first, so
  // the absence is real)
  await myReservationsLink(page).click();
  const past = await reservationsSection(page, 'Passées et annulées');
  const listed = reservationCard(past, stay.hotelName);
  await revealReservation(past, listed);
  await expect(listed).toContainText('Annulée');
  const upcoming = await reservationsSection(page, 'À venir');
  await loadWholeSection(upcoming);
  await expect(reservationCard(upcoming, stay.hotelName)).toHaveCount(0);

  // The cancellation email goes to the guest and names the hotel (the confirmation email names it too, so match
  // the subject on the cancellation and the body on the hotel)
  const mail = await waitForEmail({
    subjectIncludes: 'Réservation annulée',
    bodyIncludes: stay.hotelName,
    to: GUEST.username,
    since: startedAt,
  });
  expect(mail.Subject).toContain(stay.hotelName);
  expect(mail.Text).toContain(stay.hotelName);

  // The room is back on sale. The proof is the new hold below (cancel releases the night inventory in the same
  // transaction); the reload loop only rides out the API's 30 s hotel-page cache, as in expired.e2e.ts. The new hold
  // is left unpaid: it expires a minute later (stack-up.sh: APP_HOLD_MINUTES=1)
  await page.goto(hotelPath(stay));
  await expect(async () => {
    await page.reload();
    await expect(room.getByRole('button', { name: 'Réserver' })).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 45_000, intervals: [2_000, 5_000] });
  await room.getByRole('button', { name: 'Réserver' }).click();
  await expect(page).toHaveURL(/\/reservations\/[^/]+\/hold$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Finalisez votre réservation' })).toBeVisible();
});
