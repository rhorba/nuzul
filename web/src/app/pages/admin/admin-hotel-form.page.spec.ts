import { HttpErrorResponse } from '@angular/common/http';
import { ApplicationInitStatus, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { Subject } from 'rxjs';
import {
  AdminApi,
  AdminHotel,
  AdminNotFoundError,
  AdminValidationError,
  HotelInput,
  HotelUpdate,
} from '../../core/api/admin.api';
import { provideI18n } from '../../core/i18n/i18n.providers';
import { LANG_STORAGE_KEY } from '../../core/i18n/language.service';
import { AdminHotelFormPage } from './admin-hotel-form.page';

/** Each call returns a Subject the test answers when it wants. */
class FakeAdminApi {
  readonly gets: Subject<AdminHotel>[] = [];
  readonly saves: Subject<AdminHotel>[] = [];
  readonly getHotel = vi.fn<(id: string) => Subject<AdminHotel>>(() => this.push(this.gets));
  readonly createHotel = vi.fn<(input: HotelInput) => Subject<AdminHotel>>(() => this.push(this.saves));
  readonly updateHotel = vi.fn<(id: string, input: HotelUpdate) => Subject<AdminHotel>>(() => this.push(this.saves));

  private push(list: Subject<AdminHotel>[]): Subject<AdminHotel> {
    const subject = new Subject<AdminHotel>();
    list.push(subject);
    return subject;
  }
}

@Component({ template: '<h1>other page</h1>' })
class Blank {}

function hotel(overrides: Partial<AdminHotel> = {}): AdminHotel {
  return {
    id: 'h-1',
    name: 'Riad Yasmine',
    city: 'Fès',
    address: '12 Derb Sidi',
    stars: 4,
    amenities: ['wifi', 'pool'],
    lat: 34.0331,
    lon: -5.0003,
    status: 'ACTIVE',
    version: 3,
    ...overrides,
  };
}

let api: FakeAdminApi;
let harness: RouterTestingHarness;
/** Set by a test to hold navigation to the room types page until it calls the function. */
let holdRoomTypes: boolean;
let releaseRoomTypes: (() => void) | undefined;

async function open(url: string, lang: 'fr' | 'en' = 'en'): Promise<HTMLElement> {
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, lang);
  api = new FakeAdminApi();
  holdRoomTypes = false;
  releaseRoomTypes = undefined;
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'admin/hotels', component: Blank },
        { path: 'admin/hotels/new', component: AdminHotelFormPage },
        {
          path: 'admin/hotels/:id/room-types',
          component: Blank,
          // Stands in for the lazy chunk still loading: the navigation waits until the test releases it
          canActivate: [
            () => !holdRoomTypes || new Promise<boolean>((resolve) => (releaseRoomTypes = () => resolve(true))),
          ],
        },
        { path: 'admin/hotels/:id', component: AdminHotelFormPage },
      ]),
      ...provideI18n(),
      providePrimeNG(),
      { provide: AdminApi, useValue: api },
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

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const input = (id: string) => el().querySelector<HTMLInputElement>(`#${id}`)!;
const errorOf = (id: string) => text(el().querySelector(`#${id}-error`));
const submitButton = () => el().querySelector<HTMLButtonElement>('.submit button')!;
const url = () => TestBed.inject(Router).url;

async function type(id: string, value: string): Promise<void> {
  const field = input(id);
  field.value = value;
  field.dispatchEvent(new Event('input'));
  field.dispatchEvent(new Event('blur'));
  await stable();
}

async function addAmenity(value: string): Promise<KeyboardEvent> {
  const field = input('hotel-amenities');
  field.value = value;
  field.dispatchEvent(new Event('input'));
  const enter = new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true, cancelable: true });
  field.dispatchEvent(enter);
  await stable();
  return enter;
}

async function submit(): Promise<void> {
  submitButton().click();
  await stable();
}

async function answerGet(value: AdminHotel): Promise<void> {
  const call = api.gets.at(-1)!;
  call.next(value);
  call.complete();
  await stable();
}

async function failGet(error: unknown): Promise<void> {
  api.gets.at(-1)!.error(error);
  await stable();
}

async function answerSave(value: AdminHotel): Promise<void> {
  const call = api.saves.at(-1)!;
  call.next(value);
  call.complete();
  await stable();
}

async function failSave(error: unknown): Promise<void> {
  api.saves.at(-1)!.error(error);
  await stable();
}

describe('AdminHotelFormPage', () => {
  describe('create', () => {
    it('shows an empty form with labelled fields, no status and a cancel link', async () => {
      await open('/admin/hotels/new');
      expect(api.getHotel).not.toHaveBeenCalled();
      expect(text(el().querySelector('h1'))).toBe('New hotel');
      for (const id of ['hotel-name', 'hotel-city', 'hotel-address', 'hotel-stars', 'hotel-amenities', 'hotel-lat', 'hotel-lon']) {
        expect(input(id), id).not.toBeNull();
        expect(el().querySelector(`label[for="${id}"]`), id).not.toBeNull();
      }
      expect(el().querySelector('[name="status"]')).toBeNull();
      expect(text(submitButton())).toBe('Create hotel');
      const cancel = el().querySelector<HTMLAnchorElement>('a.cancel')!;
      expect(text(cancel)).toBe('Cancel');
      expect(cancel.getAttribute('href')).toBe('/admin/hotels');
    });

    it('creates the hotel with trimmed values and no status, then goes to its room types', async () => {
      await open('/admin/hotels/new');
      await type('hotel-name', '  Riad Yasmine  ');
      await type('hotel-city', ' Fès ');
      await type('hotel-address', '   ');
      await type('hotel-stars', '4');
      const enter = await addAmenity('  wifi ');
      expect(enter.defaultPrevented).toBe(true);
      await addAmenity('pool');
      await type('hotel-lat', '34.0331');
      await type('hotel-lon', '-5.0003');
      await submit();

      expect(api.createHotel).toHaveBeenCalledTimes(1);
      expect(api.createHotel).toHaveBeenCalledWith({
        name: 'Riad Yasmine',
        city: 'Fès',
        stars: 4,
        amenities: ['wifi', 'pool'],
        lat: 34.0331,
        lon: -5.0003,
      });
      await answerSave(hotel({ id: 'h-9' }));
      expect(url()).toBe('/admin/hotels/h-9/room-types');
    });

    it('leaves out the optional fields left empty', async () => {
      await open('/admin/hotels/new');
      await type('hotel-name', 'Dar Atlas');
      await type('hotel-city', 'Marrakech');
      await submit();
      expect(api.createHotel).toHaveBeenCalledWith({ name: 'Dar Atlas', city: 'Marrakech', amenities: [] });
    });

    it('does not call the API with invalid input and says what to fix', async () => {
      await open('/admin/hotels/new');
      await type('hotel-name', '   ');
      await type('hotel-city', 'Fès');
      await type('hotel-stars', '6');
      await type('hotel-lat', '91');
      await type('hotel-lon', '-5.1234567');
      await submit();

      expect(api.createHotel).not.toHaveBeenCalled();
      expect(errorOf('hotel-name')).toBe('Fill in this field.');
      expect(errorOf('hotel-stars')).toBe('Enter a number from 1 to 5.');
      expect(errorOf('hotel-lat')).toBe('Enter a number from -90 to 90.');
      expect(errorOf('hotel-lon')).toBe('Use at most 6 decimal places.');
      expect(errorOf('hotel-city')).toBe('');
      expect(input('hotel-name').getAttribute('aria-invalid')).toBe('true');
      expect(input('hotel-name').getAttribute('aria-describedby')).toContain('hotel-name-error');
      expect(document.activeElement).toBe(input('hotel-name'));
    });

    it('shows required errors only after the field is touched or the form submitted', async () => {
      await open('/admin/hotels/new');
      expect(errorOf('hotel-name')).toBe('');
      expect(errorOf('hotel-city')).toBe('');
      await submit();
      expect(errorOf('hotel-name')).toBe('Fill in this field.');
      expect(errorOf('hotel-city')).toBe('Fill in this field.');
    });

    it('checks lengths, whole stars and the amenity limits', async () => {
      await open('/admin/hotels/new');
      await type('hotel-name', 'x'.repeat(201));
      await type('hotel-city', 'x'.repeat(200));
      await type('hotel-address', 'x'.repeat(501));
      await type('hotel-stars', '3.5');
      await addAmenity('y'.repeat(51));
      await submit();
      expect(api.createHotel).not.toHaveBeenCalled();
      expect(errorOf('hotel-name')).toBe('Use at most 200 characters.');
      expect(errorOf('hotel-city')).toBe('');
      expect(errorOf('hotel-address')).toBe('Use at most 500 characters.');
      expect(errorOf('hotel-stars')).toBe('Enter a whole number.');
      expect(errorOf('hotel-amenities')).toBe('Keep each amenity to 50 characters or fewer.');
    });

    it('disables the button while saving and sends one request for two clicks', async () => {
      await open('/admin/hotels/new');
      await type('hotel-name', 'Dar Atlas');
      await type('hotel-city', 'Marrakech');
      await submit();
      expect(submitButton().disabled).toBe(true);
      expect(text(submitButton())).toBe('Saving…');
      await submit();
      el().querySelector('form')!.dispatchEvent(new Event('submit'));
      await stable();
      expect(api.createHotel).toHaveBeenCalledTimes(1);
    });

    it('shows the server field and general errors, and lets the admin try again', async () => {
      await open('/admin/hotels/new');
      await type('hotel-name', 'Dar Atlas');
      await type('hotel-city', 'Marrakech');
      await submit();
      await failSave(
        new AdminValidationError({ name: 'name already used', 'amenities[0]': 'must not be blank' }, [
          'Something else is wrong',
        ]),
      );

      expect(errorOf('hotel-name')).toBe('name already used');
      expect(errorOf('hotel-amenities')).toBe('must not be blank');
      const general = el().querySelector('.form-errors')!;
      expect(text(general)).toContain('The hotel was not saved. Fix what is shown and try again.');
      expect(text(general)).toContain('Something else is wrong');
      expect(submitButton().disabled).toBe(false);
      expect(text(submitButton())).toBe('Create hotel');
      expect(url()).toBe('/admin/hotels/new');

      // Editing the field clears its server error, and the form can be sent again
      await type('hotel-name', 'Dar Atlas 2');
      expect(errorOf('hotel-name')).toBe('');
    });

    it('links the amenities input to its hint, and to its error when invalid', async () => {
      await open('/admin/hotels/new');
      const amenities = input('hotel-amenities');
      expect(amenities.getAttribute('aria-describedby')).toBe('hotel-amenities-hint');
      expect(amenities.getAttribute('aria-invalid')).toBeNull();

      await addAmenity('y'.repeat(51));
      await submit();
      expect(amenities.getAttribute('aria-describedby')).toBe('hotel-amenities-hint hotel-amenities-error');
      expect(amenities.getAttribute('aria-invalid')).toBe('true');
      expect(el().querySelector('#hotel-amenities-error')).not.toBeNull();
    });

    it('links the amenities input to a server error on amenities', async () => {
      await open('/admin/hotels/new');
      await type('hotel-name', 'Dar Atlas');
      await type('hotel-city', 'Marrakech');
      await addAmenity('wifi');
      await submit();
      await failSave(new AdminValidationError({ amenities: 'size must be between 0 and 50' }, []));
      const amenities = input('hotel-amenities');
      expect(errorOf('hotel-amenities')).toBe('size must be between 0 and 50');
      expect(amenities.getAttribute('aria-describedby')).toContain('hotel-amenities-error');
      expect(amenities.getAttribute('aria-invalid')).toBe('true');
    });

    it('puts a server error for an unknown field among the general errors', async () => {
      await open('/admin/hotels/new');
      await type('hotel-name', 'Dar Atlas');
      await type('hotel-city', 'Marrakech');
      await submit();
      await failSave(new AdminValidationError({ owner: 'not allowed' }, []));
      expect(text(el().querySelector('.form-errors'))).toContain('not allowed');
    });

    it('stays saving until the navigation after a create settles, so a second submit sends nothing', async () => {
      await open('/admin/hotels/new');
      holdRoomTypes = true;
      await type('hotel-name', 'Dar Atlas');
      await type('hotel-city', 'Marrakech');
      await submit();
      // No whenStable while the navigation is held: it would wait for that navigation
      const save = api.saves[0];
      save.next(hotel({ id: 'h-9' }));
      save.complete();
      // Wait (a few ticks at most) for the router to reach the held guard
      for (let tick = 0; tick < 20 && !releaseRoomTypes; tick++) {
        await new Promise((resolve) => setTimeout(resolve));
      }
      harness.fixture.detectChanges();
      expect(releaseRoomTypes).toBeDefined();
      expect(submitButton().disabled).toBe(true);
      submitButton().click();
      el().querySelector('form')!.dispatchEvent(new Event('submit'));
      expect(api.createHotel).toHaveBeenCalledTimes(1);

      releaseRoomTypes!();
      await stable();
      expect(url()).toBe('/admin/hotels/h-9/room-types');
    });

    it('drops a save still on its way when the admin leaves the page', async () => {
      await open('/admin/hotels/new');
      await type('hotel-name', 'Dar Atlas');
      await type('hotel-city', 'Marrakech');
      await submit();
      await TestBed.inject(Router).navigateByUrl('/admin/hotels');
      await stable();
      expect(api.saves[0].observed).toBe(false);
      await answerSave(hotel({ id: 'h-9' }));
      expect(url()).toBe('/admin/hotels');
    });

    it('lists a server error on the status among the general errors', async () => {
      await open('/admin/hotels/h-1');
      await answerGet(hotel());
      await submit();
      await failSave(new AdminValidationError({ status: 'must not be null' }, []));
      expect(text(el().querySelector('.form-errors'))).toContain('status: must not be null');
    });

    it('blocks the submit when a number field holds text the browser cannot read as a number', async () => {
      await open('/admin/hotels/h-1');
      await answerGet(hotel());
      for (const id of ['hotel-stars', 'hotel-lat', 'hotel-lon']) {
        const field = input(id);
        Object.defineProperty(field, 'validity', { configurable: true, value: { badInput: true } });
        await type(id, '');
      }
      await submit();
      expect(api.updateHotel).not.toHaveBeenCalled();
      expect(errorOf('hotel-stars')).toBe('Enter a number.');
      expect(errorOf('hotel-lat')).toBe('Enter a number.');
      expect(errorOf('hotel-lon')).toBe('Enter a number.');

      // Cleared (or fixed): the error goes and the hotel can be saved
      for (const id of ['hotel-stars', 'hotel-lat', 'hotel-lon']) {
        Object.defineProperty(input(id), 'validity', { configurable: true, value: { badInput: false } });
        await type(id, '');
      }
      expect(errorOf('hotel-lat')).toBe('');
      await submit();
      expect(api.updateHotel).toHaveBeenCalledTimes(1);
    });

    it('says the save failed on any other error and re-enables the button', async () => {
      await open('/admin/hotels/new');
      await type('hotel-name', 'Dar Atlas');
      await type('hotel-city', 'Marrakech');
      await submit();
      await failSave(new HttpErrorResponse({ status: 500 }));
      expect(text(el().querySelector('.form-errors'))).toBe(
        'The hotel could not be saved. Check your connection and try again.',
      );
      expect(submitButton().disabled).toBe(false);
      await submit();
      expect(api.createHotel).toHaveBeenCalledTimes(2);
      expect(text(el().querySelector('.form-errors'))).toBe('');
    });
  });

  describe('edit', () => {
    it('shows a skeleton, then the form prefilled from the hotel', async () => {
      await open('/admin/hotels/h-1');
      expect(api.getHotel).toHaveBeenCalledWith('h-1');
      expect(text(el().querySelector('h1'))).toBe('Edit hotel');
      expect(el().querySelector('.form-skeleton')?.getAttribute('aria-hidden')).toBe('true');
      expect(el().querySelector('form')).toBeNull();
      expect(text(el().querySelector('[role="status"]'))).toBe('Loading the hotel…');

      await answerGet(hotel({ status: 'INACTIVE' }));
      expect(el().querySelector('.form-skeleton')).toBeNull();
      expect(input('hotel-name').value).toBe('Riad Yasmine');
      expect(input('hotel-city').value).toBe('Fès');
      expect(input('hotel-address').value).toBe('12 Derb Sidi');
      expect(input('hotel-stars').value).toBe('4');
      expect(input('hotel-lat').value).toBe('34.0331');
      expect(input('hotel-lon').value).toBe('-5.0003');
      expect(text(el().querySelector('.field-amenities'))).toContain('wifi');
      expect(text(el().querySelector('.field-amenities'))).toContain('pool');
      expect(input('hotel-status-inactive').checked).toBe(true);
      expect(text(el().querySelector('label[for="hotel-status-active"]'))).toBe('Active (listed)');
      expect(text(el().querySelector('label[for="hotel-status-inactive"]'))).toBe('Inactive (hidden from guests)');
      expect(text(submitButton())).toBe('Save changes');
    });

    it('saves with the status and goes back to the list', async () => {
      await open('/admin/hotels/h-1');
      await answerGet(hotel({ address: null, stars: null, amenities: [], lat: null, lon: null }));
      await type('hotel-name', ' Riad Yasmine & Spa ');
      input('hotel-status-inactive').click();
      await stable();
      await submit();

      expect(api.updateHotel).toHaveBeenCalledWith('h-1', {
        name: 'Riad Yasmine & Spa',
        city: 'Fès',
        amenities: [],
        status: 'INACTIVE',
      });
      await answerSave(hotel());
      expect(url()).toBe('/admin/hotels');
    });

    it('says the hotel was not found and links back to the list', async () => {
      await open('/admin/hotels/h-404');
      await failGet(new AdminNotFoundError());
      expect(el().querySelector('form')).toBeNull();
      expect(text(el().querySelector('h1'))).toBe('Hotel not found');
      const back = el().querySelector<HTMLAnchorElement>('a.back')!;
      expect(text(back)).toBe('Back to my hotels');
      expect(back.getAttribute('href')).toBe('/admin/hotels');
    });

    it('says the hotel could not be loaded and retries on demand', async () => {
      await open('/admin/hotels/h-1');
      await failGet(new HttpErrorResponse({ status: 503 }));
      expect(text(el().querySelector('.notice'))).toBe(
        'This hotel could not be loaded. Check your connection and try again.',
      );
      el().querySelector<HTMLButtonElement>('.retry button')!.click();
      await stable();
      expect(api.getHotel).toHaveBeenCalledTimes(2);
      expect(el().querySelector('.form-skeleton')).not.toBeNull();
      await answerGet(hotel());
      expect(input('hotel-name').value).toBe('Riad Yasmine');
    });

    it('keeps the edits when the save answers 404, says it failed and lets the admin try again', async () => {
      await open('/admin/hotels/h-1');
      await answerGet(hotel());
      await type('hotel-name', 'Riad Yasmine & Spa');
      await submit();
      await failSave(new AdminNotFoundError());
      expect(text(el().querySelector('h1'))).toBe('Edit hotel');
      expect(input('hotel-name').value).toBe('Riad Yasmine & Spa');
      expect(text(el().querySelector('.form-errors'))).toBe(
        'The hotel could not be saved. Check your connection and try again.',
      );
      expect(submitButton().disabled).toBe(false);
    });

    it('speaks French', async () => {
      await open('/admin/hotels/h-1', 'fr');
      await answerGet(hotel());
      expect(text(el().querySelector('h1'))).toBe("Modifier l'hôtel");
      expect(text(el().querySelector('label[for="hotel-status-inactive"]'))).toBe('Inactif (masqué aux voyageurs)');
      expect(text(submitButton())).toBe('Enregistrer');
    });
  });
});
