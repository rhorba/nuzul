import { ApplicationInitStatus, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { Subject } from 'rxjs';
import {
  ReservationApi,
  ReservationListItem,
  ReservationListPage,
  ReservationResult,
  ReservationScope,
} from '../../core/api/reservation.api';
import { AuthService } from '../../core/auth/auth.service';
import { provideI18n } from '../../core/i18n/i18n.providers';
import { LANG_STORAGE_KEY } from '../../core/i18n/language.service';
import { MyReservationsPage } from './my-reservations.page';

interface ListCall {
  readonly scope: ReservationScope;
  readonly page: number;
  readonly response: Subject<ReservationResult<ReservationListPage>>;
}

/** Each call returns a Subject the test answers when it wants. */
class FakeReservationApi {
  readonly calls: ListCall[] = [];
  readonly list = vi.fn((scope: ReservationScope, page: number) => {
    const response = new Subject<ReservationResult<ReservationListPage>>();
    this.calls.push({ scope, page, response });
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

@Component({ template: '<h1>other page</h1>' })
class Blank {}

const inSeconds = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

function item(overrides: Partial<ReservationListItem> = {}): ReservationListItem {
  return {
    id: 'r-1',
    status: 'CONFIRMED',
    checkIn: '2026-12-27',
    checkOut: '2026-12-29',
    rooms: 2,
    totalMad: 3200,
    holdExpiresAt: '2026-12-06T09:50:00Z',
    hotel: { id: 'h-1', name: 'Riad Yasmine', city: 'Fès' },
    roomType: { id: 'rt-1', name: 'Double' },
    ...overrides,
  };
}

function page(items: ReservationListItem[], hasMore = false, number = 0): ReservationListPage {
  return { items, page: number, hasMore };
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
        { path: 'reservations', component: MyReservationsPage },
        { path: 'reservations/:id/hold', component: Blank },
        { path: 'reservations/:id', component: Blank },
        { path: '', component: Blank },
      ]),
      ...provideI18n(),
      providePrimeNG(),
      { provide: ReservationApi, useValue: api },
      { provide: AuthService, useValue: auth },
    ],
  });
  await TestBed.inject(ApplicationInitStatus).donePromise;
  harness = await RouterTestingHarness.create('/reservations');
  return el();
}

function el(): HTMLElement {
  return harness.routeNativeElement!;
}

async function stable(): Promise<void> {
  await harness.fixture.whenStable();
}

/** The latest call for that scope. */
function lastCall(scope: ReservationScope): ListCall {
  return api.calls.filter((call) => call.scope === scope).at(-1)!;
}

async function answer(scope: ReservationScope, result: ReservationResult<ReservationListPage>): Promise<void> {
  const call = lastCall(scope);
  call.response.next(result);
  call.response.complete();
  await stable();
}

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const plain = (s: string) => s.replace(/\s/g, ' ');
const section = (scope: ReservationScope) => el().querySelector<HTMLElement>(`section.${scope}`)!;
const status = (scope: ReservationScope) => text(section(scope).querySelector('[role="status"]'));
const cards = (scope: ReservationScope) => Array.from(section(scope).querySelectorAll('ul.reservation-list > li'));
const card = (scope: ReservationScope, index = 0) => cards(scope)[index];
const moreButton = (scope: ReservationScope) => section(scope).querySelector<HTMLButtonElement>('.load-more button');

describe('MyReservationsPage', () => {
  describe('loading', () => {
    it('loads page 0 of both sections, each headed and saying it is loading', async () => {
      await open();
      expect(api.list).toHaveBeenCalledTimes(2);
      expect(api.list).toHaveBeenCalledWith('upcoming', 0);
      expect(api.list).toHaveBeenCalledWith('past', 0);
      expect(text(el().querySelector('h1'))).toBe('My reservations');
      expect(text(section('upcoming').querySelector('h2'))).toBe('Upcoming');
      expect(text(section('past').querySelector('h2'))).toBe('Past & cancelled');
      expect(status('upcoming')).toBe('Loading your upcoming stays…');
      expect(status('past')).toBe('Loading your past reservations…');
      expect(section('upcoming').querySelector('.skeleton-list')?.getAttribute('aria-hidden')).toBe('true');
      expect(section('upcoming').getAttribute('aria-labelledby')).toBe('upcoming-heading');
    });

    it('settles each section on its own', async () => {
      await open();
      await answer('upcoming', { ok: true, value: page([item()]) });
      expect(cards('upcoming')).toHaveLength(1);
      expect(status('past')).toBe('Loading your past reservations…');
      expect(section('past').querySelector('.skeleton-list')).not.toBeNull();
    });
  });

  describe('empty', () => {
    it('says there is no upcoming stay and links to the search home', async () => {
      await open();
      await answer('upcoming', { ok: true, value: page([]) });
      expect(text(section('upcoming').querySelector('.empty p'))).toBe('No upcoming stays');
      const link = section('upcoming').querySelector<HTMLAnchorElement>('.empty a')!;
      expect(text(link)).toBe('Find a stay');
      expect(link.getAttribute('href')).toBe('/');
      expect(status('upcoming')).toBe('No upcoming stays');
      expect(section('upcoming').querySelector('ul.reservation-list')).toBeNull();
    });

    it('says nothing is in the past yet', async () => {
      await open();
      await answer('past', { ok: true, value: page([]) });
      expect(text(section('past').querySelector('.empty p'))).toBe('Nothing here yet');
      expect(section('past').querySelector('.empty a')).toBeNull();
      expect(status('past')).toBe('Nothing here yet');
    });

    it('says it in French too', async () => {
      await open('fr');
      await answer('upcoming', { ok: true, value: page([]) });
      await answer('past', { ok: true, value: page([]) });
      expect(text(section('upcoming').querySelector('h2'))).toBe('À venir');
      expect(text(section('upcoming').querySelector('.empty p'))).toBe('Aucun séjour à venir');
      expect(text(section('past').querySelector('.empty p'))).toBe('Rien ici pour l’instant');
    });
  });

  describe('error', () => {
    it('says the section cannot be shown and offers a retry, the other section unaffected', async () => {
      await open();
      await answer('upcoming', { ok: false, failure: 'unavailable' });
      await answer('past', { ok: true, value: page([item({ status: 'CANCELLED' })]) });
      const notice = section('upcoming').querySelector('.notice');
      expect(text(notice)).toBe('These reservations cannot be shown right now. Try again in a moment.');
      // The live status says it once: the visible notice is no alert
      expect(notice?.getAttribute('role')).toBeNull();
      expect(status('upcoming')).toBe('These reservations cannot be shown right now. Try again in a moment.');
      expect(cards('past')).toHaveLength(1);
    });

    it('retries page 0 of that section only, then focuses its heading', async () => {
      await open();
      await answer('past', { ok: false, failure: 'unavailable' });
      const retry = section('past').querySelector<HTMLButtonElement>('.retry button')!;
      expect(text(retry)).toBe('Try again');
      retry.click();
      await stable();
      expect(api.list).toHaveBeenCalledTimes(3);
      expect(lastCall('past').page).toBe(0);
      expect(status('past')).toBe('Loading your past reservations…');
      expect(document.activeElement).toBe(section('past').querySelector('h2'));
      await answer('past', { ok: true, value: page([item()]) });
      expect(cards('past')).toHaveLength(1);
    });

    it.each(['forbidden', 'invalid'] as const)('treats %s as a section that cannot be shown', async (failure) => {
      await open();
      await answer('upcoming', { ok: false, failure });
      expect(section('upcoming').querySelector('.notice')).not.toBeNull();
      expect(auth.login).not.toHaveBeenCalled();
    });
  });

  describe('signed out meanwhile', () => {
    it('signs in again, once, and comes back to /reservations', async () => {
      await open();
      await answer('upcoming', { ok: false, failure: 'unauthorized' });
      await answer('past', { ok: false, failure: 'unauthorized' });
      expect(auth.login).toHaveBeenCalledTimes(1);
      expect(auth.login).toHaveBeenCalledWith('/reservations');
    });
  });

  describe('cards', () => {
    it('shows hotel and city, room type, dates, rooms, total, status and a link to the reservation', async () => {
      await open();
      await answer('upcoming', { ok: true, value: page([item()]) });
      const c = card('upcoming');
      expect(text(c.querySelector('h3'))).toBe('Riad Yasmine · Fès');
      expect(text(c.querySelector('.room'))).toBe('Double · 2 rooms');
      expect(plain(text(c.querySelector('.dates')))).toBe('2 nights, 27 – 29 Dec');
      expect(plain(text(c.querySelector('.total')))).toBe('MAD 3,200');
      expect(text(c.querySelector('.status-tag'))).toBe('Confirmed');
      const details = c.querySelector<HTMLAnchorElement>('a.details')!;
      expect(text(details)).toBe('View reservation');
      expect(details.getAttribute('href')).toBe('/reservations/r-1');
      expect(details.getAttribute('aria-describedby')).toBe(c.querySelector('h3')?.id);
      expect(c.querySelector('a.pay')).toBeNull();
      expect(status('upcoming')).toBe('1 reservation');
    });

    it('says one room and counts several reservations', async () => {
      await open();
      await answer('upcoming', { ok: true, value: page([item({ rooms: 1 }), item({ id: 'r-2' })]) });
      expect(text(card('upcoming').querySelector('.room'))).toBe('Double · 1 room');
      expect(status('upcoming')).toBe('2 reservations');
    });

    it('names each status in words, a confirmed past stay as completed', async () => {
      await open();
      await answer('past', {
        ok: true,
        value: page([
          item({ id: 'a' }),
          item({ id: 'b', status: 'CANCELLED' }),
          item({ id: 'c', status: 'EXPIRED', holdExpiresAt: null }),
          item({ id: 'd', status: 'HELD', holdExpiresAt: inSeconds(-60) }),
        ]),
      });
      expect(cards('past').map((c) => text(c.querySelector('.status-tag')))).toEqual([
        'Stay completed',
        'Cancelled',
        'Expired',
        'Expired',
      ]);
      // Not colour alone: each tag has its own icon and class beside the words
      expect(card('past', 1).querySelector('.status-tag')?.classList).toContain('status-cancelled');
      expect(card('past', 1).querySelector('.status-tag i')?.getAttribute('aria-hidden')).toBe('true');
    });

    it('formats in French', async () => {
      await open('fr');
      await answer('upcoming', { ok: true, value: page([item({ status: 'HELD', holdExpiresAt: inSeconds(530) })]) });
      const c = card('upcoming');
      expect(plain(text(c.querySelector('.total')))).toBe('3 200 MAD');
      expect(text(c.querySelector('.status-tag'))).toBe('En attente de paiement');
      expect(text(c.querySelector('a.pay'))).toBe('Continuer vers le paiement');
      expect(text(c.querySelector('.time-left'))).toBe('Plus que 9 minutes');
    });
  });

  describe('holds', () => {
    it('offers payment for a live hold, with the minutes left', async () => {
      await open();
      await answer('upcoming', { ok: true, value: page([item({ status: 'HELD', holdExpiresAt: inSeconds(530) })]) });
      const c = card('upcoming');
      expect(text(c.querySelector('.status-tag'))).toBe('Awaiting payment');
      const pay = c.querySelector<HTMLAnchorElement>('a.pay')!;
      expect(text(pay)).toBe('Continue to payment');
      expect(pay.getAttribute('href')).toBe('/reservations/r-1/hold');
      // Two live holds would share the link text: the card heading tells them apart
      expect(pay.getAttribute('aria-describedby')).toBe(c.querySelector('h3')?.id);
      expect(text(c.querySelector('.time-left'))).toBe('9 minutes left');
    });

    it('says one minute left in the last minute', async () => {
      await open();
      await answer('upcoming', { ok: true, value: page([item({ status: 'HELD', holdExpiresAt: inSeconds(45) })]) });
      expect(text(card('upcoming').querySelector('.time-left'))).toBe('1 minute left');
    });

    it('never offers payment for a hold past its end, even when still listed as upcoming', async () => {
      await open();
      await answer('upcoming', { ok: true, value: page([item({ status: 'HELD', holdExpiresAt: inSeconds(-1) })]) });
      expect(text(card('upcoming').querySelector('.status-tag'))).toBe('Expired');
      expect(card('upcoming').querySelector('a.pay')).toBeNull();
    });

    it('reads the hold end on the server clock (the Date header)', async () => {
      await open();
      const serverAhead = new Date(Date.now() + 600_000).toUTCString();
      await answer('upcoming', {
        ok: true,
        value: page([item({ status: 'HELD', holdExpiresAt: inSeconds(300) })]),
        serverDate: serverAhead,
      });
      expect(text(card('upcoming').querySelector('.status-tag'))).toBe('Expired');
      expect(card('upcoming').querySelector('a.pay')).toBeNull();
    });
  });

  describe('load more', () => {
    async function withMore(): Promise<void> {
      await open();
      await answer('upcoming', { ok: true, value: page([item({ id: 'r-1' }), item({ id: 'r-2' })], true) });
    }

    it('is offered only when there is more', async () => {
      await open();
      await answer('upcoming', { ok: true, value: page([item()]) });
      expect(moreButton('upcoming')).toBeNull();
      await answer('past', { ok: true, value: page([item()], true) });
      expect(text(moreButton('past'))).toBe('Show more past reservations');
      expect(status('past')).toBe('1 reservation shown, more available');
    });

    it('asks for the next page, disabled while it loads, then appends it without repeats and focuses the first new card', async () => {
      await withMore();
      expect(text(moreButton('upcoming'))).toBe('Show more upcoming stays');
      moreButton('upcoming')!.click();
      await stable();
      expect(api.list).toHaveBeenLastCalledWith('upcoming', 1);
      expect(moreButton('upcoming')!.disabled).toBe(true);
      expect(status('upcoming')).toBe('Loading more reservations…');
      // A second click while loading asks nothing more
      moreButton('upcoming')!.click();
      await stable();
      expect(api.list).toHaveBeenCalledTimes(3);

      await answer('upcoming', { ok: true, value: page([item({ id: 'r-2' }), item({ id: 'r-3' })], true, 1) });
      expect(cards('upcoming').map((c) => c.querySelector('a.details')?.getAttribute('href'))).toEqual([
        '/reservations/r-1',
        '/reservations/r-2',
        '/reservations/r-3',
      ]);
      expect(document.activeElement).toBe(card('upcoming', 2));
      expect(card('upcoming', 2).getAttribute('tabindex')).toBe('-1');
      expect(moreButton('upcoming')!.disabled).toBe(false);
      expect(status('upcoming')).toBe('3 reservations shown, more available');

      moreButton('upcoming')!.click();
      await stable();
      expect(api.list).toHaveBeenLastCalledWith('upcoming', 2);
      await answer('upcoming', { ok: true, value: page([item({ id: 'r-4' })], false, 2) });
      expect(cards('upcoming')).toHaveLength(4);
      expect(moreButton('upcoming')).toBeNull();
      expect(status('upcoming')).toBe('4 reservations');
    });

    it('keeps the cards on a failure, says so and retries the same page', async () => {
      await withMore();
      moreButton('upcoming')!.click();
      await stable();
      await answer('upcoming', { ok: false, failure: 'unavailable' });
      expect(cards('upcoming')).toHaveLength(2);
      const notice = section('upcoming').querySelector('.more-error');
      expect(text(notice)).toBe('The next reservations could not be loaded.');
      expect(notice?.getAttribute('role')).toBeNull();
      expect(status('upcoming')).toBe('The next reservations could not be loaded.');
      expect(text(moreButton('upcoming'))).toBe('Try again');
      expect(document.activeElement).toBe(moreButton('upcoming'));

      moreButton('upcoming')!.click();
      await stable();
      expect(api.list).toHaveBeenLastCalledWith('upcoming', 1);
      expect(section('upcoming').querySelector('.more-error')).toBeNull();
      await answer('upcoming', { ok: true, value: page([item({ id: 'r-3' })], false, 1) });
      expect(cards('upcoming')).toHaveLength(3);
      expect(document.activeElement).toBe(card('upcoming', 2));
    });

    it('a 401 on the next page signs in again', async () => {
      await withMore();
      moreButton('upcoming')!.click();
      await stable();
      expect(moreButton('upcoming')!.disabled).toBe(true);
      await answer('upcoming', { ok: false, failure: 'unauthorized' });
      expect(auth.login).toHaveBeenCalledWith('/reservations');
      // Not left busy while the sign-in redirect is on its way
      expect(moreButton('upcoming')!.disabled).toBe(false);
      expect(cards('upcoming')).toHaveLength(2);
      expect(status('upcoming')).toBe('2 reservations shown, more available');
    });

    it('keeps focus on the button when the next page only repeats cards already shown', async () => {
      await withMore();
      moreButton('upcoming')!.click();
      await stable();
      await answer('upcoming', { ok: true, value: page([item({ id: 'r-2' })], true, 1) });
      expect(cards('upcoming')).toHaveLength(2);
      expect(document.activeElement).toBe(moreButton('upcoming'));
    });

    it('focuses the section heading when the last page only repeats cards already shown', async () => {
      await withMore();
      moreButton('upcoming')!.click();
      await stable();
      await answer('upcoming', { ok: true, value: page([item({ id: 'r-1' })], false, 1) });
      expect(moreButton('upcoming')).toBeNull();
      expect(document.activeElement).toBe(section('upcoming').querySelector('h2'));
    });
  });

  it('leaves for the reservation from its link', async () => {
    await open();
    await answer('upcoming', { ok: true, value: page([item()]) });
    card('upcoming').querySelector<HTMLAnchorElement>('a.details')!.click();
    await stable();
    expect(TestBed.inject(Router).url).toBe('/reservations/r-1');
  });
});
