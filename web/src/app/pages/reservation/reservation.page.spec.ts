import { ApplicationInitStatus, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { Subject } from 'rxjs';
import { ReservationApi, ReservationDetail, ReservationResult } from '../../core/api/reservation.api';
import { AuthService } from '../../core/auth/auth.service';
import { provideI18n } from '../../core/i18n/i18n.providers';
import { LANG_STORAGE_KEY } from '../../core/i18n/language.service';
import { ReservationPage } from './reservation.page';

class FakeReservationApi {
  readonly gets: Subject<ReservationResult<ReservationDetail>>[] = [];
  readonly get = vi.fn(() => {
    const response = new Subject<ReservationResult<ReservationDetail>>();
    this.gets.push(response);
    return response;
  });
}

class FakeAuthService {
  readonly isAuthenticated = signal(true);
  readonly login = vi.fn();
  hasRole(role: string): boolean {
    return role === 'GUEST';
  }
}

@Component({ template: '' })
class Blank {}

const NOW = Date.parse('2026-12-06T10:00:00Z');
const ID = '3f2a9c1e-7b4d-4e8a-9f00-1234567890ab';
const inSeconds = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

function detail(overrides: Partial<ReservationDetail> = {}): ReservationDetail {
  return {
    id: ID,
    status: 'CONFIRMED',
    holdExpiresAt: inSeconds(-60),
    totalMad: 3200,
    checkIn: '2026-12-27',
    checkOut: '2026-12-29',
    rooms: 1,
    cancellation: { refundable: false, freeUntil: null },
    roomType: { id: 'rt-1', name: 'Double' },
    hotel: { id: 'h-1', name: 'Riad Yasmine', city: 'Fès' },
    ...overrides,
  };
}

let api: FakeReservationApi;
let auth: FakeAuthService;
let harness: RouterTestingHarness;

async function open(lang: 'fr' | 'en' = 'en'): Promise<HTMLElement> {
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, lang);
  api = new FakeReservationApi();
  auth = new FakeAuthService();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'reservations/:id', title: 'title.reservation', component: ReservationPage },
        { path: 'reservations/:id/hold', component: Blank },
        { path: 'hotels/:id', component: Blank },
        { path: '', title: 'title.home', component: Blank },
      ]),
      ...provideI18n(),
      providePrimeNG(),
      { provide: ReservationApi, useValue: api },
      { provide: AuthService, useValue: auth },
    ],
  });
  await TestBed.inject(ApplicationInitStatus).donePromise;
  harness = await RouterTestingHarness.create(`/reservations/${ID}`);
  return el();
}

function el(): HTMLElement {
  return harness.routeNativeElement!;
}

async function load(result: ReservationResult<ReservationDetail>): Promise<void> {
  const response = api.gets[api.gets.length - 1];
  response.next(result);
  response.complete();
  await harness.fixture.whenStable();
}

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const status = () => text(el().querySelector('[role="status"]'));
const heading = () => text(el().querySelector('h1'));
const title = () => TestBed.inject(Title).getTitle();

describe('ReservationPage', () => {
  afterEach(() => vi.useRealTimers());

  it('loads the reservation of the URL with a skeleton and a status', async () => {
    await open();
    expect(api.get).toHaveBeenCalledWith(ID);
    expect(el().querySelector('.reservation-skeleton')).not.toBeNull();
    expect(status()).toBe('Loading your reservation…');
    expect(heading()).toBe('Reservation');
    expect(title()).toBe('Reservation · Nuzul');
  });

  it('confirmed: says so, with the number, the full id, the summary, the email note and links', async () => {
    await open();
    await load({ ok: true, value: detail() });
    expect(heading()).toBe('Reservation confirmed');
    expect(status()).toBe('Reservation confirmed');
    expect(text(el().querySelector('.number'))).toBe('Reservation number 3F2A9C1E');
    expect(text(el().querySelector('details'))).toContain(ID);
    expect(text(el().querySelector('app-reservation-summary'))).toContain('Riad Yasmine');
    expect(text(el().querySelector('app-reservation-summary'))).toContain('Non-refundable');
    expect(text(el().querySelector('.email'))).toBe('A confirmation email is on its way.');
    expect(decodeURIComponent(el().querySelector('a.to-hotel')!.getAttribute('href')!)).toBe(
      '/hotels/h-1?checkIn=2026-12-27&checkOut=2026-12-29&guests=2&rooms=1',
    );
    expect(el().querySelector('a.home')?.getAttribute('href')).toBe('/');
    expect(el().querySelector('.reservation-skeleton')).toBeNull();
    expect(title()).toBe('Reservation, Riad Yasmine · Nuzul');
  });

  it('confirmed, in French', async () => {
    await open('fr');
    await load({ ok: true, value: detail() });
    expect(heading()).toBe('Réservation confirmée');
    expect(text(el().querySelector('.email'))).toBe('Un e-mail de confirmation est en route.');
    expect(title()).toBe('Réservation, Riad Yasmine · Nuzul');
  });

  it('still held and live: links to the hold page instead', async () => {
    await open();
    await load({ ok: true, value: detail({ status: 'HELD', holdExpiresAt: inSeconds(300) }) });
    expect(heading()).toBe('Payment pending');
    expect(el().querySelector('a.to-hold')?.getAttribute('href')).toBe(`/reservations/${ID}/hold`);
    expect(el().querySelector('.number')).toBeNull();
  });

  it('held but past its end on the server clock: expired, with the link to check again', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    await open();
    await load({
      ok: true,
      value: detail({ status: 'HELD', holdExpiresAt: '2026-12-06T10:05:00Z' }),
      serverDate: 'Sun, 06 Dec 2026 10:06:00 GMT',
    });
    expect(heading()).toBe('Your hold expired');
    expect(status()).toBe('Your hold expired, check availability again.');
    expect(text(el().querySelector('a.check-again'))).toBe('Check availability again');
    expect(el().querySelector('a.to-hold')).toBeNull();
  });

  it('EXPIRED: the expired state', async () => {
    await open();
    await load({ ok: true, value: detail({ status: 'EXPIRED' }) });
    expect(heading()).toBe('Your hold expired');
  });

  it('CANCELLED: the cancelled state with a link to the hotel', async () => {
    await open();
    await load({ ok: true, value: detail({ status: 'CANCELLED' }) });
    expect(heading()).toBe('This reservation was cancelled');
    expect(el().querySelector('a.to-hotel')?.getAttribute('href')).toContain('/hotels/h-1');
    expect(el().querySelector('.email')).toBeNull();
  });

  it('not found (or forbidden): says so, with a link home', async () => {
    await open();
    await load({ ok: false, failure: 'not-found' });
    expect(heading()).toBe('Reservation not found');
    expect(status()).toBe('Reservation not found');
    expect(el().querySelector('a.home')?.getAttribute('href')).toBe('/');
    expect(title()).toBe('Reservation · Nuzul');

    TestBed.resetTestingModule();
    await open();
    await load({ ok: false, failure: 'forbidden' });
    expect(heading()).toBe('Reservation not found');
  });

  it('a malformed id (400) is not found, not a retry loop', async () => {
    await open();
    await load({ ok: false, failure: 'invalid' });
    expect(heading()).toBe('Reservation not found');
    expect(el().querySelector('.retry')).toBeNull();
  });

  it('an ended session signs in again and comes back here', async () => {
    await open();
    await load({ ok: false, failure: 'unauthorized' });
    expect(auth.login).toHaveBeenCalledWith(`/reservations/${ID}`);
  });

  it('unavailable: an error and a retry that reloads and focuses the heading', async () => {
    await open();
    await load({ ok: false, failure: 'unavailable' });
    expect(status()).toContain('Your reservation cannot be shown right now');
    el().querySelector<HTMLButtonElement>('.retry button')!.click();
    await harness.fixture.whenStable();
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(status()).toBe('Loading your reservation…');
    expect(document.activeElement).toBe(el().querySelector('h1'));
    await load({ ok: true, value: detail() });
    expect(heading()).toBe('Reservation confirmed');
  });

  it('clears the hotel name from the title when the page is left', async () => {
    await open();
    await load({ ok: true, value: detail() });
    await harness.navigateByUrl('/');
    expect(title()).toBe('Nuzul · Hotels in Morocco');
  });
});
