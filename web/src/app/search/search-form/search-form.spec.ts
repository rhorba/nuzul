import { ApplicationInitStatus } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { PrimeNG, providePrimeNG } from 'primeng/config';
import { Observable, of, throwError } from 'rxjs';
import { SearchApi } from '../../core/api/search.api';
import { provideI18n } from '../../core/i18n/i18n.providers';
import { LANG_STORAGE_KEY, LanguageService } from '../../core/i18n/language.service';
import { PRIME_LOCALES } from '../../core/i18n/prime-locale';
import { SearchCriteria, StayCriteria, addDays, todayIn } from '../search-criteria';
import { SearchForm, dateFromIso, isoFromDate } from './search-form';

class FakeSearchApi {
  next: Observable<string[]> = of(['Agadir', 'Fès']);
  readonly cities = vi.fn(() => this.next);
}

const TODAY = todayIn();
const IN_A_WEEK = addDays(TODAY, 7);
const IN_TEN_DAYS = addDays(TODAY, 10);

let api: FakeSearchApi;

async function setUp(initial?: SearchCriteria): Promise<{ fixture: ComponentFixture<SearchForm>; el: HTMLElement }> {
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, 'en');
  api = new FakeSearchApi();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      ...provideI18n(),
      providePrimeNG(),
      { provide: SearchApi, useValue: api },
    ],
  });
  await TestBed.inject(ApplicationInitStatus).donePromise;
  const fixture = TestBed.createComponent(SearchForm);
  if (initial) {
    fixture.componentRef.setInput('initial', initial);
  }
  await fixture.whenStable();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

function form(fixture: ComponentFixture<SearchForm>) {
  return fixture.componentInstance['form'];
}

async function submit(fixture: ComponentFixture<SearchForm>) {
  (fixture.nativeElement as HTMLElement).querySelector('form')!.dispatchEvent(new Event('submit'));
  await fixture.whenStable();
}

describe('date helpers', () => {
  it('convert between ISO days and local-midnight dates without shifting', () => {
    const date = dateFromIso('2026-12-27');
    expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()]).toEqual([2026, 11, 27, 0]);
    expect(isoFromDate(date)).toBe('2026-12-27');
    expect(isoFromDate(new Date(2027, 0, 5, 23, 59))).toBe('2027-01-05');
  });
});

describe('SearchForm', () => {
  it('labels every field and offers the API cities', async () => {
    const { fixture, el } = await setUp();
    for (const id of ['search-city', 'search-dates', 'search-guests', 'search-rooms']) {
      expect(el.querySelector(`label[for="${id}"]`), id).not.toBeNull();
    }
    expect(api.cities).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance['cities']()).toEqual({ status: 'ready', cities: ['Agadir', 'Fès'] });
  });

  it('shows a retry when cities fail, and retries', async () => {
    const { fixture, el } = await setUp();
    api.next = throwError(() => new Error('down'));
    fixture.componentInstance['loadCities']();
    await fixture.whenStable();
    expect(el.textContent).toContain('Cities are not available right now.');
    api.next = of(['Tanger']);
    el.querySelector<HTMLButtonElement>('.link-button')!.click();
    await fixture.whenStable();
    expect(fixture.componentInstance['cities']()).toEqual({ status: 'ready', cities: ['Tanger'] });
  });

  it('explains what is missing instead of navigating', async () => {
    const { fixture, el } = await setUp();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    await submit(fixture);
    expect(el.querySelector('[aria-live="polite"]')?.textContent).toContain('Choose a city.');
    form(fixture).patchValue({ city: 'Fès' });
    await submit(fixture);
    expect(el.textContent).toContain('Choose a check-in and a check-out date.');
    form(fixture).patchValue({ dates: [dateFromIso(IN_A_WEEK), null] });
    await submit(fixture);
    expect(el.textContent).toContain('Choose a check-in and a check-out date.');
    form(fixture).patchValue({ dates: [dateFromIso(IN_A_WEEK), dateFromIso(IN_TEN_DAYS)], rooms: 12 });
    await submit(fixture);
    expect(el.textContent).toContain('Between 1 and 9 rooms.');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('navigates to /search with the criteria in the URL and clears the error', async () => {
    const { fixture, el } = await setUp();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    await submit(fixture);
    form(fixture).setValue({
      city: 'Fès',
      dates: [dateFromIso(IN_A_WEEK), dateFromIso(IN_TEN_DAYS)],
      guests: 3,
      rooms: 2,
    });
    await submit(fixture);
    expect(navigate).toHaveBeenCalledWith(['/search'], {
      queryParams: { city: 'Fès', checkIn: IN_A_WEEK, checkOut: IN_TEN_DAYS, guests: '3', rooms: '2' },
    });
    expect(el.querySelector('[aria-live="polite"]')?.textContent?.trim()).toBe('');
  });

  it('prefills from the current search and keeps its filters on submit', async () => {
    const initial: SearchCriteria = {
      city: 'Agadir',
      checkIn: IN_A_WEEK,
      checkOut: IN_TEN_DAYS,
      guests: 4,
      rooms: 2,
      maxPrice: 900,
      stars: [5],
      amenities: ['pool'],
    };
    const { fixture } = await setUp(initial);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    expect(form(fixture).getRawValue().city).toBe('Agadir');
    expect(form(fixture).getRawValue().guests).toBe(4);
    form(fixture).patchValue({ city: 'Fès' });
    await submit(fixture);
    expect(navigate).toHaveBeenCalledWith(['/search'], {
      queryParams: {
        city: 'Fès',
        checkIn: IN_A_WEEK,
        checkOut: IN_TEN_DAYS,
        guests: '4',
        rooms: '2',
        maxPrice: '900',
        stars: ['5'],
        amenities: ['pool'],
      },
    });
  });

  it('limits departure to 30 nights once arrival is picked, else to the booking window', async () => {
    const { fixture } = await setUp();
    const maxDate = () => isoFromDate(fixture.componentInstance['maxDate']());
    expect(isoFromDate(fixture.componentInstance['minDate'])).toBe(TODAY);
    expect(maxDate()).toBe(addDays(TODAY, 179 + 30));
    form(fixture).patchValue({ dates: [dateFromIso(IN_A_WEEK), null] });
    expect(maxDate()).toBe(addDays(IN_A_WEEK, 30));
    form(fixture).patchValue({ dates: [dateFromIso(IN_A_WEEK), dateFromIso(IN_TEN_DAYS)] });
    expect(maxDate()).toBe(addDays(TODAY, 179 + 30));
  });
});

describe('SearchForm, stay only (hotel page)', () => {
  async function setUpStay(stay?: StayCriteria) {
    localStorage.clear();
    localStorage.setItem(LANG_STORAGE_KEY, 'en');
    api = new FakeSearchApi();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), ...provideI18n(), providePrimeNG(), { provide: SearchApi, useValue: api }],
    });
    await TestBed.inject(ApplicationInitStatus).donePromise;
    const fixture = TestBed.createComponent(SearchForm);
    fixture.componentRef.setInput('stayOnly', true);
    if (stay) {
      fixture.componentRef.setInput('stay', stay);
    }
    const emitted: StayCriteria[] = [];
    fixture.componentInstance.stayChange.subscribe((value) => emitted.push(value));
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement, emitted };
  }

  it('has no city field and never loads the cities', async () => {
    const { el } = await setUpStay();
    expect(el.querySelector('#search-city')).toBeNull();
    expect(el.querySelector('label[for="search-dates"]')).not.toBeNull();
    expect(api.cities).not.toHaveBeenCalled();
    expect(el.querySelector('button[type="submit"]')?.textContent?.trim()).toBe('Update stay');
  });

  it('prefills the stay and emits the edited stay instead of navigating', async () => {
    const { fixture, emitted } = await setUpStay({ checkIn: IN_A_WEEK, checkOut: IN_TEN_DAYS, guests: 4, rooms: 2 });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    expect(form(fixture).getRawValue()).toMatchObject({ guests: 4, rooms: 2 });
    form(fixture).patchValue({ guests: 30 });
    await submit(fixture);
    expect(emitted).toEqual([{ checkIn: IN_A_WEEK, checkOut: IN_TEN_DAYS, guests: 30, rooms: 2 }]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('explains an invalid stay with the same messages and emits nothing', async () => {
    const { fixture, el, emitted } = await setUpStay();
    await submit(fixture);
    expect(el.querySelector('[aria-live="polite"]')?.textContent).toContain('Choose a check-in and a check-out date.');
    form(fixture).patchValue({ dates: [dateFromIso(IN_A_WEEK), dateFromIso(IN_TEN_DAYS)], guests: 31 });
    await submit(fixture);
    expect(el.textContent).toContain('Between 1 and 30 guests.');
    expect(emitted).toEqual([]);
  });
});

describe('PrimeLocaleSync', () => {
  it("follows the app language for PrimeNG's own texts", async () => {
    await setUp();
    const prime = TestBed.inject(PrimeNG);
    TestBed.tick();
    expect(prime.translation.monthNames).toEqual(PRIME_LOCALES.en.monthNames);
    await TestBed.inject(LanguageService).use('fr');
    TestBed.tick();
    expect(prime.translation.monthNames).toEqual(PRIME_LOCALES.fr.monthNames);
    expect(prime.translation.firstDayOfWeek).toBe(1);
  });
});
