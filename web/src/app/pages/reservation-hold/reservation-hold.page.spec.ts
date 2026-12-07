import { ApplicationInitStatus, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { Subject } from 'rxjs';
import {
  ConfirmedReservation,
  ReservationApi,
  ReservationDetail,
  ReservationResult,
} from '../../core/api/reservation.api';
import { AuthService } from '../../core/auth/auth.service';
import { provideI18n } from '../../core/i18n/i18n.providers';
import { LANG_STORAGE_KEY } from '../../core/i18n/language.service';
import { ReservationHoldPage } from './reservation-hold.page';

interface ConfirmCall {
  readonly id: string;
  readonly token: string;
  readonly response: Subject<ReservationResult<ConfirmedReservation>>;
}

/** Each call returns a Subject the test answers when it wants. */
class FakeReservationApi {
  readonly gets: { id: string; response: Subject<ReservationResult<ReservationDetail>> }[] = [];
  readonly confirms: ConfirmCall[] = [];
  readonly get = vi.fn((id: string) => {
    const response = new Subject<ReservationResult<ReservationDetail>>();
    this.gets.push({ id, response });
    return response;
  });
  readonly confirm = vi.fn((id: string, token: string) => {
    const response = new Subject<ReservationResult<ConfirmedReservation>>();
    this.confirms.push({ id, token, response });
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

@Component({ template: '<h1>confirmed page</h1>' })
class Blank {}

const NOW = Date.parse('2026-12-06T10:00:00Z');
const inSeconds = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

function detail(overrides: Partial<ReservationDetail> = {}): ReservationDetail {
  return {
    id: 'r-1',
    status: 'HELD',
    holdExpiresAt: inSeconds(600),
    totalMad: 3200,
    checkIn: '2026-12-27',
    checkOut: '2026-12-29',
    rooms: 2,
    cancellation: { refundable: true, freeUntil: '2026-12-25T22:30:00Z' },
    roomType: { id: 'rt-1', name: 'Double' },
    hotel: { id: 'h-1', name: 'Riad Yasmine', city: 'Fès' },
    ...overrides,
  };
}

let api: FakeReservationApi;
let auth: FakeAuthService;
let harness: RouterTestingHarness;

async function open(url = '/reservations/r-1/hold', lang: 'fr' | 'en' = 'en'): Promise<HTMLElement> {
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, lang);
  api = new FakeReservationApi();
  auth = new FakeAuthService();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'reservations/:id/hold', component: ReservationHoldPage },
        { path: 'reservations/:id', component: Blank },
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
  harness = await RouterTestingHarness.create(url);
  return el();
}

function el(): HTMLElement {
  return harness.routeNativeElement!;
}

async function stable(): Promise<void> {
  await harness.fixture.whenStable();
}

async function load(result: ReservationResult<ReservationDetail>, index = api.gets.length - 1): Promise<void> {
  api.gets[index].response.next(result);
  api.gets[index].response.complete();
  await stable();
}

async function answer(result: ReservationResult<ConfirmedReservation>): Promise<void> {
  const call = api.confirms[api.confirms.length - 1];
  call.response.next(result);
  call.response.complete();
  await stable();
}

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const plain = (s: string) => s.replace(/\s/g, ' ');
/** The value beside a summary label. */
const term = (label: string) =>
  text(Array.from(el().querySelectorAll('dt')).find((dt) => text(dt) === label)?.nextElementSibling);
const status = () => text(el().querySelector('[role="status"]'));
const announcer = () => text(el().querySelector('.countdown-announcer'));
const countdown = () => text(el().querySelector('.countdown-time'));
const cardInput = () => el().querySelector<HTMLInputElement>('#card-number')!;
const confirmButton = () => el().querySelector<HTMLButtonElement>('button.confirm')!;
const form = () => el().querySelector('form.payment-form');
const stateHeading = () => el().querySelector<HTMLElement>('#state-heading');
const url = () => decodeURIComponent(TestBed.inject(Router).url);
const CONFIRMED: ConfirmedReservation = { id: 'r-1', status: 'CONFIRMED', totalMad: 3200 };

async function type(value: string): Promise<void> {
  cardInput().value = value;
  cardInput().dispatchEvent(new Event('input'));
  await stable();
}

async function submit(): Promise<void> {
  confirmButton().click();
  await stable();
}

describe('ReservationHoldPage', () => {
  afterEach(() => vi.useRealTimers());

  describe('loading', () => {
    it('loads the reservation of the URL and says so while it loads', async () => {
      await open();
      expect(api.get).toHaveBeenCalledWith('r-1');
      expect(status()).toBe('Loading your reservation…');
      expect(el().querySelector('h1')?.textContent).toContain('Complete your booking');
      expect(el().querySelector('.hold-skeleton')).not.toBeNull();
      expect(form()).toBeNull();
    });

    it('shows the summary with the policy in words, the countdown and the demo form', async () => {
      await open();
      await load({ ok: true, value: detail() });
      const summary = text(el().querySelector('app-reservation-summary'));
      expect(summary).toContain('Riad Yasmine');
      expect(summary).toContain('Fès');
      expect(summary).toContain('Double');
      expect(plain(summary)).toContain('2 nights, 27 – 29 Dec');
      expect(term('Number of rooms')).toBe('2');
      expect(plain(summary)).toContain('MAD 3,200');
      expect(plain(summary)).toContain('Free cancellation until 25 December 2026 at 22:30 (Morocco time)');
      expect(countdown()).toMatch(/^(10:00|09:5\d)$/);
      expect(text(el().querySelector('.demo'))).toContain('Test payment — no real card is charged.');
      expect(status()).toBe('');
      expect(el().querySelector('.hold-skeleton')).toBeNull();
    });

    it('says a non-refundable stay in words, in French too', async () => {
      await open('/reservations/r-1/hold', 'fr');
      await load({ ok: true, value: detail({ cancellation: { refundable: false, freeUntil: null } }) });
      const summary = text(el().querySelector('app-reservation-summary'));
      expect(summary).toContain('Non remboursable');
      expect(plain(summary)).toContain('3 200 MAD');
      expect(el().querySelector('h1')?.textContent).toContain('Finalisez votre réservation');
    });

    it('says free cancellation when refundable without a limit', async () => {
      await open();
      await load({ ok: true, value: detail({ cancellation: { refundable: true, freeUntil: null } }) });
      expect(text(el().querySelector('.policy dd'))).toBe('Free cancellation');
    });

    it('goes on to the confirmation page for a reservation already confirmed, replacing the hold URL', async () => {
      await open();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
      await load({ ok: true, value: detail({ status: 'CONFIRMED' }) });
      expect(navigate).toHaveBeenCalledWith(['/reservations', 'r-1'], { replaceUrl: true });
      await stable();
      expect(url()).toBe('/reservations/r-1');
    });

    it('shows the cancelled state for a cancelled reservation, with a link to the hotel', async () => {
      await open();
      await load({ ok: true, value: detail({ status: 'CANCELLED' }) });
      expect(stateHeading()?.textContent).toContain('This reservation was cancelled');
      expect(status()).toContain('This reservation was cancelled.');
      expect(el().querySelector('a.to-hotel')?.getAttribute('href')).toContain('/hotels/h-1');
      expect(form()).toBeNull();
    });

    it('shows not found for an unknown (or someone else’s) reservation', async () => {
      await open();
      await load({ ok: false, failure: 'not-found' });
      expect(stateHeading()?.textContent).toContain('Reservation not found');
      expect(status()).toContain('This reservation does not exist');
      expect(el().querySelector('a[href="/"]')).not.toBeNull();
    });

    it('treats a forbidden reservation as not found', async () => {
      await open();
      await load({ ok: false, failure: 'forbidden' });
      expect(stateHeading()?.textContent).toContain('Reservation not found');
    });

    it('treats a malformed id (400) as not found, not as a retry loop', async () => {
      await open('/reservations/not-a-uuid/hold');
      await load({ ok: false, failure: 'invalid' });
      expect(stateHeading()?.textContent).toContain('Reservation not found');
      expect(el().querySelector('.retry')).toBeNull();
    });

    it('names the hotel in the tab title, and clears it when the page is left', async () => {
      await open();
      await load({ ok: true, value: detail() });
      expect(TestBed.inject(Title).getTitle()).toBe('Complete your booking, Riad Yasmine · Nuzul');
      await harness.navigateByUrl('/');
      expect(TestBed.inject(Title).getTitle()).toBe('Nuzul · Hotels in Morocco');
    });

    it('signs in again when the session ended, and comes back here', async () => {
      await open();
      await load({ ok: false, failure: 'unauthorized' });
      expect(auth.login).toHaveBeenCalledWith('/reservations/r-1/hold');
    });

    it('offers a retry when the reservation cannot be loaded, and focuses the heading on retry', async () => {
      await open();
      await load({ ok: false, failure: 'unavailable' });
      expect(status()).toContain('Your reservation cannot be shown right now');
      el().querySelector<HTMLButtonElement>('.retry button')!.click();
      await stable();
      expect(api.get).toHaveBeenCalledTimes(2);
      expect(status()).toBe('Loading your reservation…');
      expect(document.activeElement).toBe(el().querySelector('h1'));
      await load({ ok: true, value: detail() });
      expect(form()).not.toBeNull();
    });
  });

  describe('expiry', () => {
    it('shows the expired state at once for a HELD reservation already past its end, with one link back', async () => {
      await open();
      await load({ ok: true, value: detail({ holdExpiresAt: inSeconds(-5) }) });
      expect(form()).toBeNull();
      expect(stateHeading()?.textContent).toContain('Your hold expired');
      expect(status()).toBe('Your hold expired, check availability again.');
      const link = el().querySelector<HTMLAnchorElement>('a.check-again')!;
      expect(text(link)).toBe('Check availability again');
      expect(decodeURIComponent(link.getAttribute('href')!)).toBe(
        '/hotels/h-1?checkIn=2026-12-27&checkOut=2026-12-29&guests=2&rooms=2',
      );
    });

    it('shows the expired state for an EXPIRED reservation', async () => {
      await open();
      await load({ ok: true, value: detail({ status: 'EXPIRED' }) });
      expect(stateHeading()?.textContent).toContain('Your hold expired');
    });

    it('corrects the countdown for a client clock behind the server (Date header)', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: NOW });
      await open();
      // The server says 10:03 when the client says 10:00: a hold ending at 10:10 server time has 7 minutes left
      await load({
        ok: true,
        value: detail({ holdExpiresAt: '2026-12-06T10:10:00Z' }),
        serverDate: 'Sun, 06 Dec 2026 10:03:00 GMT',
      });
      expect(countdown()).toBe('07:00');
    });

    it('corrects the countdown for a client clock ahead of the server, and sees a hold over that it calls live', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: NOW });
      await open();
      await load({
        ok: true,
        value: detail({ holdExpiresAt: '2026-12-06T10:10:00Z' }),
        serverDate: 'Sun, 06 Dec 2026 09:58:00 GMT',
      });
      expect(countdown()).toBe('12:00');

      TestBed.resetTestingModule();
      await open();
      await load({
        ok: true,
        value: detail({ holdExpiresAt: '2026-12-06T10:05:00Z' }),
        serverDate: 'Sun, 06 Dec 2026 10:06:00 GMT',
      });
      expect(stateHeading()?.textContent).toContain('Your hold expired');
    });

    it('trusts the client clock when the Date header is unreadable', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: NOW });
      await open();
      await load({ ok: true, value: detail({ holdExpiresAt: '2026-12-06T10:10:00Z' }), serverDate: 'garbage' });
      expect(countdown()).toBe('10:00');
    });

    it('ticks, announces whole minutes in a separate live region, and swaps the form for the expired state at 0', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: NOW });
      await open();
      await load({ ok: true, value: detail({ holdExpiresAt: '2026-12-06T10:01:05Z' }) });
      expect(countdown()).toBe('01:05');
      // The visible timer is not a live region; the announcer is, and says nothing at the start
      const timer = el().querySelector('.countdown-time')!;
      expect(timer.closest('[aria-live]')).toBeNull();
      expect(el().querySelector('.countdown-announcer')?.getAttribute('aria-live')).toBe('polite');
      expect(announcer()).toBe('');

      vi.advanceTimersByTime(1000);
      await stable();
      expect(countdown()).toBe('01:04');
      vi.advanceTimersByTime(4000);
      await stable();
      expect(countdown()).toBe('01:00');
      expect(announcer()).toBe('1 minute left');
      vi.advanceTimersByTime(30_000);
      await stable();
      expect(announcer()).toBe('30 seconds left');

      vi.advanceTimersByTime(30_000);
      await stable();
      expect(form()).toBeNull();
      expect(stateHeading()?.textContent).toContain('Your hold expired');
      expect(status()).toBe('Your hold expired, check availability again.');
      expect(vi.getTimerCount()).toBe(0);
    });

    it('when the countdown ends the hold with focus in the form, moves focus to the heading and still announces it', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: NOW });
      await open();
      await load({ ok: true, value: detail({ holdExpiresAt: '2026-12-06T10:00:02Z' }) });
      cardInput().focus();
      vi.advanceTimersByTime(2000);
      await stable();
      expect(stateHeading()).not.toBeNull();
      expect(document.activeElement).toBe(stateHeading());
      expect(status()).toBe('Your hold expired, check availability again.');
    });

    it('leaves focus alone when the countdown ends while focus is elsewhere', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: NOW });
      await open();
      await load({ ok: true, value: detail({ holdExpiresAt: '2026-12-06T10:00:02Z' }) });
      (document.activeElement as HTMLElement | null)?.blur();
      vi.advanceTimersByTime(2000);
      await stable();
      expect(stateHeading()).not.toBeNull();
      expect(document.activeElement).not.toBe(stateHeading());
    });

    it('stops the countdown when the page is left', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: NOW });
      await open();
      await load({ ok: true, value: detail() });
      expect(vi.getTimerCount()).toBe(1);
      await harness.navigateByUrl('/');
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('demo card form', () => {
    beforeEach(async () => {
      await open();
      await load({ ok: true, value: detail() });
    });

    it('lists the test cards and fills the input from them', async () => {
      const cards = el().querySelectorAll('.test-cards li');
      expect(cards).toHaveLength(2);
      expect(text(cards[0])).toContain('4242 4242 4242 4242');
      expect(text(cards[0])).toContain('approved');
      expect(text(cards[1])).toContain('4000 0000 0000 0002');
      expect(text(cards[1])).toContain('declined');
      const use = cards[1].querySelector<HTMLButtonElement>('button')!;
      expect(use.getAttribute('aria-label')).toBe('Use card 4000 0000 0000 0002 (declined)');
      use.click();
      await stable();
      expect(cardInput().value).toBe('4000 0000 0000 0002');
    });

    it('keeps browsers from autofilling real cards and labels the input', () => {
      expect(cardInput().getAttribute('autocomplete')).toBe('off');
      expect(cardInput().getAttribute('inputmode')).toBe('numeric');
      expect(el().querySelector('label[for="card-number"]')?.textContent).toContain('Test card number');
      expect(cardInput().getAttribute('aria-describedby')).toBe('card-help');
      expect(el().querySelectorAll('input')).toHaveLength(1);
    });

    it('refuses any number but a test card, without a request, and says why next to the input', async () => {
      await type('4111 1111 1111 1111');
      await submit();
      expect(api.confirm).not.toHaveBeenCalled();
      expect(text(el().querySelector('#card-error'))).toBe('Use one of the test cards.');
      expect(cardInput().getAttribute('aria-invalid')).toBe('true');
      expect(cardInput().getAttribute('aria-describedby')).toBe('card-help card-error');
      expect(document.activeElement).toBe(cardInput());
      await type('4242');
      expect(el().querySelector('#card-error')).toBeNull();
      expect(cardInput().getAttribute('aria-invalid')).toBeNull();
    });

    it('sends a token made here from the last four digits, never the card number', async () => {
      await type('4242 4242 4242 4242');
      await submit();
      expect(api.confirm).toHaveBeenCalledTimes(1);
      const [id, token] = api.confirm.mock.calls[0];
      expect(id).toBe('r-1');
      expect(token).toBe('tok_demo_4242');
      expect(token).not.toContain('4242424242424242');
    });

    it('sends one confirm for a double click, and marks the button busy', async () => {
      await type('4242 4242 4242 4242');
      confirmButton().click();
      confirmButton().click();
      await stable();
      confirmButton().click();
      await stable();
      expect(api.confirm).toHaveBeenCalledTimes(1);
      expect(confirmButton().getAttribute('aria-busy')).toBe('true');
      expect(confirmButton().disabled).toBe(false);
    });

    it('on success goes to the confirmation page, replacing the hold page in history', async () => {
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
      await type('4242 4242 4242 4242');
      await submit();
      await answer({ ok: true, value: CONFIRMED });
      expect(navigate).toHaveBeenCalledWith(['/reservations', 'r-1'], { replaceUrl: true });
      await stable();
      expect(url()).toBe('/reservations/r-1');
    });

    it('a declined card keeps the form, says so once, and another card then succeeds', async () => {
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
      el().querySelectorAll<HTMLButtonElement>('.test-cards button')[1].click();
      await stable();
      await submit();
      expect(api.confirms[0].token).toBe('tok_demo_0002');
      await answer({ ok: false, failure: 'payment-failed' });
      expect(form()).not.toBeNull();
      expect(status()).toBe('Your card was declined, try another test card.');
      expect(text(el().querySelector('#confirm-notice'))).toBe('Your card was declined, try another test card.');
      expect(el().querySelector('#confirm-notice')?.getAttribute('role')).toBeNull();
      expect(el().querySelectorAll('[role="alert"]')).toHaveLength(0);
      expect(el().querySelectorAll('[aria-live], [role="status"]')).toHaveLength(2);
      expect(confirmButton().getAttribute('aria-describedby')).toBe('confirm-notice');
      expect(confirmButton().getAttribute('aria-busy')).toBeNull();

      el().querySelectorAll<HTMLButtonElement>('.test-cards button')[0].click();
      await stable();
      await submit();
      expect(status()).toBe('');
      expect(api.confirms[1].token).toBe('tok_demo_4242');
      await answer({ ok: true, value: CONFIRMED });
      expect(navigate).toHaveBeenCalledWith(['/reservations', 'r-1'], { replaceUrl: true });
    });

    it('a 410 swaps the form for the expired state and moves focus to its heading', async () => {
      await type('4242 4242 4242 4242');
      await submit();
      await answer({ ok: false, failure: 'expired' });
      expect(form()).toBeNull();
      expect(stateHeading()?.textContent).toContain('Your hold expired');
      expect(document.activeElement).toBe(stateHeading());
      // Said once: by the focused heading, not also by the live region
      expect(status()).toBe('');
      expect(el().querySelector('a.check-again')).not.toBeNull();
    });

    it('a 409 shows the cancelled state with a link to the hotel, focused', async () => {
      await type('4242 4242 4242 4242');
      await submit();
      await answer({ ok: false, failure: 'cancelled' });
      expect(stateHeading()?.textContent).toContain('This reservation was cancelled');
      expect(document.activeElement).toBe(stateHeading());
      expect(el().querySelector('a.to-hotel')?.getAttribute('href')).toContain('/hotels/h-1');
    });

    it('ignores a late answer for a hold the guest has left for another one', async () => {
      await type('4242 4242 4242 4242');
      await submit();
      await harness.navigateByUrl('/reservations/r-2/hold');
      await load({ ok: true, value: detail({ id: 'r-2' }) });
      await answer({ ok: false, failure: 'expired' });
      expect(form()).not.toBeNull();
      expect(stateHeading()).toBeNull();
      expect(url()).toBe('/reservations/r-2/hold');
    });

    it('a 404 shows not found, focused', async () => {
      await type('4242 4242 4242 4242');
      await submit();
      await answer({ ok: false, failure: 'not-found' });
      expect(stateHeading()?.textContent).toContain('Reservation not found');
      expect(document.activeElement).toBe(stateHeading());
    });

    it('unavailable says try again and lets the guest retry with the same card', async () => {
      await type('4242 4242 4242 4242');
      await submit();
      await answer({ ok: false, failure: 'unavailable' });
      expect(status()).toBe('The reservation could not be confirmed right now. Try again.');
      expect(form()).not.toBeNull();
      await submit();
      expect(api.confirm).toHaveBeenCalledTimes(2);
      expect(api.confirms[1].token).toBe('tok_demo_4242');
    });

    it('a refused confirm (e.g. 400) says try again and keeps the form', async () => {
      await type('4242 4242 4242 4242');
      await submit();
      await answer({ ok: false, failure: 'invalid' });
      expect(status()).toBe('The reservation could not be confirmed right now. Try again.');
      expect(form()).not.toBeNull();
    });

    it('an ended session signs in again and comes back to the hold page', async () => {
      await type('4242 4242 4242 4242');
      await submit();
      await answer({ ok: false, failure: 'unauthorized' });
      expect(auth.login).toHaveBeenCalledWith('/reservations/r-1/hold');
    });

    it('in French: the demo label and the decline message', async () => {
      TestBed.resetTestingModule();
      await open('/reservations/r-1/hold', 'fr');
      await load({ ok: true, value: detail() });
      expect(text(el().querySelector('.demo'))).toContain('Paiement de test : aucune vraie carte n’est débitée.');
      await type('4000 0000 0000 0002');
      await submit();
      await answer({ ok: false, failure: 'payment-failed' });
      expect(status()).toBe('Votre carte a été refusée, essayez une autre carte de test.');
    });
  });

  describe('a confirm with no answer around the end of the hold (the payment may have gone through)', () => {
    beforeEach(async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: NOW });
      await open();
      await load({ ok: true, value: detail({ holdExpiresAt: '2026-12-06T10:00:03Z' }) });
      await type('4242 4242 4242 4242');
    });

    async function unansweredAfterTheEnd(): Promise<void> {
      confirmButton().focus(); // a real click focuses the button; jsdom's click() does not
      await submit();
      vi.advanceTimersByTime(5000);
      await stable();
      await answer({ ok: false, failure: 'unavailable' });
    }

    it('reads the reservation again under a neutral status, never "expired", then goes on when it was confirmed', async () => {
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
      await unansweredAfterTheEnd();
      expect(api.get).toHaveBeenCalledTimes(2);
      expect(status()).toBe('Checking your reservation…');
      expect(form()).toBeNull();
      expect(stateHeading()).toBeNull();
      expect(el().querySelector('.hold-skeleton')).not.toBeNull();
      expect(document.activeElement).toBe(el().querySelector('h1'));
      await load({ ok: true, value: detail({ status: 'CONFIRMED', holdExpiresAt: '2026-12-06T10:00:03Z' }) });
      expect(navigate).toHaveBeenCalledWith(['/reservations', 'r-1'], { replaceUrl: true });
    });

    it('shows expired when the server still has the hold past its end', async () => {
      await unansweredAfterTheEnd();
      await load({ ok: true, value: detail({ holdExpiresAt: '2026-12-06T10:00:03Z' }) });
      expect(stateHeading()?.textContent).toContain('Your hold expired');
      expect(status()).toBe('Your hold expired, check availability again.');
    });

    it('shows an error with a retry, not "expired", when that read fails', async () => {
      await unansweredAfterTheEnd();
      await load({ ok: false, failure: 'unavailable' });
      expect(stateHeading()).toBeNull();
      expect(status()).toContain('Your reservation cannot be shown right now');
      el().querySelector<HTMLButtonElement>('.retry button')!.click();
      await stable();
      expect(api.get).toHaveBeenCalledTimes(3);
      await load({ ok: true, value: detail({ status: 'CONFIRMED' }) });
      expect(url()).toBe('/reservations/r-1');
    });

    it('also reads it again when the countdown ends after an unanswered confirm', async () => {
      await submit();
      await answer({ ok: false, failure: 'unavailable' });
      expect(status()).toBe('The reservation could not be confirmed right now. Try again.');
      expect(api.get).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(3000);
      await stable();
      expect(api.get).toHaveBeenCalledTimes(2);
      expect(status()).toBe('Checking your reservation…');
      expect(stateHeading()).toBeNull();
    });

    it('a declined card at the end is a known answer: expired, no second read', async () => {
      await submit();
      vi.advanceTimersByTime(5000);
      await stable();
      await answer({ ok: false, failure: 'payment-failed' });
      expect(api.get).toHaveBeenCalledTimes(1);
      expect(stateHeading()?.textContent).toContain('Your hold expired');
    });
  });

  it('does not show the expired state while a confirm sent in time is still on its way', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: NOW });
    await open();
    await load({ ok: true, value: detail({ holdExpiresAt: '2026-12-06T10:00:03Z' }) });
    await type('4242 4242 4242 4242');
    await submit();
    vi.advanceTimersByTime(5000);
    await stable();
    expect(form()).not.toBeNull();
    await answer({ ok: false, failure: 'expired' });
    expect(stateHeading()?.textContent).toContain('Your hold expired');
  });
});
