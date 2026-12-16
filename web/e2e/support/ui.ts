import { expect, type Locator, type Page } from '@playwright/test';

/**
 * UI helpers shared by the specs. They use what the guest sees (roles, labels, French text of the default UI
 * language: web/src/app/core/i18n/messages/fr.ts), except where PrimeNG offers nothing better.
 */

/**
 * A My reservations section's status once a page has loaded (statusOf in my-reservations.page.ts): a count, with or
 * without "d’autres disponibles", or the empty text. Never "Chargement…", "Chargement des réservations suivantes…",
 * the unavailable text or the load-more failure.
 */
const SECTION_SETTLED =
  /^\s*(\d+ réservations?( affichées?, d’autres disponibles)?|Aucun séjour à venir|Rien ici pour l’instant)\s*$/;
/** The same, once every page has loaded: a full count or the empty text. */
const SECTION_COMPLETE = /^\s*(\d+ réservations?|Aucun séjour à venir|Rien ici pour l’instant)\s*$/;

const MONTHS_FR = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

/** The month an open PrimeNG date picker shows, as `year * 12 + monthIndex`, read from its header buttons. */
async function shownMonth(panel: Locator): Promise<number> {
  const monthButton = panel.getByRole('button', { name: new RegExp(`^(${MONTHS_FR.join('|')})$`) });
  const yearButton = panel.getByRole('button', { name: /^\d{4}$/ });
  await expect(monthButton).toBeVisible();
  const monthIndex = MONTHS_FR.indexOf(((await monthButton.textContent()) ?? '').trim());
  const year = Number(((await yearButton.textContent()) ?? '').trim());
  expect(monthIndex, 'date picker header month').toBeGreaterThanOrEqual(0);
  return year * 12 + monthIndex;
}

/**
 * Picks one day (ISO yyyy-MM-dd) in an open PrimeNG date picker: reads the month it shows, clicks "Next Month" as
 * many times as needed and waits for each month to render before the next click (a check made before the header
 * re-renders sees the old month and clicks once too often: on CI it ran on to August), then clicks the day's cell
 * (cells are named "vendredi, janvier 1, 2027").
 */
async function pickDay(page: Page, iso: string): Promise<void> {
  const [year, month, day] = iso.split('-').map(Number);
  const monthName = MONTHS_FR[month - 1];
  const panel = page.getByRole('dialog', { name: /Choose Date|Choisir/ });
  await expect(panel).toBeVisible();
  const target = year * 12 + (month - 1);
  const start = await shownMonth(panel);
  expect(target, `${iso} is not before the month the picker shows`).toBeGreaterThanOrEqual(start);
  for (let next = start + 1; next <= target; next++) {
    await panel.getByRole('button', { name: /^(Next Month|Mois suivant)$/ }).click();
    await expect(panel.getByRole('button', { name: MONTHS_FR[next % 12], exact: true })).toBeVisible();
    await expect(panel.getByRole('button', { name: String(Math.floor(next / 12)), exact: true })).toBeVisible();
  }
  await panel.getByRole('gridcell', { name: new RegExp(`^\\S+, ${monthName} ${day}, ${year}$`) }).click();
}

/** Fills the home page search form (city, check-in → check-out, guests left at 2, rooms at 1) and submits it. */
export async function searchFromHome(page: Page, city: string, checkIn: string, checkOut: string): Promise<void> {
  await page.getByRole('combobox', { name: 'Ville' }).click();
  await page.getByRole('option', { name: city, exact: true }).click();
  await page.getByRole('combobox', { name: 'Dates du séjour' }).click();
  await pickDay(page, checkIn);
  await pickDay(page, checkOut);
  await expect(page.getByRole('spinbutton', { name: 'Voyageurs' })).toHaveValue('2');
  await page.getByRole('button', { name: 'Rechercher' }).click();
  await expect(page).toHaveURL(/\/search\?/);
}

/**
 * Sets the search page's price filters (MAD per night per room), minimum first. Both are applied by the search index
 * before paging (the minimum against each stay month's dearest rate) and checked exactly by the API.
 */
export async function filterPrice(page: Page, min: number, max: number): Promise<void> {
  const toggle = page.getByRole('button', { name: 'Afficher les filtres' });
  if ((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
  for (const [label, param, price] of [
    ['Minimum', 'minPrice', min],
    ['Maximum', 'maxPrice', max],
  ] as const) {
    const input = page.getByRole('spinbutton', { name: label, exact: true });
    await input.click();
    await input.pressSequentially(String(price));
    await expect(page).toHaveURL((url) => url.searchParams.get(param) === String(price));
  }
}

/**
 * Loads more of a list until `item` is visible; the lists (search results, My reservations) show 20 at a time.
 * `next` clicks "load more" and waits until the page it asked for has arrived. Fails when the item is not there once
 * no more pages are offered, or after `maxPages`.
 */
async function revealInList(
  item: Locator,
  loadMore: Locator,
  next: () => Promise<void>,
  maxPages = 25,
): Promise<void> {
  for (let i = 0; i < maxPages; i++) {
    if ((await item.isVisible()) || !(await loadMore.isVisible())) {
      break;
    }
    await next();
  }
  await expect(item).toBeVisible();
}

/** Finds a hotel card in the search results, loading more results as needed. */
export async function revealHotel(page: Page, card: Locator): Promise<void> {
  const loadMore = page.getByRole('button', { name: /^(Afficher plus d.hôtels|Réessayer)$/ });
  await revealInList(card, loadMore, async () => {
    // A page can add no card (it is empty but more remain), so wait for its answer, not for the list to grow
    const answered = page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/api/v1/search' && res.request().method() === 'GET',
    );
    await loadMore.click();
    await answered;
    // Rendered: the button is enabled again (no longer loading), or gone on the last page
    await expect
      .poll(async () => !(await loadMore.isVisible()) || (await loadMore.isEnabled()))
      .toBe(true);
  });
}

/** Finds a reservation card in a My reservations section, loading more pages as needed. */
export async function revealReservation(section: Locator, card: Locator): Promise<void> {
  const loadMore = moreReservations(section);
  await revealInList(card, loadMore, async () => {
    await loadMore.click();
    await sectionSettled(section);
  });
}

/**
 * Loads every page of a My reservations section, so absence can be asserted. Fails unless the section ends on a full
 * count or the empty text.
 */
export async function loadWholeSection(section: Locator, maxPages = 25): Promise<void> {
  const loadMore = moreReservations(section);
  for (let i = 0; i < maxPages && (await loadMore.isVisible()); i++) {
    await loadMore.click();
    await sectionSettled(section);
  }
  await expect(loadMore).toBeHidden();
  await expect(section.getByRole('status')).toHaveText(SECTION_COMPLETE);
}

/** Waits until a section's status shows a loaded page (never loading, never a failure). */
async function sectionSettled(section: Locator, timeout = 15_000): Promise<void> {
  await expect(section.getByRole('status')).toHaveText(SECTION_SETTLED, { timeout });
}

/** A My reservations section ("À venir" or "Passées et annulées"), once its first page has loaded. */
export async function reservationsSection(page: Page, name: 'À venir' | 'Passées et annulées'): Promise<Locator> {
  const section = page.getByRole('region', { name, exact: true });
  await expect(section).toBeVisible();
  await sectionSettled(section);
  return section;
}

/** The "load more" button of a My reservations section. */
export function moreReservations(section: Locator): Locator {
  return section.getByRole('button', { name: /^Afficher plus de (séjours à venir|réservations passées)$/ });
}

/** A reservation card in My reservations: its heading is "<hotel> · <city>". */
export function reservationCard(section: Locator, hotelName: string): Locator {
  return section.getByRole('article', { name: new RegExp(`^${escapeRegExp(hotelName)} · `) });
}

/** The hold page's countdown ("mm:ss"). */
export function countdown(page: Page): Locator {
  return page.getByRole('region', { name: 'Chambre retenue pour vous encore' }).getByText(/^\d{2}:\d{2}$/);
}

/**
 * On the hold page: fills in the approved test card (4242…), pays the stay `total` (the hotel page's room total, as
 * the pay button repeats it) and waits for the confirmation page.
 */
export async function payWithTestCard(page: Page, total: string): Promise<void> {
  await page.getByRole('button', { name: /^Utiliser la carte 4242 4242 4242 4242/ }).click();
  await expect(page.getByLabel('Numéro de carte de test')).toHaveValue(/4242 4242 4242 4242/);
  await page.getByRole('button', { name: new RegExp(`^Payer ${loosePattern(total)} et confirmer$`) }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Réservation confirmée' })).toBeVisible();
}

/** Seconds a "mm:ss" countdown shows. */
export function secondsOf(text: string): number {
  const [m, s] = text.split(':').map(Number);
  return m * 60 + s;
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A pattern for `text` whatever its spaces: Intl money and dates use no-break spaces (U+00A0, U+202F). */
export function loosePattern(text: string): string {
  return escapeRegExp(text.trim()).replace(/[\s\p{Zs}]+/gu, '\\s+');
}

/**
 * A pattern for a stay's dates as the French UI writes them ("7–10 janv.", "30 déc. – 2 janv."): the same Intl range
 * format as the app's formatDateRange (fr-FR, day numeric, month short, UTC calendar days), computed here in Node.
 * Spaces and the range dash are loosened, since Node's and Chromium's ICU may differ on those characters only.
 */
export function stayDatesPattern(checkIn: string, checkOut: string): string {
  const format = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const text = format.formatRange(new Date(`${checkIn}T00:00:00Z`), new Date(`${checkOut}T00:00:00Z`));
  return text
    .split(/[\s\p{Zs}]*[–-][\s\p{Zs}]*/u)
    .map(loosePattern)
    .join('\\s*[–-]\\s*');
}
