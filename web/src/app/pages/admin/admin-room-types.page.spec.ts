import { HttpErrorResponse } from '@angular/common/http';
import { ApplicationInitStatus, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { Subject } from 'rxjs';
import {
  AdminApi,
  AdminHotel,
  AdminNotFoundError,
  AdminRoomType,
  AdminValidationError,
  RoomTypeInput,
} from '../../core/api/admin.api';
import { provideI18n } from '../../core/i18n/i18n.providers';
import { LANG_STORAGE_KEY } from '../../core/i18n/language.service';
import { AdminRoomTypesPage, MAX_CAPACITY } from './admin-room-types.page';

/** Each call returns a Subject the test answers when it wants. */
class FakeAdminApi {
  readonly hotels: Subject<AdminHotel>[] = [];
  readonly lists: Subject<readonly AdminRoomType[]>[] = [];
  readonly saves: Subject<AdminRoomType>[] = [];
  readonly getHotel = vi.fn<(id: string) => Subject<AdminHotel>>(() => this.push(this.hotels));
  readonly listRoomTypes = vi.fn<(hotelId: string) => Subject<readonly AdminRoomType[]>>(() => this.push(this.lists));
  readonly createRoomType = vi.fn<(hotelId: string, input: RoomTypeInput) => Subject<AdminRoomType>>(() =>
    this.push(this.saves),
  );
  readonly updateRoomType = vi.fn<(hotelId: string, id: string, input: RoomTypeInput) => Subject<AdminRoomType>>(
    () => this.push(this.saves),
  );

  private push<T>(list: Subject<T>[]): Subject<T> {
    const subject = new Subject<T>();
    list.push(subject);
    return subject;
  }
}

@Component({ template: '<h1>other page</h1>' })
class Blank {}

@Component({ template: '<h1>calendar page</h1>' })
class CalendarStub {}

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
    version: 1,
    ...overrides,
  };
}

function roomType(overrides: Partial<AdminRoomType> = {}): AdminRoomType {
  return { id: 'rt-1', hotelId: 'h-1', name: 'Double', capacity: 2, bedConfig: '1 double bed', ...overrides };
}

let api: FakeAdminApi;
let harness: RouterTestingHarness;

async function open(lang: 'fr' | 'en' = 'en'): Promise<void> {
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, lang);
  api = new FakeAdminApi();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'admin/hotels', component: Blank },
        { path: 'admin/hotels/:id/room-types', component: AdminRoomTypesPage },
        { path: 'admin/hotels/:hotelId/room-types/:roomTypeId/calendar', component: CalendarStub },
      ]),
      ...provideI18n(),
      providePrimeNG(),
      { provide: AdminApi, useValue: api },
    ],
  });
  await TestBed.inject(ApplicationInitStatus).donePromise;
  harness = await RouterTestingHarness.create('/admin/hotels/h-1/room-types');
}

/** Loads the page and answers both calls. */
async function openWith(theHotel: AdminHotel, roomTypes: readonly AdminRoomType[]): Promise<void> {
  await open();
  await answerLoad(theHotel, roomTypes);
}

function el(): HTMLElement {
  return harness.routeNativeElement!;
}

async function stable(): Promise<void> {
  await harness.fixture.whenStable();
}

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
/** The dialog may be moved out of the page (PrimeNG appends overlays to the body): look it up in the document. */
const dialog = () => document.querySelector<HTMLElement>('.room-type-dialog');
const input = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!;
const errorOf = (id: string) => text(document.querySelector(`#${id}-error`));
const submitButton = () => dialog()!.querySelector<HTMLButtonElement>('.submit button')!;
const rows = () =>
  Array.from(el().querySelectorAll('tbody tr')).map((row) =>
    Array.from(row.querySelectorAll('td'))
      .map((cell) => text(cell))
      .join(' '),
  );
const status = () => text(el().querySelector('[role="status"]'));
const addButton = () => el().querySelector<HTMLButtonElement>('button.add-room-type')!;
const editButton = (name: string) => el().querySelector<HTMLButtonElement>(`button.edit[aria-label="Edit ${name}"]`)!;

async function answerLoad(theHotel: AdminHotel, roomTypes: readonly AdminRoomType[]): Promise<void> {
  const getCall = api.hotels.at(-1)!;
  getCall.next(theHotel);
  getCall.complete();
  const listCall = api.lists.at(-1)!;
  listCall.next(roomTypes);
  listCall.complete();
  await stable();
}

async function type(id: string, value: string): Promise<void> {
  const field = input(id);
  field.value = value;
  field.dispatchEvent(new Event('input'));
  field.dispatchEvent(new Event('blur'));
  await stable();
}

async function click(button: HTMLElement): Promise<void> {
  button.focus();
  button.click();
  await stable();
}

async function save(): Promise<void> {
  submitButton().click();
  await stable();
}

async function answerSave(value: AdminRoomType): Promise<void> {
  const call = api.saves.at(-1)!;
  call.next(value);
  call.complete();
  await stable();
}

async function failSave(error: unknown): Promise<void> {
  api.saves.at(-1)!.error(error);
  await stable();
}

/** Checks again (after each turn of the event loop) until the condition holds; fails after a second. */
async function until(condition: () => boolean, what: string): Promise<void> {
  for (let tries = 0; tries < 100; tries++) {
    await stable();
    if (condition()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

/** The dialog's open motion is done: it is shown and has the focus. */
const opened = () => until(() => !!dialog()?.contains(document.activeElement), 'the dialog to open');
/** The dialog's close motion is done: it is gone. */
const closed = () => until(() => dialog() === null, 'the dialog to close');

afterEach(() => {
  // Overlays PrimeNG appended to the body outlive the test module
  document.querySelectorAll('.p-dialog-mask').forEach((mask) => mask.remove());
});

describe('AdminRoomTypesPage', () => {
  describe('loading', () => {
    it('loads the hotel and its room types together, with a skeleton meanwhile', async () => {
      await open();
      expect(api.getHotel).toHaveBeenCalledWith('h-1');
      expect(api.listRoomTypes).toHaveBeenCalledWith('h-1');
      expect(el().querySelector('.room-types-skeleton')).not.toBeNull();
      expect(status()).toBe('Loading the room types…');
      expect(text(el().querySelector('h1'))).toBe('Room types');
    });

    it('lists the room types under the hotel name, with a link back to my hotels', async () => {
      await openWith(hotel(), [
        roomType(),
        roomType({ id: 'rt-2', name: 'Single', capacity: 1, bedConfig: null }),
      ]);
      expect(text(el().querySelector('h1'))).toBe('Room types — Riad Yasmine');
      expect(el().querySelector('.room-types-skeleton')).toBeNull();
      const back = el().querySelector<HTMLAnchorElement>('a.back')!;
      expect(text(back)).toBe('My hotels');
      expect(back.getAttribute('href')).toBe('/admin/hotels');
      expect(Array.from(el().querySelectorAll('thead th')).map((th) => text(th))).toEqual([
        'Name',
        'Capacity',
        'Bed configuration',
        'Actions',
      ]);
      expect(rows()).toEqual([
        'Double 2 guests 1 double bed Edit Calendar',
        'Single 1 guest Not specified Edit Calendar',
      ]);
      expect(editButton('Double')).not.toBeNull();
      expect(editButton('Single')).not.toBeNull();
      expect(el().querySelector('.inactive')).toBeNull();
    });

    it("links each row to its room type's calendar", async () => {
      await openWith(hotel(), [roomType(), roomType({ id: 'rt-2', name: 'Single' })]);
      const link = el().querySelector<HTMLAnchorElement>('a.calendar[aria-label="Calendar of Single"]')!;
      expect(text(link)).toBe('Calendar');
      expect(link.getAttribute('href')).toBe('/admin/hotels/h-1/room-types/rt-2/calendar');

      link.click();
      await stable();
      expect(text(el().querySelector('h1'))).toBe('calendar page');
    });

    it('says there are no room types yet, with a button to add one', async () => {
      await openWith(hotel(), []);
      expect(text(el().querySelector('.empty p'))).toBe('No room types yet.');
      expect(text(addButton())).toBe('Add a room type');
      expect(el().querySelector('p-table')).toBeNull();
    });

    it('notes an inactive hotel, its room types still editable', async () => {
      await openWith(hotel({ status: 'INACTIVE' }), [roomType()]);
      expect(text(el().querySelector('.inactive'))).toBe('This hotel is inactive and hidden from guests.');
      expect(editButton('Double').disabled).toBe(false);
      expect(addButton().disabled).toBe(false);
    });

    it('says the hotel was not found when getHotel answers 404', async () => {
      await open();
      api.hotels.at(-1)!.error(new AdminNotFoundError());
      await stable();
      expect(text(el().querySelector('h1'))).toBe('Hotel not found');
      const back = el().querySelector<HTMLAnchorElement>('a.back-to-hotels')!;
      expect(back.getAttribute('href')).toBe('/admin/hotels');
      expect(el().querySelector('.retry')).toBeNull();
    });

    it('says the hotel was not found when listRoomTypes answers 404', async () => {
      await open();
      api.lists.at(-1)!.error(new AdminNotFoundError());
      await stable();
      expect(text(el().querySelector('h1'))).toBe('Hotel not found');
      expect(el().querySelector('a.back-to-hotels')).not.toBeNull();
    });

    it('offers a retry on any other failure, which loads both again', async () => {
      await open();
      api.lists.at(-1)!.error(new HttpErrorResponse({ status: 500 }));
      await stable();
      expect(text(el().querySelector('.notice'))).toBe(
        'The room types could not be loaded. Check your connection and try again.',
      );
      expect(status()).toBe('The room types could not be loaded. Check your connection and try again.');

      el().querySelector<HTMLButtonElement>('.retry button')!.click();
      await stable();
      expect(api.getHotel).toHaveBeenCalledTimes(2);
      expect(api.listRoomTypes).toHaveBeenCalledTimes(2);
      await answerLoad(hotel(), [roomType()]);
      expect(rows()).toEqual(['Double 2 guests 1 double bed Edit Calendar']);
    });

    it('speaks French', async () => {
      await open('fr');
      await answerLoad(hotel(), [roomType()]);
      expect(text(el().querySelector('h1'))).toBe('Types de chambre — Riad Yasmine');
      expect(rows()).toEqual(['Double 2 personnes 1 double bed Modifier Calendrier']);
    });
  });

  describe('create', () => {
    it('opens an empty "New room type" dialog, focused on its first field', async () => {
      await openWith(hotel(), [roomType()]);
      expect(dialog()).toBeNull();
      await click(addButton());
      await opened();
      expect(dialog()).not.toBeNull();
      expect(text(dialog()!.querySelector('.p-dialog-title'))).toBe('New room type');
      expect(dialog()!.getAttribute('role')).toBe('dialog');
      expect(dialog()!.getAttribute('aria-modal')).toBe('true');
      for (const id of ['room-type-name', 'room-type-capacity', 'room-type-bedConfig']) {
        expect(input(id).value, id).toBe('');
        expect(document.querySelector(`label[for="${id}"]`), id).not.toBeNull();
      }
      expect(input('room-type-capacity').type).toBe('number');
      expect(document.activeElement).toBe(input('room-type-name'));
    });

    it('leaves focus where the admin already is when the opening motion ends', async () => {
      // In a browser the dialog takes input before its onShow fires (end of the motion): a fast typist may already
      // be in another field, and onShow must not pull them back to the name field mid-word
      await openWith(hotel(), [roomType()]);
      await click(addButton());
      await opened();
      input('room-type-bedConfig').focus();
      (harness.routeDebugElement!.componentInstance as { shown(): void }).shown();
      expect(document.activeElement).toBe(input('room-type-bedConfig'));
    });

    it('creates the room type with trimmed values, closes the dialog and shows the new row', async () => {
      await openWith(hotel(), [roomType()]);
      await click(addButton());
      await type('room-type-name', '  Atlas Suite ');
      await type('room-type-capacity', '4');
      await type('room-type-bedConfig', '   ');
      await save();

      expect(api.createRoomType).toHaveBeenCalledTimes(1);
      expect(api.createRoomType).toHaveBeenCalledWith('h-1', { name: 'Atlas Suite', capacity: 4 });
      expect(api.createRoomType.mock.calls[0][1]).not.toHaveProperty('bedConfig');
      await answerSave(roomType({ id: 'rt-9', name: 'Atlas Suite', capacity: 4, bedConfig: null }));
      await closed();

      expect(dialog()).toBeNull();
      expect(rows()).toEqual([
        'Atlas Suite 4 guests Not specified Edit Calendar',
        'Double 2 guests 1 double bed Edit Calendar',
      ]);
      expect(status()).toBe('Room type saved.');
      expect(api.listRoomTypes).toHaveBeenCalledTimes(1);
    });

    it('creates the first room type from the empty state', async () => {
      await openWith(hotel(), []);
      await click(addButton());
      await type('room-type-name', 'Double');
      await type('room-type-capacity', '2');
      await type('room-type-bedConfig', ' 1 double bed ');
      await save();
      expect(api.createRoomType).toHaveBeenCalledWith('h-1', { name: 'Double', capacity: 2, bedConfig: '1 double bed' });
      await answerSave(roomType());
      expect(rows()).toEqual(['Double 2 guests 1 double bed Edit Calendar']);
    });

    it('returns focus to the button that opened the dialog when it closes', async () => {
      await openWith(hotel(), [roomType()]);
      await click(addButton());
      await opened();
      dialog()!.querySelector<HTMLButtonElement>('.cancel button')!.click();
      await closed();
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(addButton());
      expect(api.createRoomType).not.toHaveBeenCalled();
    });

    it('closes on Escape and on its close button', async () => {
      await openWith(hotel(), [roomType()]);
      await click(addButton());
      await opened();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await closed();
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(addButton());

      await click(editButton('Double'));
      await opened();
      const close = dialog()!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!;
      expect(close).not.toBeNull();
      close.click();
      await closed();
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(editButton('Double'));
    });
  });

  describe('edit', () => {
    it('prefills the dialog from the row and saves the full replacement', async () => {
      await openWith(hotel(), [roomType(), roomType({ id: 'rt-2', name: 'Single', capacity: 1, bedConfig: null })]);
      await click(editButton('Double'));
      expect(text(dialog()!.querySelector('.p-dialog-title'))).toBe('Edit room type');
      expect(input('room-type-name').value).toBe('Double');
      expect(input('room-type-capacity').value).toBe('2');
      expect(input('room-type-bedConfig').value).toBe('1 double bed');

      await type('room-type-capacity', '3');
      await save();
      expect(api.updateRoomType).toHaveBeenCalledWith('h-1', 'rt-1', {
        name: 'Double',
        capacity: 3,
        bedConfig: '1 double bed',
      });
      expect(api.createRoomType).not.toHaveBeenCalled();
      await answerSave(roomType({ capacity: 3, bedConfig: '2 single beds' }));
      await closed();
      expect(dialog()).toBeNull();
      expect(rows()).toEqual([
        'Double 3 guests 2 single beds Edit Calendar',
        'Single 1 guest Not specified Edit Calendar',
      ]);
      expect(status()).toBe('Room type saved.');
    });

    it('gives the focus back to the edited row\'s Edit button, renamed and moved', async () => {
      await openWith(hotel(), [roomType(), roomType({ id: 'rt-2', name: 'Single', capacity: 1, bedConfig: null })]);
      const before = editButton('Double');
      await click(before);
      await opened();
      await type('room-type-name', 'Twin');
      await save();
      await answerSave(roomType({ name: 'Twin' }));
      await closed();
      expect(rows()).toEqual([
        'Single 1 guest Not specified Edit Calendar',
        'Twin 2 guests 1 double bed Edit Calendar',
      ]);
      expect(editButton('Twin')).toBe(before);
      expect(document.activeElement).toBe(editButton('Twin'));
    });

    it('opens "new" after an edit empty and without the old errors', async () => {
      await openWith(hotel(), [roomType()]);
      await click(editButton('Double'));
      await type('room-type-name', '');
      await save();
      expect(errorOf('room-type-name')).toBe('Fill in this field.');
      expect(api.updateRoomType).not.toHaveBeenCalled();
      dialog()!.querySelector<HTMLButtonElement>('.cancel button')!.click();
      await closed();

      await click(addButton());
      await opened();
      expect(text(dialog()!.querySelector('.p-dialog-title'))).toBe('New room type');
      expect(input('room-type-name').value).toBe('');
      expect(input('room-type-capacity').value).toBe('');
      expect(input('room-type-bedConfig').value).toBe('');
      expect(errorOf('room-type-name')).toBe('');
      expect(input('room-type-name').getAttribute('aria-invalid')).toBeNull();
      expect(text(dialog()!.querySelector('.form-errors'))).toBe('');
    });

    it('opens "new" after a rejected edit without the server errors', async () => {
      await openWith(hotel(), [roomType()]);
      await click(editButton('Double'));
      await save();
      await failSave(new AdminValidationError({ name: 'already taken' }, ['Something else']));
      dialog()!.querySelector<HTMLButtonElement>('.cancel button')!.click();
      await closed();
      await click(addButton());
      expect(errorOf('room-type-name')).toBe('');
      expect(text(dialog()!.querySelector('.form-errors'))).toBe('');
    });
  });

  describe('validation and errors', () => {
    it('does not call the API with invalid input and says what to fix', async () => {
      await openWith(hotel(), []);
      await click(addButton());
      await type('room-type-name', '   ');
      await type('room-type-capacity', '0');
      await type('room-type-bedConfig', 'x'.repeat(201));
      await save();
      expect(api.createRoomType).not.toHaveBeenCalled();
      expect(errorOf('room-type-name')).toBe('Fill in this field.');
      expect(errorOf('room-type-capacity')).toBe(`Enter a number from 1 to ${MAX_CAPACITY}.`);
      expect(errorOf('room-type-bedConfig')).toBe('Use at most 200 characters.');
      expect(input('room-type-name').getAttribute('aria-invalid')).toBe('true');
      expect(input('room-type-name').getAttribute('aria-describedby')).toBe('room-type-name-error');
      expect(input('room-type-capacity').getAttribute('aria-describedby')).toBe(
        'room-type-capacity-hint room-type-capacity-error',
      );
      expect(dialog()).not.toBeNull();
      await until(() => document.activeElement === input('room-type-name'), 'the name field focused');
      expect(document.activeElement).toBe(input('room-type-name'));
    });

    it('refuses a capacity above the maximum, a fraction and a blank one', async () => {
      expect(MAX_CAPACITY).toBe(20);
      await openWith(hotel(), []);
      await click(addButton());
      await type('room-type-name', 'Dorm');
      await type('room-type-capacity', '21');
      await save();
      expect(errorOf('room-type-capacity')).toBe('Enter a number from 1 to 20.');
      await type('room-type-capacity', '2.5');
      expect(errorOf('room-type-capacity')).toBe('Enter a whole number.');
      await type('room-type-capacity', '');
      expect(errorOf('room-type-capacity')).toBe('Fill in this field.');
      expect(api.createRoomType).not.toHaveBeenCalled();
      await type('room-type-capacity', '20');
      await save();
      expect(api.createRoomType).toHaveBeenCalledWith('h-1', { name: 'Dorm', capacity: 20 });
    });

    it('says "Enter a number" for capacity text the browser cannot read', async () => {
      await openWith(hotel(), []);
      await click(addButton());
      await type('room-type-name', 'Dorm');
      Object.defineProperty(input('room-type-capacity'), 'validity', { configurable: true, value: { badInput: true } });
      await type('room-type-capacity', '');
      await save();
      expect(api.createRoomType).not.toHaveBeenCalled();
      expect(errorOf('room-type-capacity')).toBe('Enter a number.');

      Object.defineProperty(input('room-type-capacity'), 'validity', { configurable: true, value: { badInput: false } });
      await type('room-type-capacity', '2');
      expect(errorOf('room-type-capacity')).toBe('');
    });

    it('shows a 400 on its field and the rest at the top; the dialog stays open and Save comes back', async () => {
      await openWith(hotel(), [roomType()]);
      await click(addButton());
      await type('room-type-name', 'Triple');
      await type('room-type-capacity', '3');
      await save();
      await failSave(new AdminValidationError({ capacity: 'must be less than or equal to 20' }, ['Hotel is full']));
      await opened();

      expect(dialog()).not.toBeNull();
      expect(errorOf('room-type-capacity')).toBe('must be less than or equal to 20');
      expect(input('room-type-capacity').getAttribute('aria-invalid')).toBe('true');
      const top = text(dialog()!.querySelector('.form-errors'));
      expect(top).toContain('The room type was not saved. Fix what is shown and try again.');
      expect(top).toContain('Hotel is full');
      expect(submitButton().disabled).toBe(false);
      expect(input('room-type-name').value).toBe('Triple');
      expect(document.activeElement).toBe(input('room-type-capacity'));
      expect(rows()).toEqual(['Double 2 guests 1 double bed Edit Calendar']);
    });

    it('lists a 400 on a field the dialog does not show at the top', async () => {
      await openWith(hotel(), []);
      await click(addButton());
      await type('room-type-name', 'Triple');
      await type('room-type-capacity', '3');
      await save();
      await failSave(new AdminValidationError({ hotelId: 'must not be null' }, []));
      expect(text(dialog()!.querySelector('.form-errors'))).toContain('hotelId: must not be null');
    });

    it('keeps the dialog and the edits on a 404', async () => {
      await openWith(hotel(), [roomType()]);
      await click(editButton('Double'));
      await type('room-type-name', 'Double deluxe');
      await save();
      await failSave(new AdminNotFoundError());
      await opened();
      expect(dialog()).not.toBeNull();
      expect(input('room-type-name').value).toBe('Double deluxe');
      expect(text(dialog()!.querySelector('.form-errors'))).toBe(
        'The room type could not be saved. Check your connection and try again.',
      );
    });

    it('says the save failed on any other error and re-enables Save', async () => {
      await openWith(hotel(), []);
      await click(addButton());
      await type('room-type-name', 'Triple');
      await type('room-type-capacity', '3');
      await save();
      await failSave(new HttpErrorResponse({ status: 500 }));
      expect(text(dialog()!.querySelector('.form-errors'))).toBe(
        'The room type could not be saved. Check your connection and try again.',
      );
      expect(submitButton().disabled).toBe(false);
      await save();
      expect(api.createRoomType).toHaveBeenCalledTimes(2);
    });

    it('disables Save while saving and ignores a second submit', async () => {
      await openWith(hotel(), []);
      await click(addButton());
      await type('room-type-name', 'Triple');
      await type('room-type-capacity', '3');
      await save();
      expect(submitButton().disabled).toBe(true);
      expect(text(submitButton())).toBe('Saving…');
      expect(status()).toBe('Saving…');
      // A second submit (Enter in a field) while the first is on its way
      dialog()!.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      submitButton().click();
      await stable();
      expect(api.createRoomType).toHaveBeenCalledTimes(1);
    });
  });
  describe('closed while saving', () => {
    /** Edit "Double" to "Double deluxe", Save, then Escape while the save is on its way. */
    async function escapeWhileSaving(): Promise<void> {
      await openWith(hotel(), [roomType(), roomType({ id: 'rt-2', name: 'Single', capacity: 1, bedConfig: null })]);
      await click(editButton('Double'));
      await opened();
      await type('room-type-name', 'Double deluxe');
      await save();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await closed();
      expect(dialog()).toBeNull();
    }

    it('opens no other dialog until the save is answered', async () => {
      await escapeWhileSaving();
      expect(addButton().disabled).toBe(true);
      expect(editButton('Single').disabled).toBe(true);

      // Even a click that gets through opens nothing
      for (const button of [addButton(), editButton('Single')]) {
        button.disabled = false;
        await click(button);
        expect(dialog()).toBeNull();
      }

      await answerSave(roomType({ name: 'Double deluxe' }));
      expect(addButton().disabled).toBe(false);
      expect(editButton('Single').disabled).toBe(false);
    });

    it('brings the dialog back with the edits and the error when the save fails', async () => {
      await escapeWhileSaving();
      await failSave(new AdminValidationError({ name: 'already taken' }, []));
      await opened();
      expect(dialog()).not.toBeNull();
      expect(text(dialog()!.querySelector('.p-dialog-title'))).toBe('Edit room type');
      expect(input('room-type-name').value).toBe('Double deluxe');
      expect(errorOf('room-type-name')).toBe('already taken');
      expect(submitButton().disabled).toBe(false);

      // Fixed: it can be saved again
      await type('room-type-name', 'Double royal');
      await save();
      expect(api.updateRoomType).toHaveBeenCalledTimes(2);
      expect(api.updateRoomType).toHaveBeenLastCalledWith('h-1', 'rt-1', {
        name: 'Double royal',
        capacity: 2,
        bedConfig: '1 double bed',
      });
    });

    it('comes back focused on the field the server refused', async () => {
      await escapeWhileSaving();
      await failSave(new AdminValidationError({ capacity: 'must be less than or equal to 20' }, []));
      await opened();
      expect(errorOf('room-type-capacity')).toBe('must be less than or equal to 20');
      expect(document.activeElement).toBe(input('room-type-capacity'));
    });

    it('leaves the dialog closed and updates the row when the save goes through', async () => {
      await escapeWhileSaving();
      await answerSave(roomType({ name: 'Double deluxe' }));
      await closed();
      expect(dialog()).toBeNull();
      expect(rows()).toEqual([
        'Double deluxe 2 guests 1 double bed Edit Calendar',
        'Single 1 guest Not specified Edit Calendar',
      ]);
      expect(status()).toBe('Room type saved.');
    });
  });
});
