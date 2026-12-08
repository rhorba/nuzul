import { hotelPath } from './support/admin-api';
import { myReservationsLink, signIn } from './support/auth';
import { ADMIN, GUEST } from './support/env';
import { expect, test } from './support/fixtures';
import {
  countdown,
  loadWholeSection,
  reservationCard,
  reservationsSection,
  revealReservation,
} from './support/ui';

test('a guest who reserves a room another guest just held is told it is sold out', async ({
  browser,
  page,
  stay,
}) => {
  // Two sign-ins, a wait of up to 40 s for the hotel-page cache, two My reservations visits, plus the stay fixture
  test.setTimeout(120_000);

  // The test hotel has one room on each night. The first guest sees it bookable.
  await signIn(page, GUEST, hotelPath(stay));
  const room = page.getByRole('article', { name: stay.roomTypeName });
  await expect(room.getByRole('button', { name: 'Réserver' })).toBeVisible();

  // Meanwhile a second guest (the admin account, also a GUEST) holds that room first
  const otherContext = await browser.newContext();
  try {
    const other = await otherContext.newPage();
    await signIn(other, ADMIN, hotelPath(stay));
    await other.getByRole('article', { name: stay.roomTypeName }).getByRole('button', { name: 'Réserver' }).click();
    await expect(other).toHaveURL(/\/reservations\/[^/]+\/hold$/);
    await expect(countdown(other)).toBeVisible();

    // The first guest, on a page still showing the room available, clicks Reserve: sold out, no hold
    await room.getByRole('button', { name: 'Réserver' }).click();
    await expect(room).toContainText("Cette chambre vient d'être prise. Choisissez une autre chambre ou d'autres dates.");
    await expect(room).toContainText('Complet pour ces dates');
    await expect(room.getByRole('button', { name: 'Réserver' })).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/hotels/${stay.hotelId}\\?`));
    await expect(page.getByRole('status').filter({ hasText: "Cette chambre vient d'être prise" })).toBeVisible();

    // A fresh load agrees once the API's hotel-page cache (30 s, never invalidated) has moved on
    await expect(async () => {
      await page.reload();
      await expect(room).toContainText('Complet pour ces dates', { timeout: 5_000 });
    }).toPass({ timeout: 40_000, intervals: [2_000, 5_000] });
    await expect(page.getByRole('status').filter({ hasText: "Aucune chambre n'est disponible pour ce séjour." })).toBeVisible();

    // Holds, as each guest sees them: the second guest has one, waiting for payment...
    await myReservationsLink(other).click();
    const otherUpcoming = await reservationsSection(other, 'À venir');
    const held = reservationCard(otherUpcoming, stay.hotelName);
    await revealReservation(otherUpcoming, held);
    await expect(held).toHaveCount(1);
    await expect(held).toContainText('En attente de paiement');
  } finally {
    await otherContext.close();
  }

  // ...the first guest has none for this hotel, in either list
  await myReservationsLink(page).click();
  for (const name of ['À venir', 'Passées et annulées'] as const) {
    const section = await reservationsSection(page, name);
    await loadWholeSection(section);
    await expect(reservationCard(section, stay.hotelName)).toHaveCount(0);
  }
});
