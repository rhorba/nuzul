import type { Page } from '@playwright/test';
import { signIn } from './support/auth';
import { ADMIN } from './support/env';
import { expect, test } from './support/fixtures';
import { loosePattern } from './support/ui';

/** The grid's row of one night, by its row header: the same Intl format as the app's formatNight (fr-FR, UTC). */
function nightRow(page: Page, isoDate: string) {
  const label = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${isoDate}T00:00:00Z`));
  return page
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: new RegExp(`^${loosePattern(label)}$`) }) });
}

/** A price as the French UI writes it ("850 MAD", "1 234,50 MAD": like formatMad), spaces loosened. */
function madPattern(amount: number): RegExp {
  const whole = Number.isInteger(amount);
  const text = new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'MAD',
    currencyDisplay: 'code',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
  // Regexes see the cell's raw text, template whitespace included
  return new RegExp(`^\\s*${loosePattern(text)}\\s*$`);
}

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Cells of a grid row after its row header: rooms, reserved, available, price, refundable. */
const cell = (row: ReturnType<typeof nightRow>, index: number) => row.getByRole('cell').nth(index);

// The stay fixture makes the hotel (retired after the test): "Chambre Atlas", 1 room at 850 MAD on 3 nights from
// 30 days ahead. The bulk edit sets 4 rooms at 1 234,50 MAD, not refundable, on the 3 nights from the second one:
// the last night set is the day after the stay, which had nothing.
test('a hotel admin sets rooms and price for a range of nights from the calendar', async ({ page, stay }) => {
  const first = addDays(stay.checkIn, 1);
  const last = addDays(stay.checkIn, 3);

  await signIn(page, ADMIN);
  // Signed in (tokens in memory): goto signs in again silently, see signIn
  await page.goto(`/admin/hotels/${stay.hotelId}/room-types`);
  await expect(page.getByRole('heading', { level: 1, name: `Types de chambre — ${stay.hotelName}` })).toBeVisible();
  await page.getByRole('link', { name: `Calendrier de ${stay.roomTypeName}` }).click();

  await expect(page).toHaveURL(new RegExp(`/admin/hotels/${stay.hotelId}/room-types/${stay.roomTypeId}/calendar$`));
  await expect(page.getByRole('heading', { level: 1, name: `Calendrier — ${stay.roomTypeName}` })).toBeVisible();

  // Before: the stay's nights have 1 room at 850 MAD; the night after it has nothing
  const before = nightRow(page, first);
  await expect(cell(before, 0)).toHaveText('1');
  await expect(cell(before, 3)).toHaveText(madPattern(850));
  await expect(cell(nightRow(page, last), 0)).toHaveText('Non défini');

  // Bulk edit: both dates included
  await page.getByLabel('Première nuit').fill(first);
  await page.getByLabel('Dernière nuit').fill(last);
  await page.getByRole('spinbutton', { name: /^Chambres à vendre/ }).fill('4');
  await page.getByRole('spinbutton', { name: /^Prix par nuit/ }).fill('1234.50');
  await page.getByRole('checkbox', { name: 'Remboursable' }).uncheck();
  const saved = page.waitForResponse(
    (res) => res.url().endsWith(`/room-types/${stay.roomTypeId}/rates`) && res.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: 'Appliquer à ces nuits' }).click();
  expect((await saved).status()).toBe(204);
  await expect(page.locator('.form-result')).toContainText('Enregistré');

  // After the grid reloads: each night of the range, the last one included, has 4 rooms, all available, new price
  for (const night of [first, addDays(first, 1), last]) {
    const row = nightRow(page, night);
    await expect(cell(row, 0)).toHaveText('4');
    await expect(cell(row, 1)).toHaveText('0');
    await expect(cell(row, 2)).toHaveText('4');
    await expect(cell(row, 3)).toHaveText(madPattern(1234.5));
    await expect(cell(row, 4)).toHaveText('Non');
  }
  // The stay's first night was outside the range: unchanged
  const untouched = nightRow(page, stay.checkIn);
  await expect(cell(untouched, 0)).toHaveText('1');
  await expect(cell(untouched, 3)).toHaveText(madPattern(850));
  await expect(cell(untouched, 4)).toHaveText('Oui');
});
