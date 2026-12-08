import { ApplicationInitStatus, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { Subject } from 'rxjs';
import {
  CancelledReservation,
  ReservationApi,
  ReservationDetail,
  ReservationResult,
} from '../../core/api/reservation.api';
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
  readonly cancels: Subject<ReservationResult<CancelledReservation>>[] = [];
  readonly cancel = vi.fn(() => {
    const response = new Subject<ReservationResult<CancelledReservation>>();
    this.cancels.push(response);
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

// jsdom has no modal dialogs: the least of showModal/close that the page relies on (open, and the close event).
beforeAll(() => {
  const proto = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
  if (typeof proto.showModal !== 'function') {
    proto.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    proto.close = function (this: HTMLDialogElement) {
      if (this.hasAttribute('open')) {
        this.removeAttribute('open');
        this.dispatchEvent(new Event('close'));
      }
    };
  }
});

const dialog = () => el().querySelector<HTMLDialogElement>('dialog.cancel-dialog')!;
const opener = () => el().querySelector<HTMLButtonElement>('button.cancel-open');
const keepButton = () => dialog().querySelector<HTMLButtonElement>('button.keep')!;
const confirmButton = () => dialog().querySelector<HTMLButtonElement>('button.cancel-confirm')!;
const checkButton = () => el().querySelector<HTMLButtonElement>('button.check-refund');
const notice = () => el().querySelector('#cancel-notice');

async function openDialog(): Promise<void> {
  opener()!.click();
  await harness.fixture.whenStable();
}

async function answerCancel(result: ReservationResult<CancelledReservation>, index = -1): Promise<void> {
  const response = api.cancels.at(index)!;
  response.next(result);
  response.complete();
  await harness.fixture.whenStable();
}

async function cancelWith(result: ReservationResult<CancelledReservation>): Promise<void> {
  await openDialog();
  confirmButton().click();
  await harness.fixture.whenStable();
  await answerCancel(result);
}

const refundable = (freeUntil: string) => detail({ cancellation: { refundable: true, freeUntil } });
const outcome = (
  refund: CancelledReservation['refund'],
  refundMad = 3200,
): ReservationResult<CancelledReservation> => ({ ok: true, value: { id: ID, refund, refundMad } });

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
  describe('cancelling', () => {
    it('a confirmed reservation offers to cancel; the others do not', async () => {
      await open();
      await load({ ok: true, value: detail({ status: 'CANCELLED' }) });
      expect(opener()).toBeNull();
      expect(el().querySelector('.refund')).toBeNull();

      TestBed.resetTestingModule();
      await open();
      await load({ ok: true, value: detail({ status: 'HELD', holdExpiresAt: inSeconds(300) }) });
      expect(opener()).toBeNull();

      TestBed.resetTestingModule();
      await open();
      await load({ ok: true, value: detail() });
      expect(text(opener())).toBe('Cancel reservation');
      expect(dialog().open).toBe(false);
    });

    it('free on the server clock: the dialog says the total is refunded, focus on keeping', async () => {
      await open();
      await load({ ok: true, value: refundable(inSeconds(3600)) });
      await openDialog();
      expect(dialog().open).toBe(true);
      const labelledBy = dialog().getAttribute('aria-labelledby')!;
      const describedBy = dialog().getAttribute('aria-describedby')!;
      expect(text(el().querySelector(`#${labelledBy}`))).toBe('Cancel this reservation?');
      expect(text(el().querySelector(`#${describedBy}`))).toBe('Free cancellation: MAD 3,200 will be refunded.');
      expect(document.activeElement).toBe(keepButton());
      expect(text(keepButton())).toBe('Keep reservation');
      expect(text(confirmButton())).toBe('Cancel reservation');
    });

    it('in French', async () => {
      await open('fr');
      await load({ ok: true, value: refundable(inSeconds(3600)) });
      await openDialog();
      expect(text(dialog().querySelector('.policy'))).toMatch(
        /^Annulation gratuite : 3\s200\sMAD vous seront remboursés\.$/,
      );
    });

    it('free until a time already past on the server clock (client clock behind): non-refundable', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: NOW });
      await open();
      await load({
        ok: true,
        value: refundable('2026-12-06T10:30:00Z'),
        serverDate: 'Sun, 06 Dec 2026 11:00:00 GMT',
      });
      await openDialog();
      expect(text(dialog().querySelector('.policy'))).toBe(
        'This reservation is non-refundable: nothing will be refunded.',
      );
    });

    it('free until a time still ahead on the server clock (client clock ahead): free', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: NOW });
      await open();
      await load({
        ok: true,
        value: refundable('2026-12-06T09:30:00Z'),
        serverDate: 'Sun, 06 Dec 2026 09:00:00 GMT',
      });
      await openDialog();
      expect(text(dialog().querySelector('.policy'))).toBe('Free cancellation: MAD 3,200 will be refunded.');
    });

    it('the time is read when the dialog opens, not when the page loaded', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: NOW });
      await open();
      await load({ ok: true, value: refundable('2026-12-06T10:30:00Z') });
      vi.setSystemTime(NOW + 31 * 60_000);
      await openDialog();
      expect(text(dialog().querySelector('.policy'))).toContain('non-refundable');
    });

    it('not refundable: says nothing will be refunded', async () => {
      await open();
      await load({ ok: true, value: detail() });
      await openDialog();
      expect(text(dialog().querySelector('.policy'))).toBe(
        'This reservation is non-refundable: nothing will be refunded.',
      );
    });

    it('keep, or Escape, closes the dialog and returns focus to the cancel button; nothing is sent', async () => {
      await open();
      await load({ ok: true, value: detail() });
      await openDialog();
      keepButton().click();
      await harness.fixture.whenStable();
      expect(dialog().open).toBe(false);
      expect(document.activeElement).toBe(opener());

      await openDialog();
      const escape = new Event('cancel', { cancelable: true });
      dialog().dispatchEvent(escape);
      await harness.fixture.whenStable();
      expect(escape.defaultPrevented).toBe(true);
      expect(dialog().open).toBe(false);
      expect(document.activeElement).toBe(opener());
      expect(api.cancel).not.toHaveBeenCalled();
    });

    it('confirm sends one cancel, however many clicks, and stays busy; a cancelable Escape keeps it open', async () => {
      await open();
      await load({ ok: true, value: detail() });
      await openDialog();
      confirmButton().click();
      confirmButton().click();
      await harness.fixture.whenStable();
      confirmButton().click();
      expect(api.cancel).toHaveBeenCalledTimes(1);
      expect(api.cancel).toHaveBeenCalledWith(ID);
      expect(confirmButton().getAttribute('aria-busy')).toBe('true');
      expect(keepButton().disabled).toBe(true);
      const dialogStatus = () => text(dialog().querySelector('[role="status"]'));
      expect(dialogStatus()).toBe('Cancelling your reservation…');
      const escape = new Event('cancel', { cancelable: true });
      dialog().dispatchEvent(escape);
      await harness.fixture.whenStable();
      expect(escape.defaultPrevented).toBe(true);
      expect(dialog().open).toBe(true);

      await answerCancel({ ok: false, failure: 'unavailable' });
      expect(dialog().open).toBe(false);
      expect(dialogStatus()).toBe('');
    });

    it('the dialog says nothing in its status before the guest confirms', async () => {
      await open();
      await load({ ok: true, value: detail() });
      await openDialog();
      expect(text(dialog().querySelector('[role="status"]'))).toBe('');
    });

    it.each<[string, ReservationResult<CancelledReservation>]>([
      ['cancelled', { ok: true, value: { id: ID, refund: 'COMPLETED', refundMad: 3200 } }],
      ['failed', { ok: false, failure: 'unavailable' }],
    ])(
      'the browser closes the dialog mid-cancel (repeated Escape): focus on the opener; the %s answer lands',
      async (outcomeName, result) => {
        await open();
        await load({ ok: true, value: detail() });
        await openDialog();
        confirmButton().click();
        await harness.fixture.whenStable();
        // Chromium: a second Escape with no user activation is not cancelable, and the dialog closes anyway
        const escape = new Event('cancel', { cancelable: false });
        dialog().dispatchEvent(escape);
        dialog().close();
        await harness.fixture.whenStable();
        expect(dialog().open).toBe(false);
        expect(document.activeElement).toBe(opener());
        expect(api.cancel).toHaveBeenCalledTimes(1);

        await answerCancel(result);
        if (outcomeName === 'cancelled') {
          expect(heading()).toBe('This reservation was cancelled');
          expect(text(el().querySelector('.refund'))).toBe('MAD 3,200 refunded to your card.');
          expect(document.activeElement).toBe(el().querySelector('h1'));
        } else {
          expect(heading()).toBe('Reservation confirmed');
          expect(text(notice())).toContain("We couldn't cancel right now.");
          expect(document.activeElement).toBe(opener());
        }
      },
    );

    it.each<[CancelledReservation['refund'], string]>([
      ['COMPLETED', 'MAD 3,200 refunded to your card.'],
      ['PENDING', 'Your refund of MAD 3,200 is on its way.'],
      ['NONE', 'Nothing was refunded.'],
    ])('confirmed, refund %s: cancelled, says the refund, focus on the heading', async (refund, message) => {
      await open();
      await load({ ok: true, value: detail() });
      await cancelWith(outcome(refund, refund === 'NONE' ? 0 : 3200));
      expect(heading()).toBe('This reservation was cancelled');
      expect(text(el().querySelector('.refund'))).toBe(message);
      expect(status()).toBe(message);
      expect(document.activeElement).toBe(el().querySelector('h1'));
      expect(opener()).toBeNull();
      expect(el().querySelector('dialog')).toBeNull();
      expect(checkButton() !== null).toBe(refund === 'PENDING');
    });

    it('pending: checking again asks once at a time and says the refund once done', async () => {
      await open();
      await load({ ok: true, value: detail() });
      await cancelWith(outcome('PENDING'));
      checkButton()!.click();
      checkButton()!.click();
      await harness.fixture.whenStable();
      expect(api.cancel).toHaveBeenCalledTimes(2);
      expect(checkButton()!.getAttribute('aria-busy')).toBe('true');
      expect(status()).toBe('Checking your refund…');

      await answerCancel(outcome('PENDING'));
      expect(status()).toBe('Your refund of MAD 3,200 is on its way.');
      expect(checkButton()!.getAttribute('aria-busy')).toBeNull();

      checkButton()!.click();
      await harness.fixture.whenStable();
      await answerCancel(outcome('COMPLETED'));
      expect(text(el().querySelector('.refund'))).toBe('MAD 3,200 refunded to your card.');
      expect(status()).toBe('MAD 3,200 refunded to your card.');
      expect(checkButton()).toBeNull();
      expect(document.activeElement).toBe(el().querySelector('h1'));
    });

    it('pending: a check that fails says so and keeps the button', async () => {
      await open();
      await load({ ok: true, value: detail() });
      await cancelWith(outcome('PENDING'));
      checkButton()!.click();
      await harness.fixture.whenStable();
      await answerCancel({ ok: false, failure: 'unavailable' });
      expect(text(el().querySelector('#check-notice'))).toBe("We couldn't check your refund right now. Try again.");
      expect(status()).toBe("We couldn't check your refund right now. Try again.");
      expect(text(el().querySelector('.refund'))).toBe('Your refund of MAD 3,200 is on its way.');
      expect(checkButton()).not.toBeNull();
    });

    it.each(['expired', 'not-found'] as const)('%s: reads the reservation again', async (failure) => {
      await open();
      await load({ ok: true, value: detail() });
      await cancelWith({ ok: false, failure });
      expect(api.get).toHaveBeenCalledTimes(2);
      expect(status()).toBe('Loading your reservation…');
      expect(document.activeElement).toBe(el().querySelector('h1'));
      await load({ ok: true, value: detail({ status: 'CANCELLED' }) });
      expect(heading()).toBe('This reservation was cancelled');
    });

    it('an ended session signs in again, once', async () => {
      await open();
      await load({ ok: true, value: detail() });
      await cancelWith({ ok: false, failure: 'unauthorized' });
      expect(auth.login).toHaveBeenCalledTimes(1);
      expect(auth.login).toHaveBeenCalledWith(`/reservations/${ID}`);
    });

    it.each(['unavailable', 'rate-limited'] as const)(
      '%s (5xx, 409, timeout): still confirmed, says so, focus back on the cancel button',
      async (failure) => {
        await open();
        await load({ ok: true, value: detail() });
        await cancelWith({ ok: false, failure });
        const said =
          "We couldn't cancel right now. Your reservation is unchanged unless you hear otherwise; try again.";
        expect(heading()).toBe('Reservation confirmed');
        expect(dialog().open).toBe(false);
        expect(text(notice())).toBe(said);
        expect(status()).toBe(said);
        expect(opener()!.getAttribute('aria-describedby')).toBe('cancel-notice');
        expect(document.activeElement).toBe(opener());

        // A new try starts clean
        await openDialog();
        confirmButton().click();
        await harness.fixture.whenStable();
        expect(notice()).toBeNull();
        expect(api.cancel).toHaveBeenCalledTimes(2);
      },
    );

    it('ignores a late answer after moving to another reservation', async () => {
      await open();
      await load({ ok: true, value: detail() });
      await openDialog();
      confirmButton().click();
      await harness.fixture.whenStable();
      const other = '00000000-0000-4000-8000-000000000001';
      await harness.navigateByUrl(`/reservations/${other}`);
      await load({ ok: true, value: detail({ id: other }) });
      await answerCancel(outcome('COMPLETED'), 0);
      expect(heading()).toBe('Reservation confirmed');
      expect(el().querySelector('.refund')).toBeNull();
      expect(opener()).not.toBeNull();
      expect(dialog().open).toBe(false);
    });
  });
});
