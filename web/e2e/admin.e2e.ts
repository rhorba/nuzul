import type { Browser, Page, TestInfo } from '@playwright/test';
import { adminApi, retireHotel } from './support/admin-api';
import { adminToken, myReservationsLink, signIn } from './support/auth';
import { ADMIN, GUEST } from './support/env';
import { expect, test } from './support/fixtures';

/** The header link only a HOTEL_ADMIN sees (shell.myHotels). The room types page has a back link of the same name. */
function myHotelsLink(page: Page) {
  return page.getByRole('banner').getByRole('link', { name: /^(Mes hôtels|My hotels)$/ });
}

/** A room types table row by its exact name cell. */
function roomTypeRow(page: Page, name: string) {
  return page.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) });
}

/**
 * Best effort, like the stay fixture: retires a hotel the test made through the admin API (one admin sign-in in a
 * fresh context), so it never crowds later runs' search results. A failure is a warning annotation, never a failure.
 */
async function retireQuietly(browser: Browser, hotelId: string, hotelName: string, testInfo: TestInfo) {
  try {
    const api = await adminApi(await adminToken(browser));
    try {
      await retireHotel(api, hotelId);
    } finally {
      await api.dispose();
    }
  } catch (error) {
    testInfo.annotations.push({
      type: 'warning',
      description: `could not retire ${hotelName} (${hotelId}): ${String(error)}`,
    });
  }
}

test('a hotel admin creates a hotel, adds and edits a room type, then retires the hotel', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const hotelName = `E2E Admin Riad ${Date.now()}`;
  let hotelId: string | undefined;
  let retiredInUi = false;

  try {
    // admin@nuzul.local has GUEST and HOTEL_ADMIN: signIn waits for My reservations, then My hotels is there too.
    // In-app links from here on (signIn: tokens live in memory)
    await signIn(page, ADMIN);
    await myHotelsLink(page).click();
    await expect(page).toHaveURL(/\/admin\/hotels$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Mes hôtels' })).toBeVisible();

    // Create form. Optional fields carry "(facultatif)" in their name, hence the prefix patterns
    await page.getByRole('link', { name: 'Nouvel hôtel' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Nouvel hôtel' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Nom', exact: true }).fill(hotelName);
    await page.getByRole('textbox', { name: 'Ville', exact: true }).fill('Marrakech');
    await page.getByRole('textbox', { name: /^Adresse/ }).fill('Derb E2E, Médina, Marrakech');
    await page.getByRole('spinbutton', { name: /^Étoiles/ }).fill('4');
    // A chips input: Enter adds what was typed (and is kept from submitting the form)
    const amenities = page.getByRole('combobox', { name: /^Équipements/ });
    for (const amenity of ['wifi', 'piscine']) {
      await amenities.fill(amenity);
      await amenities.press('Enter');
    }
    const chips = page.locator('.field-amenities');
    await expect(chips.getByText('wifi', { exact: true })).toBeVisible();
    await expect(chips.getByText('piscine', { exact: true })).toBeVisible();
    await page.getByRole('spinbutton', { name: /^Latitude/ }).fill('31.6295');
    await page.getByRole('spinbutton', { name: /^Longitude/ }).fill('-7.9811');
    await page.getByRole('button', { name: "Créer l'hôtel" }).click();

    // Created: straight to its room types, still empty. The id is the one in the URL
    await expect(page).toHaveURL(/\/admin\/hotels\/[^/]+\/room-types$/);
    hotelId = /\/admin\/hotels\/([^/]+)\/room-types$/.exec(new URL(page.url()).pathname)![1];
    await expect(page.getByRole('heading', { level: 1, name: `Types de chambre — ${hotelName}` })).toBeVisible();
    await expect(page.getByText('Aucun type de chambre pour le moment.')).toBeVisible();

    // A capacity over the maximum (20) is caught in the dialog: inline error, nothing sent to the API
    const roomTypeWrites: string[] = [];
    page.on('request', (req) => {
      if (/\/room-types/.test(new URL(req.url()).pathname) && ['POST', 'PUT'].includes(req.method())) {
        roomTypeWrites.push(`${req.method()} ${req.url()}`);
      }
    });
    await page.getByRole('button', { name: 'Ajouter un type de chambre' }).click();
    const createDialog = page.getByRole('dialog', { name: 'Nouveau type de chambre' });
    await expect(createDialog).toBeVisible();
    // The dialog focuses its first field once its opening animation ends (onShow): wait for it, or that focus lands
    // in the middle of a later fill and the text goes to the name
    const newName = createDialog.getByRole('textbox', { name: 'Nom', exact: true });
    await expect(newName).toBeFocused();
    await newName.fill('Chambre Atlas');
    const capacity = createDialog.getByRole('spinbutton', { name: 'Capacité', exact: true });
    await capacity.fill('21');
    await createDialog.getByRole('textbox', { name: /^Literie/ }).fill('1 lit double');
    await createDialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(capacity).toHaveAttribute('aria-invalid', 'true');
    await expect(createDialog.getByText('Saisissez un nombre entre 1 et 20.')).toBeVisible();
    await expect(createDialog).toBeVisible();
    expect(roomTypeWrites, 'an invalid capacity must not reach the API').toEqual([]);

    // Fixed: saved, the dialog closes and the row shows
    await capacity.fill('2');
    await expect(createDialog.getByText('Saisissez un nombre entre 1 et 20.')).toBeHidden();
    await createDialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(createDialog).toBeHidden();
    const atlas = roomTypeRow(page, 'Chambre Atlas');
    await expect(atlas).toBeVisible();
    await expect(atlas.getByRole('cell').nth(1)).toHaveText('2 personnes');
    await expect(atlas.getByRole('cell').nth(2)).toHaveText('1 lit double');
    await expect(page.getByText('Aucun type de chambre pour le moment.')).toBeHidden();
    expect(roomTypeWrites).toHaveLength(1);

    // Edit: the dialog opens filled in; rename it
    await atlas.getByRole('button', { name: 'Modifier Chambre Atlas' }).click();
    const editDialog = page.getByRole('dialog', { name: 'Modifier le type de chambre' });
    await expect(editDialog).toBeVisible();
    const name = editDialog.getByRole('textbox', { name: 'Nom', exact: true });
    await expect(name).toBeFocused();
    await expect(name).toHaveValue('Chambre Atlas');
    await expect(editDialog.getByRole('spinbutton', { name: 'Capacité', exact: true })).toHaveValue('2');
    await name.fill('Suite Atlas');
    await editDialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(editDialog).toBeHidden();
    const suite = roomTypeRow(page, 'Suite Atlas');
    await expect(suite).toBeVisible();
    await expect(suite.getByRole('cell').nth(1)).toHaveText('2 personnes');
    await expect(roomTypeRow(page, 'Chambre Atlas')).toHaveCount(0);

    // My hotels lists it first (newest first), active
    await myHotelsLink(page).click();
    await expect(page).toHaveURL(/\/admin\/hotels$/);
    const listed = page.getByRole('row').filter({ hasText: hotelName });
    await expect(listed).toBeVisible();
    await expect(listed).toContainText('Marrakech');
    await expect(listed.getByText('Actif', { exact: true })).toBeVisible();

    // Retire it through its edit form: back on My hotels, the tag says inactive. This is also the teardown
    await listed.getByRole('link', { name: `Modifier ${hotelName}` }).click();
    await expect(page.getByRole('heading', { level: 1, name: "Modifier l'hôtel" })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Nom', exact: true })).toHaveValue(hotelName);
    await expect(page.getByRole('radio', { name: /^Actif/ })).toBeChecked();
    await page.getByRole('radio', { name: /^Inactif/ }).check();
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page).toHaveURL(/\/admin\/hotels$/);
    await expect(listed.getByText('Inactif', { exact: true })).toBeVisible();
    retiredInUi = true;
  } finally {
    // The UI did not get as far as retiring it: do it through the API
    if (hotelId !== undefined && !retiredInUi) {
      await retireQuietly(browser, hotelId, hotelName, testInfo);
    }
  }
});

test('a guest does not see the admin pages', async ({ page }) => {
  await signIn(page, GUEST);

  await expect(myHotelsLink(page)).toHaveCount(0);

  // Signed in without HOTEL_ADMIN, the admin routes do not match: the not-found page renders at the same URL.
  // (page.goto signs in again silently, see signIn)
  await page.goto('/admin/hotels');
  await expect(page.getByRole('heading', { level: 1, name: 'Page introuvable' })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/hotels$/);
  // Signed in again (the header shows the guest link), and still no admin link
  await expect(myReservationsLink(page)).toBeVisible();
  await expect(myHotelsLink(page)).toHaveCount(0);
});
