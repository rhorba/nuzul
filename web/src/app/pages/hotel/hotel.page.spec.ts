import { HttpErrorResponse } from '@angular/common/http';
import { ApplicationInitStatus, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By, Title } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { Subject, of } from 'rxjs';
import { ApiContractError, HotelLookup, HotelView, RoomTypeOffer, SearchApi } from '../../core/api/search.api';
import { provideI18n } from '../../core/i18n/i18n.providers';
import { LANG_STORAGE_KEY, LanguageService } from '../../core/i18n/language.service';
import { StayCriteria, addDays, todayIn } from '../../search/search-criteria';
import { SearchForm, dateFromIso } from '../../search/search-form/search-form';
import { formatDateRange, formatMad, formatNight } from '../../search/stay-format';
import { HotelPage } from './hotel.page';

interface Call {
  readonly id: string;
  readonly stay: StayCriteria;
  readonly response: Subject<HotelLookup>;
}

/** Each lookup returns a Subject the test answers when it wants, so request timing (and staleness) is controlled. */
class FakeSearchApi {
  readonly calls: Call[] = [];
  readonly cities = vi.fn(() => of(['Fès']));
  readonly hotel = vi.fn((id: string, stay: StayCriteria) => {
    const response = new Subject<HotelLookup>();
    this.calls.push({ id, stay, response });
    return response;
  });

  last(): Call {
    return this.calls[this.calls.length - 1];
  }
}

@Component({ template: '' })
class Blank {}

const CHECK_IN = addDays(todayIn(), 7);
const CHECK_OUT = addDays(todayIn(), 9);
const STAY = `checkIn=${CHECK_IN}&checkOut=${CHECK_OUT}&guests=3&rooms=2`;

const DOUBLE: RoomTypeOffer = {
  roomTypeId: 'rt-double',
  name: 'Double',
  capacity: 2,
  bedConfig: '1 queen',
  available: true,
  stayTotalMad: 3200,
  nights: [
    { night: CHECK_IN, priceMad: 800 },
    { night: addDays(CHECK_IN, 1), priceMad: 800 },
  ],
};
const SUITE: RoomTypeOffer = {
  roomTypeId: 'rt-suite',
  name: 'Suite',
  capacity: 4,
  bedConfig: null,
  available: false,
  reason: 'SOLD_OUT',
  nights: [
    { night: CHECK_IN, priceMad: 1500 },
    { night: addDays(CHECK_IN, 1), priceMad: null },
  ],
};
const SINGLE: RoomTypeOffer = {
  roomTypeId: 'rt-single',
  name: 'Single',
  capacity: 1,
  bedConfig: '1 single',
  available: false,
  reason: 'TOO_SMALL',
  nights: [
    { night: CHECK_IN, priceMad: 400 },
    { night: addDays(CHECK_IN, 1), priceMad: 400 },
  ],
};

const VIEW: HotelView = {
  hotel: {
    id: 'h-1',
    name: 'Riad Yasmine',
    city: 'Fès',
    address: '12 Derb Sidi Bouloukat',
    stars: 4,
    amenities: ['wifi', 'hammam', 'helipad'],
  },
  roomTypes: [DOUBLE, SUITE, SINGLE],
};

let api: FakeSearchApi;
let harness: RouterTestingHarness;

async function open(url: string, lang: 'fr' | 'en' = 'en'): Promise<HTMLElement> {
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, lang);
  api = new FakeSearchApi();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: '', title: 'title.home', component: Blank },
        { path: 'search', component: Blank },
        { path: 'hotels/:id', title: 'title.hotel', component: HotelPage },
      ]),
      ...provideI18n(),
      providePrimeNG(),
      { provide: SearchApi, useValue: api },
    ],
  });
  await TestBed.inject(ApplicationInitStatus).donePromise;
  harness = await RouterTestingHarness.create(url);
  return el();
}

function el(): HTMLElement {
  return harness.routeNativeElement!;
}

async function stable(): Promise<void> {
  await harness.fixture.whenStable();
}

async function answer(call: Call, result: HotelLookup): Promise<void> {
  call.response.next(result);
  call.response.complete();
  await stable();
}

async function fail(call: Call, error: unknown): Promise<void> {
  call.response.error(error);
  await stable();
}

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const status = () => text(el().querySelector('[role="status"]'));
const room = (id: string) => el().querySelector(`[data-room-type="${id}"]`)!;
const url = () => decodeURIComponent(TestBed.inject(Router).url);
const plain = (s: string) => s.replace(/\s+/g, ' ');
const stayForm = () => harness.fixture.debugElement.query(By.directive(SearchForm)).componentInstance as SearchForm;

describe('HotelPage', () => {
  describe('reading the URL', () => {
    it('loads the hotel for the id and the stay in the query', async () => {
      await open(`/hotels/h-1?${STAY}`);
      expect(api.hotel).toHaveBeenCalledTimes(1);
      expect(api.last().id).toBe('h-1');
      expect(api.last().stay).toEqual({ checkIn: CHECK_IN, checkOut: CHECK_OUT, guests: 3, rooms: 2 });
    });

    it('never calls the API for a missing or invalid stay, and shows the stay editor with the reason', async () => {
      await open('/hotels/h-1');
      expect(api.hotel).not.toHaveBeenCalled();
      expect(text(el().querySelector('h1'))).toBe('Hotel');
      expect(text(el().querySelector('.invalid p-message'))).toContain('Choose a check-in and a check-out date.');
      expect(el().querySelector('app-search-form form')).not.toBeNull();
      expect(el().querySelector('.rooms')).toBeNull();

      await harness.navigateByUrl(`/hotels/h-1?${STAY.replace('guests=3', 'guests=31')}`);
      expect(api.hotel).not.toHaveBeenCalled();
      expect(text(el().querySelector('.invalid p-message'))).toContain('Between 1 and 30 guests.');
    });

    it('cancels a running lookup when the stay becomes invalid', async () => {
      await open(`/hotels/h-1?${STAY}`);
      const first = api.last();
      await harness.navigateByUrl('/hotels/h-1?checkIn=nope');
      await answer(first, { found: true, view: VIEW });
      expect(el().querySelector('.room')).toBeNull();
      expect(text(el().querySelector('h1'))).toBe('Hotel');
    });
  });

  describe('loading and the hotel', () => {
    it('shows a busy skeleton first, then the hotel, its amenities and the stay', async () => {
      await open(`/hotels/h-1?${STAY}`);
      expect(status()).toBe('Loading the hotel…');
      expect(el().querySelector('.rooms-list')!.getAttribute('aria-busy')).toBe('true');
      expect(el().querySelectorAll('p-skeleton').length).toBeGreaterThan(0);

      await answer(api.last(), { found: true, view: VIEW });
      expect(el().querySelector('p-skeleton')).toBeNull();
      expect(text(el().querySelector('h1'))).toBe('Riad Yasmine');
      expect(el().querySelector('.stars')!.getAttribute('aria-label')).toBe('4 stars');
      expect(text(el().querySelector('.city'))).toBe('Fès');
      expect(text(el().querySelector('.address'))).toBe('Address: 12 Derb Sidi Bouloukat');
      expect(Array.from(el().querySelectorAll('.amenities li')).map(text)).toEqual(['Wi-Fi', 'Hammam', 'helipad']);
      expect(text(el().querySelector('.summary'))).toBe(
        plain(`2 nights, ${formatDateRange(CHECK_IN, CHECK_OUT, 'en')} · 3 guests, 2 rooms`),
      );
      expect(status()).toBe('1 room type available');
      expect(Array.from(el().querySelectorAll('.room h3')).map(text)).toEqual(['Double', 'Suite', 'Single']);
    });

    it('titles the page with the hotel name', async () => {
      await open(`/hotels/h-1?${STAY}`);
      expect(TestBed.inject(Title).getTitle()).toBe('Hotel · Nuzul');
      await answer(api.last(), { found: true, view: VIEW });
      expect(TestBed.inject(Title).getTitle()).toBe('Riad Yasmine · Nuzul');

      // Another hotel: the old name goes while it loads; leaving the page restores the route titles.
      await harness.navigateByUrl(`/hotels/h-2?${STAY}`);
      expect(TestBed.inject(Title).getTitle()).toBe('Hotel · Nuzul');
      await harness.navigateByUrl('/');
      expect(TestBed.inject(Title).getTitle()).toBe('Nuzul · Hotels in Morocco');
    });

    it('prices an available room type for the whole stay, with the nightly breakdown per room', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await answer(api.last(), { found: true, view: VIEW });
      const double = room('rt-double');
      expect(double.classList).not.toContain('unavailable');
      expect(text(double.querySelector('.capacity'))).toBe('Up to 2 guests');
      expect(text(double.querySelector('.beds'))).toBe('Beds: 1 queen');
      expect(text(double.querySelector('.total'))).toBe(plain(formatMad(3200, 'en')));
      expect(text(double.querySelector('.for-stay'))).toBe('Total for 2 nights, 2 rooms');
      expect(text(double.querySelector('.nights summary'))).toBe('Nightly prices per room');
      expect(Array.from(double.querySelectorAll('.nights dt')).map(text)).toEqual([
        plain(formatNight(CHECK_IN, 'en')),
        plain(formatNight(addDays(CHECK_IN, 1), 'en')),
      ]);
      expect(Array.from(double.querySelectorAll('.nights dd')).map(text)).toEqual([
        plain(formatMad(800, 'en')),
        plain(formatMad(800, 'en')),
      ]);
    });

    it('offers Reserve as a focusable but disabled button that says why', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await answer(api.last(), { found: true, view: VIEW });
      const reserve = room('rt-double').querySelector<HTMLButtonElement>('button.reserve')!;
      expect(text(reserve)).toBe('Reserve');
      expect(reserve.disabled).toBe(false);
      expect(reserve.getAttribute('aria-disabled')).toBe('true');
      const note = el().querySelector(`#${reserve.getAttribute('aria-describedby')}`);
      expect(text(note)).toBe('Booking opens soon.');
      reserve.click();
      expect(url()).toBe(`/hotels/h-1?${STAY}`);
    });

    it('shows a sold-out room type in words, without a total or Reserve, keeping the prices it has', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await answer(api.last(), { found: true, view: VIEW });
      const suite = room('rt-suite');
      expect(suite.classList).toContain('unavailable');
      expect(text(suite.querySelector('.reason'))).toBe('Sold out for these dates');
      expect(suite.querySelector('.total')).toBeNull();
      expect(suite.querySelector('button.reserve')).toBeNull();
      expect(suite.querySelector('.beds')).toBeNull();
      expect(text(suite.querySelector('.capacity'))).toBe('Up to 4 guests');
      expect(Array.from(suite.querySelectorAll('.nights dd')).map(text)).toEqual([
        plain(formatMad(1500, 'en')),
        'No price',
      ]);
    });

    it('says a room type is too small for the party', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await answer(api.last(), { found: true, view: VIEW });
      const single = room('rt-single');
      expect(single.classList).toContain('unavailable');
      expect(text(single.querySelector('.reason'))).toBe('Too small for your party');
      expect(text(single.querySelector('.capacity'))).toBe('Up to 1 guest');
      expect(single.querySelector('.total')).toBeNull();
    });

    it('announces when nothing is available, and when the hotel has no rooms at all', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await answer(api.last(), { found: true, view: { ...VIEW, roomTypes: [SUITE, SINGLE] } });
      expect(status()).toBe('No room is available for this stay.');
      await harness.navigateByUrl(`/hotels/h-2?${STAY}`);
      await answer(api.last(), { found: true, view: { ...VIEW, roomTypes: [] } });
      expect(text(el().querySelector('.no-rooms'))).toBe('This hotel has no rooms on offer yet. Try another hotel.');
    });

    it('announces several available room types and skips stars, address and amenities the hotel lacks', async () => {
      await open(`/hotels/h-1?checkIn=${CHECK_IN}&checkOut=${addDays(CHECK_IN, 1)}&guests=1&rooms=1`);
      const view: HotelView = {
        hotel: { ...VIEW.hotel, stars: null, address: null, amenities: [] },
        roomTypes: [DOUBLE, { ...DOUBLE, roomTypeId: 'rt-2', name: 'Twin' }],
      };
      await answer(api.last(), { found: true, view });
      expect(status()).toBe('2 room types available');
      expect(el().querySelector('.stars')).toBeNull();
      expect(el().querySelector('.address')).toBeNull();
      expect(el().querySelector('.amenities')).toBeNull();
      expect(text(el().querySelector('.summary'))).toMatch(/^1 night, .* · 1 guest, 1 room$/);
      expect(text(room('rt-2').querySelector('.for-stay'))).toBe('Total for 1 night, 1 room');
    });

    it('formats money, dates and texts in French after a language switch', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await answer(api.last(), { found: true, view: VIEW });
      await TestBed.inject(LanguageService).use('fr');
      await stable();
      const double = room('rt-double');
      expect(text(double.querySelector('.total'))).toBe(plain(formatMad(3200, 'fr')));
      expect(text(double.querySelector('.nights dt'))).toBe(plain(formatNight(CHECK_IN, 'fr')));
      expect(text(double.querySelector('.for-stay'))).toBe('Total pour 2 nuits, 2 chambres');
      expect(text(el().querySelector('.summary'))).toBe(
        plain(`2 nuits, ${formatDateRange(CHECK_IN, CHECK_OUT, 'fr')} · 3 voyageurs, 2 chambres`),
      );
    });
  });

  describe('navigation', () => {
    it('links back to the results for the hotel city and the same stay', async () => {
      await open(`/hotels/h-1?${STAY}`);
      expect(el().querySelector('a.back')).toBeNull();
      await answer(api.last(), { found: true, view: VIEW });
      const back = el().querySelector<HTMLAnchorElement>('a.back')!;
      expect(text(back)).toBe('Back to hotels in Fès');
      const target = new URL(back.href);
      expect(target.pathname).toBe('/search');
      expect(Object.fromEntries(target.searchParams)).toEqual({
        city: 'Fès',
        checkIn: CHECK_IN,
        checkOut: CHECK_OUT,
        guests: '3',
        rooms: '2',
      });
    });

    it('puts a new stay in the URL as a history entry and reloads for it', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await answer(api.last(), { found: true, view: VIEW });
      const form = harness.fixture.debugElement.query(By.directive(SearchForm)).componentInstance as SearchForm;
      expect(form.stayOnly()).toBe(true);
      expect(form.stay()).toEqual({ checkIn: CHECK_IN, checkOut: CHECK_OUT, guests: 3, rooms: 2 });
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
      const next = { checkIn: CHECK_IN, checkOut: addDays(CHECK_IN, 4), guests: 2, rooms: 1 };
      form.stayChange.emit(next);
      await stable();
      expect(navigate.mock.calls[0][1]).not.toHaveProperty('replaceUrl');
      expect(url()).toBe(`/hotels/h-1?checkIn=${CHECK_IN}&checkOut=${next.checkOut}&guests=2&rooms=1`);
      expect(api.hotel).toHaveBeenCalledTimes(2);
      expect(api.last().stay).toEqual(next);
      expect(status()).toBe('Loading the hotel…');
    });
  });

  describe('changing the stay', () => {
    it('submits the stay editor through its own Update stay button', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await answer(api.last(), { found: true, view: VIEW });
      const checkOut = addDays(CHECK_IN, 5);
      stayForm()['form'].patchValue({ dates: [dateFromIso(CHECK_IN), dateFromIso(checkOut)], guests: 4 });
      el().querySelector<HTMLButtonElement>('app-search-form button[type="submit"]')!.click();
      await stable();
      expect(url()).toBe(`/hotels/h-1?checkIn=${CHECK_IN}&checkOut=${checkOut}&guests=4&rooms=2`);
      expect(api.last().stay).toEqual({ checkIn: CHECK_IN, checkOut, guests: 4, rooms: 2 });
    });

    it('keeps the hotel header, title and form, reloads only the rooms and moves focus to them', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await answer(api.last(), { found: true, view: VIEW });
      const form = stayForm();
      const next = { checkIn: CHECK_IN, checkOut: addDays(CHECK_IN, 3), guests: 2, rooms: 1 };
      form.stayChange.emit(next);
      await stable();
      expect(api.last().stay).toEqual(next);
      expect(text(el().querySelector('h1'))).toBe('Riad Yasmine');
      expect(el().querySelector('.stars')).not.toBeNull();
      expect(text(el().querySelector('.address'))).toContain('12 Derb Sidi Bouloukat');
      expect(new URL(el().querySelector<HTMLAnchorElement>('a.back')!.href).searchParams.get('checkOut')).toBe(
        next.checkOut,
      );
      expect(TestBed.inject(Title).getTitle()).toBe('Riad Yasmine · Nuzul');
      expect(el().querySelector('.rooms-list')!.getAttribute('aria-busy')).toBe('true');
      expect(el().querySelector('.room')).toBeNull();
      expect(stayForm()).toBe(form);
      expect(document.activeElement).toBe(el().querySelector('#rooms-heading'));
    });

    it('rebuilds the stay editor for a stay that comes from outside (Back, a link)', async () => {
      await open(`/hotels/h-1?${STAY}`);
      const form = stayForm();
      const checkOut = addDays(CHECK_IN, 6);
      await harness.navigateByUrl(`/hotels/h-1?checkIn=${CHECK_IN}&checkOut=${checkOut}&guests=1&rooms=1`);
      expect(stayForm()).not.toBe(form);
      expect(stayForm().stay()).toEqual({ checkIn: CHECK_IN, checkOut, guests: 1, rooms: 1 });
      expect(document.activeElement).not.toBe(el().querySelector('#rooms-heading'));
    });

    it('resets the header when the hotel changes, with one request when id and stay change together', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await answer(api.last(), { found: true, view: VIEW });
      const checkOut = addDays(CHECK_IN, 4);
      await harness.navigateByUrl(`/hotels/h-2?checkIn=${CHECK_IN}&checkOut=${checkOut}`);
      expect(api.hotel).toHaveBeenCalledTimes(2);
      expect(api.last().id).toBe('h-2');
      expect(api.last().stay).toEqual({ checkIn: CHECK_IN, checkOut, guests: 2, rooms: 1 });
      expect(text(el().querySelector('h1'))).toBe('Hotel');
      expect(el().querySelector('a.back')).toBeNull();
      expect(TestBed.inject(Title).getTitle()).toBe('Hotel · Nuzul');
    });

    it('does nothing for the stay already shown, but retries it after an error', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await answer(api.last(), { found: true, view: VIEW });
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
      const same = { checkIn: CHECK_IN, checkOut: CHECK_OUT, guests: 3, rooms: 2 };
      stayForm().stayChange.emit(same);
      await stable();
      expect(navigate).not.toHaveBeenCalled();
      expect(api.hotel).toHaveBeenCalledTimes(1);

      await harness.navigateByUrl(`/hotels/h-2?${STAY}`);
      await fail(api.last(), new Error('down'));
      stayForm().stayChange.emit(same);
      await stable();
      expect(navigate).not.toHaveBeenCalled();
      expect(api.hotel).toHaveBeenCalledTimes(3);
      expect(api.last().id).toBe('h-2');
      expect(status()).toBe('Loading the hotel…');
    });
  });

  describe('errors', () => {
    it('shows "hotel not found" with a way home on 404', async () => {
      await open(`/hotels/nope?${STAY}`);
      await answer(api.last(), { found: false });
      expect(text(el().querySelector('h1'))).toBe('Hotel not found');
      expect(text(el().querySelector('.not-found p-message'))).toBe(
        'This hotel does not exist or is no longer offered.',
      );
      expect(el().querySelector('.not-found a')!.getAttribute('href')).toBe('/');
      expect(el().querySelector('app-search-form')).toBeNull();
      expect(status()).toBe('Hotel not found');
    });

    it('shows an error with a retry that runs the same lookup again', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await fail(api.last(), new ApiContractError('drift'));
      expect(text(el().querySelector('.hotel-error p-message'))).toBe(
        'This hotel cannot be shown right now. Try again in a moment.',
      );
      el().querySelector<HTMLButtonElement>('.retry button')!.click();
      await stable();
      expect(api.hotel).toHaveBeenCalledTimes(2);
      // The retry button is gone while loading: focus waits on the Rooms heading instead of falling to the page.
      expect(document.activeElement).toBe(el().querySelector('#rooms-heading'));
      expect(api.last().id).toBe('h-1');
      expect(api.last().stay).toEqual(api.calls[0].stay);
      await answer(api.last(), { found: true, view: VIEW });
      expect(text(el().querySelector('h1'))).toBe('Riad Yasmine');
    });

    it('says the stay was refused on 400, without a retry', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await fail(api.last(), new HttpErrorResponse({ status: 400 }));
      expect(text(el().querySelector('.hotel-error p-message'))).toBe('This stay is not valid. Change it above.');
      expect(el().querySelector('.retry')).toBeNull();
      expect(el().querySelector('app-search-form form')).not.toBeNull();
    });
  });
});
