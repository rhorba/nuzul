import { myReservationsLink, signIn } from './support/auth';
import { GUEST } from './support/env';
import { expect, test } from './support/fixtures';
import { waitForEmail } from './support/mailpit';
import {
  countdown,
  filterPrice,
  loosePattern,
  reservationCard,
  reservationsSection,
  revealHotel,
  revealReservation,
  searchFromHome,
  secondsOf,
  stayDatesPattern,
} from './support/ui';

// This run's nightly price, 100-499 MAD (varies by the second). The cheapest seed room in Marrakech is 720 MAD a night
// (SeedCatalog: "Chambre Twin" 600 x 3-star factor 1.00 x Marrakech factor 1.20; weekends +20 %) and the other test
// hotels are 850 MAD and retired after their test, so a price filter of exactly PRICE..PRICE leaves this run's hotel
// (plus, rarely, a not-yet-retired one at the same price); the list is still searched by name.
const PRICE = 100 + (Math.floor(Date.now() / 1000) % 400);
test.use({ stayOptions: { priceMad: `${PRICE}.00` } });

test('a guest finds a hotel, holds a room, pays with a test card and gets the confirmation', async ({
  page,
  stay,
}) => {
  const startedAt = new Date();

  await signIn(page, GUEST, '/');

  // Search from the home page; the new hotel reaches the search index within about a second
  await searchFromHome(page, 'Marrakech', stay.checkIn, stay.checkOut);
  await expect(page.getByRole('heading', { level: 1, name: 'Hôtels à Marrakech' })).toBeVisible();
  await filterPrice(page, PRICE, PRICE);
  const card = page.getByRole('list', { name: 'Hôtels disponibles' }).getByRole('article', { name: stay.hotelName });
  await expect(async () => {
    // Not indexed yet: search again (the filter is in the URL)
    if (!(await card.isVisible())) {
      await page.reload();
    }
    await revealHotel(page, card);
  }).toPass({ timeout: 30_000 });
  await card.getByRole('link', { name: 'Voir les chambres' }).click();

  // Hotel page: the room type and its stay total
  await expect(page.getByRole('heading', { level: 1, name: stay.hotelName })).toBeVisible();
  const room = page.getByRole('article', { name: stay.roomTypeName });
  const total = (await room.locator('.total').innerText()).trim();
  expect(total).toMatch(/\d/);
  await room.getByRole('button', { name: 'Réserver' }).click();

  // Hold page: countdown and summary
  await expect(page).toHaveURL(/\/reservations\/[^/]+\/hold$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Finalisez votre réservation' })).toBeVisible();
  await expect(countdown(page)).toBeVisible();
  expect(secondsOf(await countdown(page).innerText())).toBeGreaterThan(0);
  const summary = page.getByRole('region', { name: 'Votre séjour' });
  await expect(summary).toContainText(stay.hotelName);
  await expect(summary).toContainText(stay.roomTypeName);
  // "3 nuits, 7–10 janv.": nights and the check-in/check-out range as reservation-summary.ts renders them
  const stayDates = new RegExp(`3 nuits, ${stayDatesPattern(stay.checkIn, stay.checkOut)}`);
  await expect(summary).toContainText(stayDates);
  await expect(summary).toContainText(total);

  // Pay with the approved test card
  await page.getByRole('button', { name: /^Utiliser la carte 4242 4242 4242 4242/ }).click();
  await expect(page.getByLabel('Numéro de carte de test')).toHaveValue(/4242 4242 4242 4242/);
  await page.getByRole('button', { name: new RegExp(`^Payer ${loosePattern(total)} et confirmer$`) }).click();

  // Confirmation page
  await expect(page.getByRole('heading', { level: 1, name: 'Réservation confirmée' })).toBeVisible();
  await expect(page.getByRole('paragraph').filter({ hasText: 'Numéro de réservation' })).toHaveText(
    /^\s*Numéro de réservation\s+[0-9A-Z]{6,}\s*$/,
  );
  const confirmedSummary = page.getByRole('region', { name: 'Votre séjour' });
  await expect(confirmedSummary).toContainText(stay.hotelName);
  await expect(confirmedSummary).toContainText(stay.roomTypeName);
  await expect(confirmedSummary).toContainText(stayDates);
  await expect(confirmedSummary).toContainText(total);

  // My reservations: listed under upcoming, confirmed
  await myReservationsLink(page).click();
  const upcoming = await reservationsSection(page, 'À venir');
  const listed = reservationCard(upcoming, stay.hotelName);
  await revealReservation(upcoming, listed);
  await expect(listed).toContainText('Confirmée');

  // The confirmation email names the hotel and goes to the guest
  const mail = await waitForEmail({ subjectIncludes: stay.hotelName, to: GUEST.username, since: startedAt });
  expect(mail.Subject).toContain('Réservation confirmée');
  expect(mail.Text).toContain(stay.hotelName);
});
