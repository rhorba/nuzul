import { HttpErrorResponse } from '@angular/common/http';
import { ApplicationInitStatus, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By, Title } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { Subject, of } from 'rxjs';
import { HeldReservation, HoldRequest, ReservationApi, ReservationResult } from '../../core/api/reservation.api';
import { ApiContractError, HotelLookup, HotelView, RoomTypeOffer, SearchApi } from '../../core/api/search.api';
import { AuthService } from '../../core/auth/auth.service';
import { provideI18n } from '../../core/i18n/i18n.providers';
import { LANG_STORAGE_KEY, LanguageService } from '../../core/i18n/language.service';
import { HOLD_KEY_PREFIX } from '../../reservation/hold-key-store';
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

interface HoldCall {
  readonly request: HoldRequest;
  readonly key: string;
  readonly response: Subject<ReservationResult<HeldReservation>>;
}

class FakeReservationApi {
  readonly calls: HoldCall[] = [];
  readonly hold = vi.fn((request: HoldRequest, key: string) => {
    const response = new Subject<ReservationResult<HeldReservation>>();
    this.calls.push({ request, key, response });
    return response;
  });

  last(): HoldCall {
    return this.calls[this.calls.length - 1];
  }
}

/** Signed out by default; `signIn` sets the realm roles the token would carry. */
class FakeAuthService {
  readonly isAuthenticated = signal(false);
  readonly roles = signal<readonly string[]>([]);
  readonly login = vi.fn();

  signIn(...roles: string[]): void {
    this.isAuthenticated.set(true);
    this.roles.set(roles);
  }

  hasRole(role: string): boolean {
    return this.roles().includes(role);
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
    photos: [],
  },
  roomTypes: [DOUBLE, SUITE, SINGLE],
};
const PHOTOS = ['https://cdn.example/h-1/a.jpg', 'https://cdn.example/h-1/b.jpg', 'https://cdn.example/h-1/c.jpg'];
const WITH_PHOTOS: HotelView = { ...VIEW, hotel: { ...VIEW.hotel, photos: PHOTOS } };

let api: FakeSearchApi;
let reservations: FakeReservationApi;
let auth: FakeAuthService;
let harness: RouterTestingHarness;

async function open(url: string, lang: 'fr' | 'en' = 'en'): Promise<HTMLElement> {
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, lang);
  sessionStorage.clear();
  api = new FakeSearchApi();
  reservations = new FakeReservationApi();
  auth = new FakeAuthService();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: '', title: 'title.home', component: Blank },
        { path: 'search', component: Blank },
        { path: 'hotels/:id', title: 'title.hotel', component: HotelPage },
        { path: 'reservations/:id/hold', component: Blank },
      ]),
      ...provideI18n(),
      providePrimeNG(),
      { provide: SearchApi, useValue: api },
      { provide: ReservationApi, useValue: reservations },
      { provide: AuthService, useValue: auth },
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
const reserveButton = (id: string) => room(id).querySelector<HTMLButtonElement>('button.reserve')!;
const notice = (id: string) => text(room(id).querySelector('.reserve-notice'));
const storedKeys = () => Object.keys(sessionStorage).filter((k) => k.startsWith(HOLD_KEY_PREFIX));
const HOLD_REQUEST: HoldRequest = { roomTypeId: 'rt-double', checkIn: CHECK_IN, checkOut: CHECK_OUT, rooms: 2 };
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const HELD: HeldReservation = { id: 'r-1', status: 'HELD', holdExpiresAt: inMinutes(10), totalMad: 3200 };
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

    it('offers Reserve on an available room type, with its name and no "opens soon" note', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await answer(api.last(), { found: true, view: VIEW });
      const reserve = reserveButton('rt-double');
      expect(text(reserve)).toBe('Reserve');
      expect(reserve.disabled).toBe(false);
      expect(reserve.hasAttribute('aria-disabled')).toBe(false);
      expect(reserve.hasAttribute('aria-busy')).toBe(false);
      expect(el().querySelector('.reserve-note')).toBeNull();
      expect(text(el())).not.toContain('Booking opens soon.');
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
  describe('reserving', () => {
    async function ready(...roles: string[]): Promise<void> {
      await open(`/hotels/h-1?${STAY}`);
      if (roles.length > 0) {
        auth.signIn(...roles);
      }
      await answer(api.last(), { found: true, view: VIEW });
    }

    async function reserve(id = 'rt-double'): Promise<void> {
      reserveButton(id).click();
      await stable();
    }

    async function reply(result: ReservationResult<HeldReservation>, call = reservations.last()): Promise<void> {
      call.response.next(result);
      call.response.complete();
      await stable();
    }

    it('sends a signed-out guest to log in, coming back to this hotel and stay, without holding', async () => {
      await ready();
      await reserve();
      expect(auth.login).toHaveBeenCalledWith(`/hotels/h-1?${STAY}`);
      expect(reservations.hold).not.toHaveBeenCalled();
      expect(storedKeys()).toEqual([]);
    });

    it('tells a signed-in user without the guest role that a guest account is needed, without a request', async () => {
      await ready('HOTEL_ADMIN');
      await reserve();
      expect(reservations.hold).not.toHaveBeenCalled();
      expect(auth.login).not.toHaveBeenCalled();
      expect(notice('rt-double')).toBe('Booking needs a guest account. Sign in with a guest account to reserve.');
      expect(status()).toContain('Booking needs a guest account.');
      expect(reserveButton('rt-double').getAttribute('aria-describedby')).toBe('reserve-notice-rt-double');
    });

    it('holds the room type for the stay with an idempotency key, then opens the hold page', async () => {
      await ready('GUEST');
      await reserve();
      expect(reservations.hold).toHaveBeenCalledTimes(1);
      const call = reservations.last();
      expect(call.request).toEqual(HOLD_REQUEST);
      expect(call.key).toMatch(/^[0-9a-f-]{36}$/);
      expect(reserveButton('rt-double').getAttribute('aria-busy')).toBe('true');
      expect(text(reserveButton('rt-double'))).toBe('Reserve');

      await reply({ ok: true, value: HELD }, call);
      expect(url()).toBe('/reservations/r-1/hold');
      expect(storedKeys()).toEqual([]);
    });

    it('ignores further clicks while a hold is on its way', async () => {
      await ready('GUEST');
      await reserve();
      await reserve();
      await reserve();
      expect(reservations.hold).toHaveBeenCalledTimes(1);
    });

    it('says the room was just taken on 409 and reloads availability for the same stay', async () => {
      const taken = 'This room was just taken. Choose another room or other dates.';
      await ready('GUEST');
      await reserve();
      await reply({ ok: false, failure: 'sold-out' });
      expect(storedKeys()).toEqual([]);
      expect(api.hotel).toHaveBeenCalledTimes(2);
      expect(api.last().stay).toEqual(api.calls[0].stay);
      // Said once: the status holds the notice alone while the rooms reload, so nothing changes to repeat it
      expect(status()).toBe(taken);
      expect(document.activeElement).toBe(el().querySelector('#rooms-heading'));

      const nowTaken: RoomTypeOffer = { ...SUITE, roomTypeId: 'rt-double', name: 'Double' };
      await answer(api.last(), { found: true, view: { ...VIEW, roomTypes: [nowTaken, SINGLE] } });
      expect(status()).toBe(taken);
      expect(notice('rt-double')).toBe(taken);
      expect(text(room('rt-double').querySelector('.reason'))).toBe('Sold out for these dates');
      expect(room('rt-double').querySelector('button.reserve')).toBeNull();
      expect(el().querySelectorAll('.room').length).toBe(2);
    });

    it('keeps a room just refused as sold out when the reload (cached) still offers it, until the stay changes', async () => {
      await ready('GUEST');
      await reserve();
      await reply({ ok: false, failure: 'sold-out' });
      await answer(api.last(), { found: true, view: VIEW });
      const double = room('rt-double');
      expect(double.classList).toContain('unavailable');
      expect(text(double.querySelector('.reason'))).toBe('Sold out for these dates');
      expect(double.querySelector('.total')).toBeNull();
      expect(double.querySelector('button.reserve')).toBeNull();
      expect(notice('rt-double')).toBe('This room was just taken. Choose another room or other dates.');
      expect(el().querySelectorAll('.room').length).toBe(3);

      stayForm().stayChange.emit({ checkIn: CHECK_IN, checkOut: addDays(CHECK_IN, 3), guests: 3, rooms: 2 });
      await stable();
      await answer(api.last(), { found: true, view: VIEW });
      expect(room('rt-double').classList).not.toContain('unavailable');
      expect(reserveButton('rt-double')).not.toBeNull();
      expect(notice('rt-double')).toBe('');
      expect(status()).toBe('1 room type available');
    });

    it('describes Reserve with the room message, which has no live role of its own', async () => {
      await ready('GUEST');
      await reserve();
      await reply({ ok: false, failure: 'rate-limited' });
      const message = room('rt-double').querySelector('.reserve-notice')!;
      expect(message.id).toBe('reserve-notice-rt-double');
      expect(reserveButton('rt-double').getAttribute('aria-describedby')).toBe(message.id);
      expect(message.hasAttribute('role')).toBe(false);
      expect(message.hasAttribute('aria-live')).toBe(false);
      expect(message.querySelector('[role], [aria-live]')).toBeNull();
      expect(room('rt-double').querySelector('[role="alert"], [role="status"]')).toBeNull();
      expect(message.classList).toContain('warn');
      expect(status()).toBe('Too many attempts. Wait a minute and try again.');
    });

    it.each([
      ['rate-limited', 'Too many attempts. Wait a minute and try again.'],
      ['too-many-holds', 'You already have several unpaid holds. Pay for one or let it expire, then try again.'],
    ] as const)('explains a 429 (%s) and leaves Reserve usable', async (failure, message) => {
      await ready('GUEST');
      await reserve();
      await reply({ ok: false, failure });
      expect(notice('rt-double')).toBe(message);
      expect(status()).toContain(message);
      expect(reserveButton('rt-double').hasAttribute('aria-busy')).toBe(false);
      expect(api.hotel).toHaveBeenCalledTimes(1);
      await reserve();
      expect(reservations.hold).toHaveBeenCalledTimes(2);
    });

    it('starts login again when the token has expired (401)', async () => {
      await ready('GUEST');
      await reserve();
      await reply({ ok: false, failure: 'unauthorized' });
      expect(auth.login).toHaveBeenCalledWith(`/hotels/h-1?${STAY}`);
    });

    it('says a guest account is needed on 403', async () => {
      await ready('GUEST');
      await reserve();
      await reply({ ok: false, failure: 'forbidden' });
      expect(notice('rt-double')).toContain('Booking needs a guest account.');
    });

    it('keeps the key after a network error so the retry gets the same hold', async () => {
      await ready('GUEST');
      await reserve();
      const first = reservations.last();
      await reply({ ok: false, failure: 'unavailable' }, first);
      expect(notice('rt-double')).toBe('The room could not be reserved right now. Try again in a moment.');
      expect(reserveButton('rt-double').hasAttribute('aria-busy')).toBe(false);
      expect(storedKeys().length).toBe(1);

      await reserve();
      expect(reservations.hold).toHaveBeenCalledTimes(2);
      expect(reservations.last().key).toBe(first.key);
      expect(notice('rt-double')).toBe('');
      await reply({ ok: true, value: HELD });
      expect(url()).toBe('/reservations/r-1/hold');
    });

    it('re-sends the same key after a reload mid-request', async () => {
      await ready('GUEST');
      await reserve();
      const key = reservations.last().key;
      // A reload: the page is built again, sessionStorage stays
      await harness.navigateByUrl('/');
      await harness.navigateByUrl(`/hotels/h-1?${STAY}`);
      await answer(api.last(), { found: true, view: VIEW });
      await reserve();
      expect(reservations.hold).toHaveBeenCalledTimes(2);
      expect(reservations.last().key).toBe(key);
    });

    it.each([
      ['invalid', 'This stay can no longer be booked. Change the dates above.'],
      ['key-reused', 'The room could not be reserved. Try again.'],
    ] as const)('ends the attempt on %s, so the next try uses a new key', async (failure, message) => {
      await ready('GUEST');
      await reserve();
      const first = reservations.last();
      await reply({ ok: false, failure });
      expect(notice('rt-double')).toBe(message);
      expect(storedKeys()).toEqual([]);
      await reserve();
      expect(reservations.last().key).not.toBe(first.key);
    });

    it('reloads availability when the room type is no longer offered (404)', async () => {
      await ready('GUEST');
      await reserve();
      await reply({ ok: false, failure: 'not-found' });
      expect(storedKeys()).toEqual([]);
      expect(api.hotel).toHaveBeenCalledTimes(2);
      await answer(api.last(), { found: true, view: { ...VIEW, roomTypes: [SUITE, SINGLE] } });
      expect(status()).toContain('This room is no longer offered.');
    });

    it('clears the message when the stay changes', async () => {
      await ready('HOTEL_ADMIN');
      await reserve();
      expect(notice('rt-double')).not.toBe('');
      stayForm().stayChange.emit({ checkIn: CHECK_IN, checkOut: addDays(CHECK_IN, 3), guests: 2, rooms: 1 });
      await stable();
      await answer(api.last(), { found: true, view: VIEW });
      expect(notice('rt-double')).toBe('');
      expect(status()).toBe('1 room type available');
    });

    it.each([
      ['not HELD', { ...HELD, status: 'CONFIRMED' as const }],
      ['already ended', { ...HELD, holdExpiresAt: inMinutes(-1) }],
      ['with an unreadable end', { ...HELD, holdExpiresAt: 'soon' }],
    ])('does not open a hold that is %s: the attempt ends and Reserve says try again', async (_, held) => {
      await ready('GUEST');
      await reserve();
      const first = reservations.last();
      await reply({ ok: true, value: held });
      expect(url()).toBe(`/hotels/h-1?${STAY}`);
      expect(storedKeys()).toEqual([]);
      expect(notice('rt-double')).toBe('The room could not be reserved. Try again.');
      expect(reserveButton('rt-double').hasAttribute('aria-busy')).toBe(false);
      await reserve();
      expect(reservations.last().key).not.toBe(first.key);
    });

    it('allows for a client clock slightly ahead of the server', async () => {
      await ready('GUEST');
      await reserve();
      await reply({ ok: true, value: { ...HELD, holdExpiresAt: new Date(Date.now() - 10_000).toISOString() } });
      expect(url()).toBe('/reservations/r-1/hold');
    });

    it('drops a failed answer that arrives after the guest moved to another hotel', async () => {
      await ready('GUEST');
      await reserve();
      await harness.navigateByUrl(`/hotels/h-2?${STAY}`);
      // The page for hotel B is new; its own answer then the late one for hotel A
      await answer(api.last(), { found: true, view: { ...VIEW, hotel: { ...VIEW.hotel, id: 'h-2' } } });
      await reply({ ok: false, failure: 'sold-out' }, reservations.calls[0]);
      expect(api.hotel).toHaveBeenCalledTimes(2);
      expect(notice('rt-double')).toBe('');
      expect(room('rt-double').classList).not.toContain('unavailable');
    });

    it('keeps the answer when only the number of guests changed, since the hold does not depend on it', async () => {
      await ready('GUEST');
      await reserve();
      stayForm().stayChange.emit({ checkIn: CHECK_IN, checkOut: CHECK_OUT, guests: 2, rooms: 2 });
      await stable();
      await answer(api.last(), { found: true, view: VIEW });
      await reply({ ok: false, failure: 'sold-out' });
      expect(api.hotel).toHaveBeenCalledTimes(3);
      expect(status()).toBe('This room was just taken. Choose another room or other dates.');
      await answer(api.last(), { found: true, view: VIEW });
      expect(room('rt-double').classList).toContain('unavailable');
    });

    it('drops a failed answer that arrives after the guest changed the stay', async () => {
      await ready('GUEST');
      await reserve();
      stayForm().stayChange.emit({ checkIn: CHECK_IN, checkOut: addDays(CHECK_IN, 3), guests: 2, rooms: 1 });
      await stable();
      await reply({ ok: false, failure: 'sold-out' });
      expect(storedKeys()).toEqual([]);
      expect(api.hotel).toHaveBeenCalledTimes(2);
      await answer(api.last(), { found: true, view: VIEW });
      expect(notice('rt-double')).toBe('');
      expect(reserveButton('rt-double').hasAttribute('aria-busy')).toBe(false);
    });

    it('speaks French', async () => {
      await open(`/hotels/h-1?${STAY}`, 'fr');
      auth.signIn('GUEST');
      await answer(api.last(), { found: true, view: VIEW });
      await reserve();
      await reply({ ok: false, failure: 'rate-limited' });
      expect(text(reserveButton('rt-double'))).toBe('Réserver');
      expect(notice('rt-double')).toBe('Trop de tentatives. Attendez une minute et réessayez.');
    });
  });

  describe('photos', () => {
    const cover = () => el().querySelector<HTMLImageElement>('.gallery img.cover');
    const strip = () => Array.from(el().querySelectorAll<HTMLImageElement>('.gallery .strip img'));

    it('shows the first photo large and eager, the others in a strip, lazy, with alt text', async () => {
      await open(`/hotels/h-1?${STAY}`);
      expect(el().querySelector('.gallery')).toBeNull();
      await answer(api.last(), { found: true, view: WITH_PHOTOS });
      expect(el().querySelector('.gallery')!.getAttribute('aria-label')).toBe('Photos');
      expect(cover()!.getAttribute('src')).toBe(PHOTOS[0]);
      expect(cover()!.alt).toBe('Photo 1 of Riad Yasmine');
      expect(strip().map((img) => [img.getAttribute('src'), img.alt])).toEqual([
        [PHOTOS[1], 'Photo 2 of Riad Yasmine'],
        [PHOTOS[2], 'Photo 3 of Riad Yasmine'],
      ]);
      // The cover is above the fold: fetched first, never lazy
      expect(cover()!.getAttribute('loading')).toBeNull();
      expect(cover()!.getAttribute('fetchpriority')).toBe('high');
      for (const img of strip()) {
        expect(img.getAttribute('loading')).toBe('lazy');
      }
      for (const img of [cover()!, ...strip()]) {
        expect(img.getAttribute('decoding')).toBe('async');
      }
      const list = el().querySelector('.strip')!;
      expect(list.getAttribute('tabindex')).toBe('0');
      expect(list.getAttribute('aria-label')).toBe('More photos');
      expect(el().querySelector('.no-photos')).toBeNull();
    });

    it('shows the cover alone when there is one photo', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await answer(api.last(), { found: true, view: { ...VIEW, hotel: { ...VIEW.hotel, photos: [PHOTOS[0]] } } });
      expect(cover()).not.toBeNull();
      expect(el().querySelector('.strip')).toBeNull();
    });

    it('shows a placeholder when the hotel has no photos', async () => {
      await open(`/hotels/h-1?${STAY}`, 'fr');
      await answer(api.last(), { found: true, view: VIEW });
      expect(cover()).toBeNull();
      expect(text(el().querySelector('.no-photos'))).toBe('Pas encore de photos');
    });

    it('drops a photo that fails to load instead of showing a broken image', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await answer(api.last(), { found: true, view: WITH_PHOTOS });
      strip()[0].dispatchEvent(new Event('error'));
      await stable();
      expect(strip().map((img) => img.getAttribute('src'))).toEqual([PHOTOS[2]]);
      expect(strip()[0].alt).toBe('Photo 2 of Riad Yasmine');

      // The cover too: the next one takes its place; with none left, the placeholder
      cover()!.dispatchEvent(new Event('error'));
      await stable();
      expect(cover()!.getAttribute('src')).toBe(PHOTOS[2]);
      expect(el().querySelector('.strip')).toBeNull();
      cover()!.dispatchEvent(new Event('error'));
      await stable();
      expect(cover()).toBeNull();
      expect(text(el().querySelector('.no-photos'))).toBe('No photos yet');
    });

    it('shows no gallery for an unknown hotel', async () => {
      await open(`/hotels/h-1?${STAY}`);
      await answer(api.last(), { found: false });
      expect(el().querySelector('.gallery')).toBeNull();
    });
  });
});
