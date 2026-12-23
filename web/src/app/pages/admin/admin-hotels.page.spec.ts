import { ApplicationInitStatus, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { Subject } from 'rxjs';
import { AdminApi, AdminHotel, AdminHotelPage } from '../../core/api/admin.api';
import { provideI18n } from '../../core/i18n/i18n.providers';
import { LANG_STORAGE_KEY } from '../../core/i18n/language.service';
import { AdminHotelsPage, PAGE_SIZE } from './admin-hotels.page';

interface ListCall {
  readonly page: number;
  readonly size: number;
  readonly response: Subject<AdminHotelPage>;
}

/** Each call returns a Subject the test answers when it wants. */
class FakeAdminApi {
  readonly calls: ListCall[] = [];
  readonly listHotels = vi.fn((page: number, size: number) => {
    const response = new Subject<AdminHotelPage>();
    this.calls.push({ page, size, response });
    return response;
  });
}

@Component({ template: '<h1>other page</h1>' })
class Blank {}

function hotel(overrides: Partial<AdminHotel> = {}): AdminHotel {
  return {
    id: 'h-1',
    name: 'Riad Yasmine',
    city: 'Fès',
    address: null,
    stars: 4,
    amenities: [],
    lat: null,
    lon: null,
    status: 'ACTIVE',
    version: 0,
    ...overrides,
  };
}

let api: FakeAdminApi;
let harness: RouterTestingHarness;

async function open(lang: 'fr' | 'en' = 'en'): Promise<HTMLElement> {
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, lang);
  api = new FakeAdminApi();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'admin/hotels', component: AdminHotelsPage },
        { path: 'admin/hotels/new', component: Blank },
        { path: 'admin/hotels/:id/room-types', component: Blank },
        { path: 'admin/hotels/:id/photos', component: Blank },
        { path: 'admin/hotels/:id', component: Blank },
      ]),
      ...provideI18n(),
      providePrimeNG(),
      { provide: AdminApi, useValue: api },
    ],
  });
  await TestBed.inject(ApplicationInitStatus).donePromise;
  harness = await RouterTestingHarness.create('/admin/hotels');
  return el();
}

function el(): HTMLElement {
  return harness.routeNativeElement!;
}

async function answer(items: AdminHotel[], total = items.length, page = 0): Promise<void> {
  const call = api.calls.at(-1)!;
  call.response.next({ items, page, size: PAGE_SIZE, total });
  call.response.complete();
  await harness.fixture.whenStable();
}

async function fail(): Promise<void> {
  api.calls.at(-1)!.response.error(new Error('boom'));
  await harness.fixture.whenStable();
}

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const status = () => text(el().querySelector('[role="status"]'));
const rows = () => Array.from(el().querySelectorAll('table tbody tr'));
const cells = (row: Element) => Array.from(row.querySelectorAll('td')).map((td) => text(td));

describe('AdminHotelsPage', () => {
  it('asks for the first page and shows a skeleton while it loads', async () => {
    await open();
    expect(api.listHotels).toHaveBeenCalledWith(0, PAGE_SIZE);
    expect(PAGE_SIZE).toBe(20);
    expect(text(el().querySelector('h1'))).toBe('My hotels');
    expect(el().querySelector('.hotels-skeleton')?.getAttribute('aria-hidden')).toBe('true');
    expect(status()).toBe('Loading your hotels…');
  });

  it('links to the create form', async () => {
    await open();
    const link = el().querySelector<HTMLAnchorElement>('a.new-hotel')!;
    expect(text(link)).toBe('New hotel');
    expect(link.getAttribute('href')).toBe('/admin/hotels/new');
  });

  it('shows each hotel: name, city, stars, status and its edit and room type links', async () => {
    await open();
    await answer([
      hotel(),
      hotel({ id: 'h-2', name: 'Dar Atlas', city: 'Marrakech', stars: null, status: 'INACTIVE' }),
    ]);
    expect(el().querySelector('.hotels-skeleton')).toBeNull();
    expect(rows()).toHaveLength(2);
    const [first, second] = rows();
    expect(cells(first).slice(0, 4)).toEqual(['Riad Yasmine', 'Fès', '4', 'Active']);
    expect(cells(second).slice(0, 4)).toEqual(['Dar Atlas', 'Marrakech', 'Not rated', 'Inactive']);
    expect(first.querySelector('p-tag')?.textContent).toContain('Active');
    expect(first.querySelector('.p-tag-success')).not.toBeNull();
    expect(second.querySelector('.p-tag-secondary')).not.toBeNull();

    const edit = first.querySelector<HTMLAnchorElement>('a.edit')!;
    expect(text(edit)).toBe('Edit');
    expect(edit.getAttribute('aria-label')).toBe('Edit Riad Yasmine');
    expect(edit.getAttribute('href')).toBe('/admin/hotels/h-1');
    const roomTypes = first.querySelector<HTMLAnchorElement>('a.room-types')!;
    expect(text(roomTypes)).toBe('Room types');
    expect(roomTypes.getAttribute('aria-label')).toBe('Room types of Riad Yasmine');
    expect(roomTypes.getAttribute('href')).toBe('/admin/hotels/h-1/room-types');
    const photos = first.querySelector<HTMLAnchorElement>('a.photos')!;
    expect(text(photos)).toBe('Photos');
    expect(photos.getAttribute('aria-label')).toBe('Photos of Riad Yasmine');
    expect(photos.getAttribute('href')).toBe('/admin/hotels/h-1/photos');
    expect(status()).toBe('2 hotels.');
  });

  it('shows no paginator when every hotel fits on one page', async () => {
    await open();
    await answer([hotel()]);
    expect(el().querySelector('.p-paginator')).toBeNull();
    expect(status()).toBe('1 hotel.');
  });

  it('asks for the next page when there are more than 20 hotels', async () => {
    await open();
    const firstPage = Array.from({ length: PAGE_SIZE }, (_, i) => hotel({ id: `h-${i}`, name: `Hotel ${i}` }));
    await answer(firstPage, 25);
    const next = el().querySelector<HTMLButtonElement>('.p-paginator-next')!;
    expect(next).not.toBeNull();
    next.click();
    await harness.fixture.whenStable();
    expect(api.listHotels).toHaveBeenLastCalledWith(1, PAGE_SIZE);
    // The table stays while the next page loads
    expect(rows().length).toBeGreaterThan(0);

    await answer([hotel({ id: 'h-20', name: 'Hotel 20' })], 25, 1);
    expect(rows()).toHaveLength(1);
    expect(cells(rows()[0])[0]).toBe('Hotel 20');
    expect(status()).toBe('25 hotels, page 2 of 2.');
  });

  it('says there is no hotel yet and offers to create one', async () => {
    await open();
    await answer([]);
    expect(el().querySelector('table')).toBeNull();
    const empty = el().querySelector('.empty')!;
    expect(text(empty)).toContain('You have no hotels yet');
    const cta = empty.querySelector<HTMLAnchorElement>('a')!;
    expect(text(cta)).toBe('Add your first hotel');
    expect(cta.getAttribute('href')).toBe('/admin/hotels/new');
    expect(status()).toBe('You have no hotels yet.');
  });

  it('says the list failed and retries on demand', async () => {
    await open();
    await fail();
    expect(text(el().querySelector('.notice'))).toBe('Your hotels could not be loaded. Check your connection and try again.');
    expect(status()).toBe('Your hotels could not be loaded. Check your connection and try again.');
    el().querySelector<HTMLButtonElement>('.retry button')!.click();
    await harness.fixture.whenStable();
    expect(api.listHotels).toHaveBeenCalledTimes(2);
    expect(api.listHotels).toHaveBeenLastCalledWith(0, PAGE_SIZE);
    expect(el().querySelector('.hotels-skeleton')).not.toBeNull();
    await answer([hotel()]);
    expect(rows()).toHaveLength(1);
  });

  it('drops a page still on its way when another is asked for', async () => {
    await open();
    await answer(Array.from({ length: PAGE_SIZE }, (_, i) => hotel({ id: `h-${i}`, name: `Hotel ${i}` })), 70);
    el().querySelector<HTMLButtonElement>('.p-paginator-next')!.click();
    await harness.fixture.whenStable();
    expect(api.listHotels).toHaveBeenLastCalledWith(1, PAGE_SIZE);
    el().querySelector<HTMLButtonElement>('.p-paginator-next')!.click();
    await harness.fixture.whenStable();
    expect(api.listHotels).toHaveBeenLastCalledWith(2, PAGE_SIZE);

    const secondPage = api.calls[1];
    expect(secondPage.page).toBe(1);
    expect(secondPage.response.observed).toBe(false);
    await answer([hotel({ id: 'h-40', name: 'Hotel 40' })], 70, 2);
    expect(cells(rows()[0])[0]).toBe('Hotel 40');
    // A late answer for the dropped page changes nothing
    secondPage.response.next({ items: [hotel({ id: 'h-20', name: 'Hotel 20' })], page: 1, size: PAGE_SIZE, total: 70 });
    await harness.fixture.whenStable();
    expect(cells(rows()[0])[0]).toBe('Hotel 40');
  });

  it('retries the page that failed', async () => {
    await open();
    await answer(Array.from({ length: PAGE_SIZE }, (_, i) => hotel({ id: `h-${i}` })), 25);
    el().querySelector<HTMLButtonElement>('.p-paginator-next')!.click();
    await harness.fixture.whenStable();
    await fail();
    el().querySelector<HTMLButtonElement>('.retry button')!.click();
    await harness.fixture.whenStable();
    expect(api.listHotels).toHaveBeenLastCalledWith(1, PAGE_SIZE);
  });

  it('speaks French', async () => {
    await open('fr');
    await answer([hotel({ status: 'INACTIVE' })]);
    expect(text(el().querySelector('h1'))).toBe('Mes hôtels');
    const row = rows()[0];
    expect(cells(row)[3]).toBe('Inactif');
    expect(row.querySelector('a.edit')?.getAttribute('aria-label')).toBe('Modifier Riad Yasmine');
  });
});
