import { HttpErrorResponse } from '@angular/common/http';
import { ApplicationInitStatus, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { Subject } from 'rxjs';
import {
  AdminApi,
  AdminConflictError,
  AdminNotFoundError,
  AdminRoomType,
  AdminValidationError,
  CalendarNight,
  NightRate,
  NightTotal,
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
  readonly totals: Subject<void>[] = [];
  readonly rates: Subject<void>[] = [];
  readonly setTotals = vi.fn<(roomTypeId: string, totals: readonly NightTotal[]) => Subject<void>>(() =>
    this.push(this.totals),
  );
  readonly setRates = vi.fn<(roomTypeId: string, rates: readonly NightRate[]) => Subject<void>>(() =>
    this.push(this.rates),
  );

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
  describe('bulk edit', () => {
    const field = (name: string) => el().querySelector<HTMLInputElement>(`#calendar-edit-${name}`)!;
    const errorOf = (name: string) => text(el().querySelector(`#calendar-edit-${name}-error`));
    const submitButton = () => el().querySelector<HTMLButtonElement>('.submit button')!;
    const result = () => text(el().querySelector('.form-result'));
    /** The message's paragraphs, joined by a space (adjacent blocks have no text between them). */
    const paragraphs = (selector = '.form-result') =>
      Array.from(el().querySelectorAll(`${selector} p`))
        .map((p) => text(p))
        .join(' ');

    async function type(name: string, value: string): Promise<void> {
      const input = field(name);
      input.value = value;
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('blur'));
      await stable();
    }

    async function save(): Promise<void> {
      submitButton().click();
      await stable();
    }

    /** The grid is in (3 nights from today) and the room type named. */
    async function ready(lang: 'fr' | 'en' = 'en'): Promise<void> {
      await open(lang);
      await answerCalendar(nights(TODAY));
    }

    async function fill(values: { first?: string; last?: string; rooms?: string; price?: string }): Promise<void> {
      for (const [name, value] of Object.entries(values)) {
        await type(name, value);
      }
    }

    async function answer(call: Subject<void> | undefined): Promise<void> {
      call!.next();
      call!.complete();
      await stable();
    }

    async function fail(call: Subject<void> | undefined, error: unknown): Promise<void> {
      call!.error(error);
      await stable();
    }

    describe('the form', () => {
      it('offers both dates within the window, rooms and price optional, refundable checked', async () => {
        await ready();
        expect(text(el().querySelector('.bulk-edit h2'))).toBe('Edit several nights');
        const label = (name: string) => text(el().querySelector(`label[for="calendar-edit-${name}"]`));
        expect(label('first')).toBe('First night');
        expect(label('last')).toBe('Last night');
        expect(label('rooms')).toBe('Rooms for sale (optional)');
        expect(label('price')).toBe('Price per night (MAD) (optional)');
        expect(label('refundable')).toBe('Refundable');
        expect(field('first').type).toBe('date');
        expect(field('first').min).toBe(TODAY);
        expect(field('first').max).toBe(day(179));
        expect(field('last').max).toBe(day(179));
        expect(field('refundable').checked).toBe(true);
        expect(text(el().querySelector('#calendar-edit-first-hint'))).toBe(
          `Nights from ${formatNight(TODAY, 'en')} to ${formatNight(day(179), 'en')}.`,
        );
        expect(field('first').getAttribute('aria-describedby')).toBe('calendar-edit-first-hint');
        expect(text(el().querySelector('#calendar-edit-last-hint'))).toBe('Included: the last night changes too.');
        expect(text(submitButton())).toBe('Apply to these nights');
        expect(result()).toBe('');
      });

      it('the last night cannot be picked before the first', async () => {
        await ready();
        await type('first', day(5));
        expect(field('last').min).toBe(day(5));
      });

      it('refuses an empty form: dates required, rooms or price required, focus on the first date, nothing sent', async () => {
        await ready();
        await save();
        expect(errorOf('first')).toBe('Choose a date.');
        expect(errorOf('last')).toBe('Choose a date.');
        expect(field('first').getAttribute('aria-invalid')).toBe('true');
        expect(field('first').getAttribute('aria-describedby')).toBe(
          'calendar-edit-first-hint calendar-edit-first-error',
        );
        expect(errorOf('nothing')).toBe('Fill in the rooms for sale, the price, or both.');
        expect(field('rooms').getAttribute('aria-invalid')).toBe('true');
        expect(field('rooms').getAttribute('aria-describedby')).toBe('calendar-edit-nothing-error');
        expect(field('price').getAttribute('aria-describedby')).toBe('calendar-edit-nothing-error');
        expect(document.activeElement).toBe(field('first'));
        expect(api.setTotals).not.toHaveBeenCalled();
        expect(api.setRates).not.toHaveBeenCalled();
      });

      it('wants rooms or price once the dates are right; focus goes to the rooms', async () => {
        await ready();
        await fill({ first: day(1), last: day(2) });
        await save();
        expect(errorOf('first')).toBe('');
        expect(errorOf('nothing')).toBe('Fill in the rooms for sale, the price, or both.');
        expect(document.activeElement).toBe(field('rooms'));
        await type('price', '500');
        expect(errorOf('nothing')).toBe('');
        expect(field('rooms').getAttribute('aria-invalid')).toBeNull();
      });

      it('shows a field error once touched, before any submit', async () => {
        await ready();
        await type('rooms', '-1');
        expect(errorOf('rooms')).toBe('Enter a whole number from 0 to 1000.');
        expect(errorOf('nothing')).toBe('');
      });

      it('keeps both dates inside the booking window, and the last not before the first', async () => {
        await ready();
        const window = `Choose a night from ${formatNight(TODAY, 'en')} to ${formatNight(day(179), 'en')}.`;
        await fill({ first: day(-1), last: day(180), rooms: '2' });
        await save();
        expect(norm(errorOf('first'))).toBe(window);
        expect(norm(errorOf('last'))).toBe(window);

        await fill({ first: day(179), last: day(178) });
        await save();
        expect(errorOf('first')).toBe('');
        expect(errorOf('last')).toBe('The last night cannot be before the first night.');
        expect(document.activeElement).toBe(field('last'));

        // Moving the first night checks the last one again
        await type('first', day(178));
        expect(errorOf('last')).toBe('');
        expect(api.setTotals).not.toHaveBeenCalled();
      });

      it('takes whole rooms from 0 to 1000 and a price above 0 with at most 2 decimals', async () => {
        await ready();
        await fill({ first: day(1), last: day(1) });
        for (const rooms of ['-1', '1001', '2.5']) {
          await type('rooms', rooms);
          expect(errorOf('rooms')).toBe('Enter a whole number from 0 to 1000.');
        }
        await type('rooms', '0');
        expect(errorOf('rooms')).toBe('');
        await type('rooms', '1000');
        expect(errorOf('rooms')).toBe('');

        for (const price of ['0', '-5', '100000000']) {
          await type('price', price);
          expect(errorOf('price')).toBe('Enter a price above 0 and below 100,000,000 MAD.');
        }
        await type('price', '10.125');
        expect(errorOf('price')).toBe('Use at most 2 decimal places.');
        await type('price', '99999999.99');
        expect(errorOf('price')).toBe('');
        await type('price', '0.01');
        expect(errorOf('price')).toBe('');
      });

      it('says "Enter a number" when the browser cannot read what was typed', async () => {
        await ready();
        const input = field('rooms');
        Object.defineProperty(input, 'validity', { value: { badInput: true }, configurable: true });
        await type('rooms', '');
        expect(errorOf('rooms')).toBe('Enter a number.');
        // Unreadable is not "empty": the form does not also ask for rooms or price
        await fill({ first: day(1), last: day(1) });
        await save();
        expect(errorOf('nothing')).toBe('');
        expect(document.activeElement).toBe(input);
        Object.defineProperty(input, 'validity', { value: { badInput: false }, configurable: true });
        await type('rooms', '3');
        expect(errorOf('rooms')).toBe('');
      });

      it('speaks French', async () => {
        await ready('fr');
        expect(text(el().querySelector('.bulk-edit h2'))).toBe('Modifier plusieurs nuits');
        expect(text(el().querySelector('label[for="calendar-edit-rooms"]'))).toBe('Chambres à vendre (facultatif)');
        await save();
        expect(errorOf('first')).toBe('Choisissez une date.');
        expect(errorOf('nothing')).toBe('Renseignez les chambres à vendre, le prix, ou les deux.');
        await fill({ first: day(1), last: day(1), price: '1.001' });
        expect(errorOf('price')).toBe('Utilisez au plus 2 décimales.');
        expect(text(submitButton())).toBe('Appliquer à ces nuits');
      });
    });

    describe('saving', () => {
      it('sends one total per night, last night included, then reloads the grid and says it is saved', async () => {
        await ready();
        await fill({ first: day(2), last: day(4), rooms: '7' });
        await save();
        expect(api.setTotals).toHaveBeenCalledExactlyOnceWith('rt-1', [
          { night: day(2), total: 7 },
          { night: day(3), total: 7 },
          { night: day(4), total: 7 },
        ]);
        expect(submitButton().disabled).toBe(true);
        expect(text(submitButton())).toBe('Saving…');

        await answer(api.totals.at(-1));
        expect(api.setRates).not.toHaveBeenCalled();
        expect(api.calendar).toHaveBeenCalledTimes(2);
        expect(api.calendar).toHaveBeenLastCalledWith('rt-1', TODAY, day(90));
        expect(el().querySelector('.form-result')!.getAttribute('aria-live')).toBe('polite');
        expect(norm(result())).toBe(`Saved: ${formatDateRange(day(2), day(4), 'en')}.`);
        expect(submitButton().disabled).toBe(false);
        expect(text(submitButton())).toBe('Apply to these nights');
      });

      it('one night is a list of one', async () => {
        await ready();
        await fill({ first: day(179), last: day(179), rooms: '0' });
        await save();
        expect(api.setTotals).toHaveBeenCalledWith('rt-1', [{ night: day(179), total: 0 }]);
      });

      it('sets the rooms first and the prices only once they went through, refundable as ticked', async () => {
        await ready();
        await fill({ first: day(1), last: day(2), rooms: '4', price: '1250.5' });
        el().querySelector<HTMLInputElement>('#calendar-edit-refundable')!.click();
        await stable();
        await save();
        expect(api.setTotals).toHaveBeenCalledTimes(1);
        expect(api.setRates).not.toHaveBeenCalled();

        await answer(api.totals.at(-1));
        expect(api.setRates).toHaveBeenCalledExactlyOnceWith('rt-1', [
          { night: day(1), priceMad: 1250.5, refundable: false },
          { night: day(2), priceMad: 1250.5, refundable: false },
        ]);
        expect(api.calendar).toHaveBeenCalledTimes(1);
        expect(submitButton().disabled).toBe(true);

        await answer(api.rates.at(-1));
        expect(api.calendar).toHaveBeenCalledTimes(2);
        expect(norm(result())).toBe(`Saved: ${formatDateRange(day(1), day(2), 'en')}.`);
      });

      it('a price alone sets only the rates, refundable by default', async () => {
        await ready();
        await fill({ first: day(3), last: day(3), price: '900' });
        await save();
        expect(api.setTotals).not.toHaveBeenCalled();
        expect(api.setRates).toHaveBeenCalledExactlyOnceWith('rt-1', [
          { night: day(3), priceMad: 900, refundable: true },
        ]);
        await answer(api.rates.at(-1));
        expect(api.calendar).toHaveBeenCalledTimes(2);
        expect(norm(result())).toBe(`Saved: ${formatDateRange(day(3), day(3), 'en')}.`);
      });

      it('ignores another submit while one is on its way', async () => {
        await ready();
        await fill({ first: day(1), last: day(1), rooms: '2' });
        await save();
        el().querySelector<HTMLFormElement>('#calendar-edit-form')!.dispatchEvent(new Event('submit'));
        await stable();
        expect(api.setTotals).toHaveBeenCalledTimes(1);
      });

      it('says so in French', async () => {
        await ready('fr');
        await fill({ first: day(1), last: day(3), rooms: '2' });
        await save();
        await answer(api.totals.at(-1));
        expect(norm(result())).toBe(`Enregistré : ${formatDateRange(day(1), day(3), 'fr')}.`);
      });
    });

    describe('rooms below the reserved ones (409)', () => {
      const refused = (nights: string[]) => new AdminConflictError('INVENTORY_BELOW_RESERVED', nights);

      it('saves nothing, sends no prices, lists the refused nights and marks them in the grid', async () => {
        await ready();
        await fill({ first: TODAY, last: day(100), rooms: '1', price: '500' });
        await save();
        expect(api.setTotals.mock.calls[0][1]).toHaveLength(101);
        await fail(api.totals.at(-1), refused([TODAY, day(100)]));

        expect(api.setRates).not.toHaveBeenCalled();
        // The refusal usually means guests reserved since the page loaded: the grid loads again for today's counts
        expect(api.calendar).toHaveBeenCalledTimes(2);
        expect(api.calendar).toHaveBeenLastCalledWith('rt-1', TODAY, day(90));
        const message = () => el().querySelector('.form-result .below-reserved-error')!;
        const listed = () => Array.from(message().querySelectorAll('li')).map((li) => norm(text(li)));
        expect(text(message().querySelector('p'))).toBe(
          'Nothing was saved: rooms for sale cannot be fewer than the rooms already reserved. Nights refused:',
        );
        // Meanwhile the dates alone: no count from the page that is being replaced
        expect(listed()).toEqual([formatNight(TODAY, 'en'), formatNight(day(100), 'en')]);

        // Today is on the page (now 3 reserved), night 100 is not: just its date
        await answerCalendar(nights(TODAY, { 0: { reserved: 3 } }));
        expect(listed()).toEqual([`${formatNight(TODAY, 'en')} — 3 reserved`, formatNight(day(100), 'en')]);
        expect(rows()[0].classList).toContain('below-reserved');
        expect(cells(rows()[0])[2]).toBe('3 Below reserved');
        expect(cells(rows()[0])[3]).toBe('2');
        expect(rows()[1].classList).not.toContain('below-reserved');
        expect(cells(rows()[1])[2]).toBe('2');
        expect(submitButton().disabled).toBe(false);
      });

      it('says it in French', async () => {
        await ready('fr');
        await fill({ first: TODAY, last: TODAY, rooms: '1' });
        await save();
        await fail(api.totals.at(-1), refused([TODAY]));
        await answerCalendar(nights(TODAY));
        expect(norm(text(el().querySelector('.form-result li')))).toBe(`${formatNight(TODAY, 'fr')} — 2 réservée(s)`);
        expect(cells(rows()[0])[2]).toBe('2 Sous les réservations');
      });

      it('with no nights named, still says nothing was saved', async () => {
        await ready();
        await fill({ first: TODAY, last: TODAY, rooms: '1' });
        await save();
        await fail(api.totals.at(-1), refused([]));
        await answerCalendar(nights(TODAY));
        expect(el().querySelector('.form-result .below-reserved-error')).not.toBeNull();
        expect(el().querySelector('.form-result li')).toBeNull();
        expect(el().querySelector('tr.below-reserved')).toBeNull();
      });

      it('clears the marks and the message when the range changes', async () => {
        await ready();
        await fill({ first: TODAY, last: day(1), rooms: '1' });
        await save();
        await fail(api.totals.at(-1), refused([TODAY, day(1)]));
        await answerCalendar(nights(TODAY));
        expect(el().querySelectorAll('tr.below-reserved')).toHaveLength(2);

        await type('last', day(2));
        expect(el().querySelector('tr.below-reserved')).toBeNull();
        expect(result()).toBe('');
      });

      it('clears the marks on the next successful save', async () => {
        await ready();
        await fill({ first: TODAY, last: TODAY, rooms: '1' });
        await save();
        await fail(api.totals.at(-1), refused([TODAY]));
        await answerCalendar(nights(TODAY));
        expect(el().querySelector('tr.below-reserved')).not.toBeNull();

        await type('rooms', '2');
        await save();
        await answer(api.totals.at(-1));
        await answerCalendar(nights(TODAY));
        expect(el().querySelector('tr.below-reserved')).toBeNull();
        expect(norm(result())).toContain('Saved:');
      });

      it('keeps the marks through a failure of another kind', async () => {
        await ready();
        await fill({ first: TODAY, last: TODAY, rooms: '1' });
        await save();
        await fail(api.totals.at(-1), refused([TODAY]));
        await answerCalendar(nights(TODAY));
        await save();
        await fail(api.totals.at(-1), new HttpErrorResponse({ status: 0 }));
        expect(el().querySelector('tr.below-reserved')).not.toBeNull();
      });
    });

    describe('the rooms saved, the prices not', () => {
      async function roomsSavedThen(error: unknown, lang: 'fr' | 'en' = 'en'): Promise<void> {
        await ready(lang);
        await fill({ first: day(1), last: day(2), rooms: '3', price: '700' });
        await save();
        await answer(api.totals.at(-1));
        await fail(api.rates.at(-1), error);
      }

      it('says the rooms were saved but not the prices, and why: the connection; the grid reloads', async () => {
        await roomsSavedThen(new HttpErrorResponse({ status: 503 }));
        const message = el().querySelector('.form-result .partial-error')!;
        expect(Array.from(message.querySelectorAll('p')).map((p) => text(p))).toEqual([
          'The rooms for sale were saved, but the prices were not.',
          'Check your connection and try again.',
        ]);
        expect(api.calendar).toHaveBeenCalledTimes(2);
        expect(submitButton().disabled).toBe(false);
      });

      it('why: the dates left the window (400)', async () => {
        await roomsSavedThen(new AdminValidationError({}, ['Nights must be from …']));
        expect(paragraphs()).toBe(
          'The rooms for sale were saved, but the prices were not. Some nights are outside the booking window: check the dates (today may have moved on).',
        );
        expect(api.calendar).toHaveBeenCalledTimes(2);
      });

      it('why: a conflict (409)', async () => {
        await roomsSavedThen(new AdminConflictError(null, []));
        expect(paragraphs()).toBe(
          'The rooms for sale were saved, but the prices were not. The calendar changed meanwhile. Check the grid and try again.',
        );
      });

      it('in French', async () => {
        await roomsSavedThen(new HttpErrorResponse({ status: 500 }), 'fr');
        expect(paragraphs()).toBe(
          'Les chambres à vendre ont été enregistrées, mais pas les prix. Vérifiez votre connexion et réessayez.',
        );
      });
    });

    describe('nothing saved', () => {
      it('a 400 says to check the dates (today may have moved) and reloads the grid', async () => {
        await ready();
        await fill({ first: day(1), last: day(1), rooms: '3', price: '700' });
        await save();
        await fail(api.totals.at(-1), new AdminValidationError({}, ['Nights must be from …']));
        expect(paragraphs('.form-result .save-error')).toBe(
          'Nothing was saved. Some nights are outside the booking window: check the dates (today may have moved on).',
        );
        expect(api.setRates).not.toHaveBeenCalled();
        expect(api.calendar).toHaveBeenCalledTimes(2);
      });

      it('a failure of the connection can be retried with the same values; the grid is not reloaded', async () => {
        await ready();
        await fill({ first: day(1), last: day(1), rooms: '3' });
        await save();
        await fail(api.totals.at(-1), new HttpErrorResponse({ status: 0 }));
        expect(paragraphs()).toBe(
          'Nothing was saved. Check your connection and try again.',
        );
        expect(api.calendar).toHaveBeenCalledTimes(1);
        expect(submitButton().disabled).toBe(false);

        await save();
        expect(api.setTotals).toHaveBeenCalledTimes(2);
        expect(api.setTotals).toHaveBeenLastCalledWith('rt-1', [{ night: day(1), total: 3 }]);
        // The old message goes as the new save starts
        expect(result()).toBe('');
      });

      it('a conflict of another kind says the calendar changed and reloads the grid', async () => {
        await ready();
        await fill({ first: day(1), last: day(1), rooms: '3' });
        await save();
        await fail(api.totals.at(-1), new AdminConflictError('SOMETHING_ELSE', [day(1)]));
        expect(paragraphs()).toBe(
          'Nothing was saved. The calendar changed meanwhile. Check the grid and try again.',
        );
        expect(el().querySelector('tr.below-reserved')).toBeNull();
        expect(api.calendar).toHaveBeenCalledTimes(2);
      });

      it('a price alone that fails is not a partial save', async () => {
        await ready();
        await fill({ first: day(1), last: day(1), price: '700' });
        await save();
        await fail(api.rates.at(-1), new HttpErrorResponse({ status: 500 }));
        expect(el().querySelector('.form-result .partial-error')).toBeNull();
        expect(paragraphs()).toBe(
          'Nothing was saved. Check your connection and try again.',
        );
      });

      it('in French', async () => {
        await ready('fr');
        await fill({ first: day(1), last: day(1), rooms: '3' });
        await save();
        await fail(api.totals.at(-1), new AdminValidationError({}, []));
        expect(paragraphs()).toBe(
          "Rien n'a été enregistré. Certaines nuits sont hors de la fenêtre de réservation : vérifiez les dates (la date du jour a peut-être changé).",
        );
      });
    });

    describe('across a month and a year', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
      });
      afterEach(() => vi.useRealTimers());

      it('sends every night from 30 December to 2 January, both included', async () => {
        await open();
        await answerCalendar(nights('2026-12-20'));
        await fill({ first: '2026-12-30', last: '2027-01-02', rooms: '5', price: '640.25' });
        await save();
        expect(api.setTotals).toHaveBeenCalledWith('rt-1', [
          { night: '2026-12-30', total: 5 },
          { night: '2026-12-31', total: 5 },
          { night: '2027-01-01', total: 5 },
          { night: '2027-01-02', total: 5 },
        ]);
        await answer(api.totals.at(-1));
        expect(api.setRates.mock.calls[0][1].map((r) => r.night)).toEqual([
          '2026-12-30',
          '2026-12-31',
          '2027-01-01',
          '2027-01-02',
        ]);
      });

      it('checks the dates against the window of the moment: a night that left it is refused on submit', async () => {
        await open();
        await answerCalendar(nights('2026-12-20'));
        await fill({ first: '2026-12-20', last: '2026-12-20', rooms: '5' });
        vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));
        await save();
        expect(errorOf('first')).not.toBe('');
        expect(api.setTotals).not.toHaveBeenCalled();
      });
    });
  });
});
