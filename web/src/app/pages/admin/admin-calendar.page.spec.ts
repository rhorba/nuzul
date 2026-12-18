import { HttpErrorResponse } from '@angular/common/http';
import { ApplicationInitStatus, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { Subject } from 'rxjs';
import {
  AdminApi,
  AdminNotFoundError,
  AdminRoomType,
  AdminValidationError,
  CalendarNight,
} from '../../core/api/admin.api';
import { provideI18n } from '../../core/i18n/i18n.providers';
import { LANG_STORAGE_KEY } from '../../core/i18n/language.service';
import { addDays, todayIn } from '../../search/search-criteria';
import * as format from '../../search/stay-format';
import { AdminCalendarPage, PAGE_NIGHTS } from './admin-calendar.page';

/** Each call returns a Subject the test answers when it wants. */
class FakeAdminApi {
  readonly calendars: Subject<readonly CalendarNight[]>[] = [];
  readonly lists: Subject<readonly AdminRoomType[]>[] = [];
  readonly calendar = vi.fn<(roomTypeId: string, from: string, to: string) => Subject<readonly CalendarNight[]>>(() =>
    this.push(this.calendars),
  );
  readonly listRoomTypes = vi.fn<(hotelId: string) => Subject<readonly AdminRoomType[]>>(() => this.push(this.lists));

  private push<T>(list: Subject<T>[]): Subject<T> {
    const subject = new Subject<T>();
    list.push(subject);
    return subject;
  }
}

@Component({ template: '<h1>other page</h1>' })
class Blank {}

/** Intl puts (narrow) no-break spaces in dates and prices; the page text is read collapsed, so are these. */
const norm = (value: string) => value.replace(/\s+/g, ' ').trim();
const formatNight = (d: string, lang: 'fr' | 'en') => norm(format.formatNight(d, lang));
const formatMad = (amount: number, lang: 'fr' | 'en') => norm(format.formatMad(amount, lang));
const formatDateRange = (from: string, to: string, lang: 'fr' | 'en') => norm(format.formatDateRange(from, to, lang));

const TODAY = todayIn();
const day = (offset: number) => addDays(TODAY, offset);

/**
 * `count` nights from `from`, stocked (5 rooms, 2 reserved) and priced (850 MAD, refundable) unless overridden. A few
 * by default: drawing a whole page of 90 rows in every test slows the full suite down for every other spec.
 */
function nights(from: string, overrides: Record<number, Partial<CalendarNight>> = {}, count = 3): CalendarNight[] {
  return Array.from({ length: count }, (_, i) => ({
    night: addDays(from, i),
    total: 5,
    reserved: 2,
    priceMad: 850,
    refundable: true,
    ...overrides[i],
  }));
}

const roomType: AdminRoomType = {
  id: 'rt-1',
  hotelId: 'h-1',
  name: 'Double',
  capacity: 2,
  bedConfig: null,
};

let api: FakeAdminApi;
let harness: RouterTestingHarness;

async function open(lang: 'fr' | 'en' = 'en'): Promise<void> {
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, lang);
  api = new FakeAdminApi();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'admin/hotels/:id/room-types', component: Blank },
        {
          path: 'admin/hotels/:hotelId/room-types/:roomTypeId/calendar',
          component: AdminCalendarPage,
        },
      ]),
      ...provideI18n(),
      providePrimeNG(),
      { provide: AdminApi, useValue: api },
    ],
  });
  await TestBed.inject(ApplicationInitStatus).donePromise;
  harness = await RouterTestingHarness.create('/admin/hotels/h-1/room-types/rt-1/calendar');
}

function el(): HTMLElement {
  return harness.routeNativeElement!;
}

function page(): AdminCalendarPage {
  return harness.routeDebugElement!.componentInstance as AdminCalendarPage;
}

async function stable(): Promise<void> {
  await harness.fixture.whenStable();
}

async function answerCalendar(value: readonly CalendarNight[]): Promise<void> {
  const call = api.calendars.at(-1)!;
  call.next(value);
  call.complete();
  await stable();
}

async function answerList(value: readonly AdminRoomType[]): Promise<void> {
  const call = api.lists.at(-1)!;
  call.next(value);
  call.complete();
  await stable();
}

async function click(button: HTMLElement): Promise<void> {
  button.click();
  await stable();
}

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const rows = () => Array.from(el().querySelectorAll<HTMLTableRowElement>('tbody tr'));
const cells = (row: Element) => Array.from(row.querySelectorAll('th, td')).map((cell) => text(cell));
const status = () => text(el().querySelector('[role="status"]'));
const previous = () => el().querySelector<HTMLButtonElement>('button.previous')!;
const next = () => el().querySelector<HTMLButtonElement>('button.next')!;
const pageLabel = () => text(el().querySelector('.page-label'));

// Each test draws a PrimeNG table of 90 rows: slow under the full suite's parallel load, like the routes in app.spec
describe('AdminCalendarPage', { timeout: 30_000 }, () => {
  describe('loading', () => {
    it('asks for the first 90 nights from today, with a skeleton meanwhile and a link back', async () => {
      await open();
      expect(api.calendar).toHaveBeenCalledExactlyOnceWith('rt-1', TODAY, day(90));
      expect(api.listRoomTypes).toHaveBeenCalledExactlyOnceWith('h-1');
      expect(el().querySelector('.calendar-skeleton')).not.toBeNull();
      expect(el().querySelector('p-table')).toBeNull();
      expect(status()).toBe('Loading the calendar…');
      expect(text(el().querySelector('h1'))).toBe('Calendar');
      const back = el().querySelector<HTMLAnchorElement>('a.back')!;
      expect(text(back)).toBe('Room types');
      expect(back.getAttribute('href')).toBe('/admin/hotels/h-1/room-types');
    });

    it('shows one row per night with rooms, reserved, available, price and refund policy', async () => {
      await open();
      await answerCalendar(nights(TODAY, { 1: { priceMad: 1250.5, refundable: false } }, PAGE_NIGHTS));
      expect(el().querySelector('.calendar-skeleton')).toBeNull();
      expect(Array.from(el().querySelectorAll('thead th')).map((th) => text(th))).toEqual([
        'Night',
        'Rooms',
        'Reserved',
        'Available',
        'Price per night',
        'Refundable',
      ]);
      expect(rows()).toHaveLength(PAGE_NIGHTS);
      expect(cells(rows()[0])).toEqual([formatNight(TODAY, 'en'), '5', '2', '3', formatMad(850, 'en'), 'Yes']);
      expect(cells(rows()[1])).toEqual([formatNight(day(1), 'en'), '5', '2', '3', formatMad(1250.5, 'en'), 'No']);
      expect(cells(rows()[89])[0]).toBe(formatNight(day(89), 'en'));
      expect(page().nights()).toHaveLength(PAGE_NIGHTS);
      expect(status()).toBe('');
    });

    it('names the room type in the heading once the room types are in, whichever answers first', async () => {
      await open();
      await answerList([{ ...roomType, id: 'rt-0', name: 'Single' }, roomType]);
      expect(text(el().querySelector('h1'))).toBe('Calendar — Double');
      await answerCalendar(nights(TODAY));
      expect(text(el().querySelector('h1'))).toBe('Calendar — Double');
    });

    it('keeps the plain heading when the room types fail or do not list this one; the grid still shows', async () => {
      await open();
      api.lists.at(-1)!.error(new HttpErrorResponse({ status: 500 }));
      await answerCalendar(nights(TODAY));
      expect(text(el().querySelector('h1'))).toBe('Calendar');
      expect(rows()).toHaveLength(3);
    });

    it('keeps the plain heading when the room type is not in its hotel list', async () => {
      await open();
      await answerList([{ ...roomType, id: 'rt-9' }]);
      expect(text(el().querySelector('h1'))).toBe('Calendar');
    });

    it('speaks French: dates, prices and yes/no', async () => {
      await open('fr');
      await answerCalendar(nights(TODAY));
      expect(text(el().querySelector('h1'))).toBe('Calendrier');
      expect(text(el().querySelector('thead th'))).toBe('Nuit');
      expect(cells(rows()[0])).toEqual([formatNight(TODAY, 'fr'), '5', '2', '3', formatMad(850, 'fr'), 'Oui']);
      expect(previous().getAttribute('aria-label')).toBe('90 nuits précédentes');
    });
  });

  describe('nights not set and sold out', () => {
    it('says "Not set" for a night with no inventory or no rate (null or left out), available a dash', async () => {
      await open();
      const bare = { night: TODAY, reserved: 0 } as unknown as CalendarNight;
      await answerCalendar([
        bare,
        { night: day(1), total: null, reserved: 0, priceMad: null, refundable: null },
        { night: day(2), total: 4, reserved: 1, priceMad: null, refundable: null },
        ...nights(day(3)),
      ]);
      expect(cells(rows()[0])).toEqual([formatNight(TODAY, 'en'), 'Not set', '0', '—', 'Not set', '—']);
      expect(cells(rows()[1])).toEqual([formatNight(day(1), 'en'), 'Not set', '0', '—', 'Not set', '—']);
      expect(rows()[0].classList).toContain('not-set');
      expect(rows()[0].classList).not.toContain('sold-out');
      expect(cells(rows()[2])).toEqual([formatNight(day(2), 'en'), '4', '1', '3', 'Not set', '—']);
      expect(rows()[2].classList).not.toContain('not-set');
    });

    it('flags a night with nothing left as sold out, in words and not only colour', async () => {
      await open();
      await answerCalendar(
        nights(TODAY, {
          0: { total: 3, reserved: 3 },
          1: { total: 0, reserved: 0 },
          2: { total: 3, reserved: 2 },
        }),
      );
      expect(cells(rows()[0])).toEqual([formatNight(TODAY, 'en'), '3', '3', '0 Sold out', formatMad(850, 'en'), 'Yes']);
      expect(rows()[0].classList).toContain('sold-out');
      expect(cells(rows()[1])[3]).toBe('0 Sold out');
      expect(rows()[1].classList).toContain('sold-out');
      expect(cells(rows()[2])[3]).toBe('1');
      expect(rows()[2].classList).not.toContain('sold-out');
    });
  });

  describe('pager', () => {
    it('labels the page with its first and last night; previous is off on the first page', async () => {
      await open();
      await answerCalendar(nights(TODAY));
      expect(pageLabel()).toBe(formatDateRange(TODAY, day(89), 'en'));
      expect(previous().disabled).toBe(true);
      expect(previous().getAttribute('aria-label')).toBe('Previous 90 nights');
      expect(next().disabled).toBe(false);
      expect(next().getAttribute('aria-label')).toBe('Next 90 nights');
      expect(el().querySelector('nav')!.getAttribute('aria-label')).toBe('Calendar pages');
      expect(norm(el().querySelector('section.grid')!.getAttribute('aria-label')!)).toBe(
        `Rooms and prices, ${formatDateRange(TODAY, day(89), 'en')}`,
      );
    });

    it('next asks for nights 91 to 180, previous for 1 to 90 again', async () => {
      await open();
      await answerCalendar(nights(TODAY));

      await click(next());
      expect(api.calendar).toHaveBeenLastCalledWith('rt-1', day(90), day(180));
      expect(el().querySelector('.calendar-skeleton')).not.toBeNull();
      expect(pageLabel()).toBe(formatDateRange(day(90), day(179), 'en'));
      await answerCalendar(nights(day(90)));
      expect(cells(rows()[0])[0]).toBe(formatNight(day(90), 'en'));
      expect(next().disabled).toBe(true);
      expect(previous().disabled).toBe(false);

      await click(previous());
      expect(api.calendar).toHaveBeenLastCalledWith('rt-1', TODAY, day(90));
      expect(api.calendar).toHaveBeenCalledTimes(3);
      await answerCalendar(nights(TODAY));
      expect(cells(rows()[0])[0]).toBe(formatNight(TODAY, 'en'));
      expect(previous().disabled).toBe(true);
    });

    it('drops the answer for a page the admin already left', async () => {
      await open();
      const first = api.calendars.at(-1)!;
      await click(next());
      expect(first.observed).toBe(false);
      await answerCalendar(nights(day(90)));
      expect(cells(rows()[0])[0]).toBe(formatNight(day(90), 'en'));
    });
  });

  describe('failures', () => {
    it('says the dates left the booking window on a 400, without blaming the connection', async () => {
      await open();
      api.calendars.at(-1)!.error(new AdminValidationError({}, ['night outside the booking window']));
      await stable();
      const message = 'These dates are no longer in the booking window. Try again to show the current dates.';
      expect(text(el().querySelector('.notice'))).toBe(message);
      expect(status()).toBe(message);
      expect(el().querySelector('.retry')).not.toBeNull();
    });

    it('says it in French too', async () => {
      await open('fr');
      api.calendars.at(-1)!.error(new AdminValidationError({}, []));
      await stable();
      expect(text(el().querySelector('.notice'))).toBe(
        'Ces dates ne sont plus dans la fenêtre de réservation. Réessayez pour afficher les dates actuelles.',
      );
    });

    it('offers a retry on a failure, which asks for the same page again', async () => {
      await open();
      await answerCalendar(nights(TODAY));
      await click(next());
      api.calendars.at(-1)!.error(new HttpErrorResponse({ status: 500 }));
      await stable();
      const message = 'The calendar could not be loaded. Check your connection and try again.';
      expect(text(el().querySelector('.notice'))).toBe(message);
      expect(status()).toBe(message);
      expect(el().querySelector('p-table')).toBeNull();
      expect(page().nights()).toEqual([]);

      await click(el().querySelector<HTMLButtonElement>('.retry button')!);
      expect(api.calendar).toHaveBeenLastCalledWith('rt-1', day(90), day(180));
      await answerCalendar(nights(day(90)));
      expect(rows()).toHaveLength(3);
    });

    it('says the room type was not found on a 404, with a link back to the room types', async () => {
      await open();
      api.calendars.at(-1)!.error(new AdminNotFoundError());
      await stable();
      expect(text(el().querySelector('h1'))).toBe('Room type not found');
      expect(status()).toBe('Room type not found');
      expect(text(el().querySelector('.state p'))).toBe('It does not exist or is not one of your room types.');
      const back = el().querySelector<HTMLAnchorElement>('a.back-to-room-types')!;
      expect(text(back)).toBe('Back to the room types');
      expect(back.getAttribute('href')).toBe('/admin/hotels/h-1/room-types');
      expect(el().querySelector('.retry')).toBeNull();
      expect(el().querySelector('nav')).toBeNull();
    });
  });

  describe('a new day (Casablanca midnight passed while the page was open)', () => {
    // Only Date is faked: Angular's own timers keep running
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2027-01-10T12:00:00Z'));
    });
    afterEach(() => vi.useRealTimers());

    const nextDay = () => vi.setSystemTime(new Date('2027-01-11T12:00:00Z'));

    it('reload asks for the window from the new today, on the page shown', async () => {
      await open();
      expect(api.calendar).toHaveBeenLastCalledWith('rt-1', '2027-01-10', '2027-04-10');
      await answerCalendar(nights('2027-01-10'));
      await click(next());
      expect(api.calendar).toHaveBeenLastCalledWith('rt-1', '2027-04-10', '2027-07-09');
      await answerCalendar(nights('2027-04-10'));

      nextDay();
      page().reload();
      await stable();
      expect(api.calendar).toHaveBeenLastCalledWith('rt-1', '2027-04-11', '2027-07-10');
      expect(pageLabel()).toBe(formatDateRange('2027-04-11', '2027-07-09', 'en'));
    });

    it('retry after a 400 asks for the new today, not the same range again', async () => {
      await open();
      nextDay();
      api.calendars.at(-1)!.error(new AdminValidationError({}, ['night outside the booking window']));
      await stable();

      await click(el().querySelector<HTMLButtonElement>('.retry button')!);
      expect(api.calendar).toHaveBeenLastCalledWith('rt-1', '2027-01-11', '2027-04-11');
      await answerCalendar(nights('2027-01-11'));
      expect(cells(rows()[0])[0]).toBe(formatNight('2027-01-11', 'en'));
    });

    it('the pager also starts from the new today', async () => {
      await open();
      await answerCalendar(nights('2027-01-10'));
      nextDay();
      await click(next());
      expect(api.calendar).toHaveBeenLastCalledWith('rt-1', '2027-04-11', '2027-07-10');
    });
  });

  describe('reload', () => {
    it('reloads the page being shown and replaces the nights', async () => {
      await open();
      await answerCalendar(nights(TODAY));
      await click(next());
      await answerCalendar(nights(day(90)));

      page().reload();
      await stable();
      expect(api.calendar).toHaveBeenLastCalledWith('rt-1', day(90), day(180));
      await answerCalendar(nights(day(90), { 0: { total: 9 } }));
      expect(page().nights()[0]).toEqual({ ...nights(day(90))[0], total: 9 });
      expect(cells(rows()[0])[1]).toBe('9');
    });
  });
});
