import { HttpErrorResponse } from '@angular/common/http';
import { ApplicationInitStatus, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { Subject, of } from 'rxjs';
import { ApiContractError, HotelResult, SearchApi, SearchPage } from '../../core/api/search.api';
import { provideI18n } from '../../core/i18n/i18n.providers';
import { LANG_STORAGE_KEY, LanguageService } from '../../core/i18n/language.service';
import { SearchCriteria, addDays, todayIn } from '../../search/search-criteria';
import { PRICE_DEBOUNCE_MS, SearchFilters } from '../../search/search-filters/search-filters';
import { formatDateRange } from '../../search/stay-format';
import { SearchResultsPage } from './search.page';

interface Call {
  readonly criteria: SearchCriteria;
  readonly page: number;
  readonly response: Subject<SearchPage>;
}

/** Each search returns a Subject the test answers when it wants, so request timing (and staleness) is controlled. */
class FakeSearchApi {
  readonly calls: Call[] = [];
  readonly cities = vi.fn(() => of(['Agadir', 'Fès']));
  readonly search = vi.fn((criteria: SearchCriteria, page: number) => {
    const response = new Subject<SearchPage>();
    this.calls.push({ criteria, page, response });
    return response;
  });

  last(): Call {
    return this.calls[this.calls.length - 1];
  }
}

@Component({ template: '' })
class Blank {}

const CHECK_IN = addDays(todayIn(), 7);
const CHECK_OUT = addDays(todayIn(), 10);
const STAY = `city=F%C3%A8s&checkIn=${CHECK_IN}&checkOut=${CHECK_OUT}&guests=2&rooms=1`;

function hotels(count: number, from = 0): HotelResult[] {
  return Array.from({ length: count }, (_, i) => ({
    hotelId: `h-${from + i}`,
    name: `Hotel ${from + i}`,
    city: 'Fès',
    stars: 3,
    amenities: ['wifi'],
    roomTypeId: `rt-${from + i}`,
    stayTotalMad: 900 + i,
    nightlyFromMad: 300,
  }));
}

function page(items: HotelResult[], options: Partial<Omit<SearchPage, 'items'>> = {}): SearchPage {
  return { items, page: 0, hasMore: false, degraded: false, ...options };
}

let api: FakeSearchApi;
let harness: RouterTestingHarness;

async function open(url: string, lang: 'fr' | 'en' = 'en'): Promise<HTMLElement> {
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, lang);
  api = new FakeSearchApi();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: '', component: Blank },
        { path: 'search', component: SearchResultsPage },
      ]),
      ...provideI18n(),
      providePrimeNG(),
      { provide: SearchApi, useValue: api },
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

async function answer(call: Call, result: SearchPage): Promise<void> {
  call.response.next(result);
  call.response.complete();
  await stable();
}

async function fail(call: Call, error: unknown): Promise<void> {
  call.response.error(error);
  await stable();
}

const text = (node: Element | null | undefined) =>
  node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const status = () => text(el().querySelector('[role="status"]'));
const cards = () => Array.from(el().querySelectorAll('app-hotel-card h2')).map(text);
const button = (selector: string) => el().querySelector<HTMLButtonElement>(`${selector} button`)!;
const url = () => decodeURIComponent(TestBed.inject(Router).url);

function filters(): SearchFilters {
  return harness.fixture.debugElement.query(By.directive(SearchFilters))
    .componentInstance as SearchFilters;
}

async function check(id: string): Promise<void> {
  el().querySelector<HTMLInputElement>(`#${id}`)!.click();
  await stable();
}

describe('SearchResultsPage', () => {
  describe('reading the URL', () => {
    it('parses the query (repeated keys as lists) and searches page 0 with it', async () => {
      await open(`/search?${STAY}&stars=5&stars=4&amenities=pool&amenities=wifi&maxPrice=800`);
      expect(api.search).toHaveBeenCalledTimes(1);
      expect(api.last().page).toBe(0);
      expect(api.last().criteria).toEqual({
        city: 'Fès',
        checkIn: CHECK_IN,
        checkOut: CHECK_OUT,
        guests: 2,
        rooms: 1,
        maxPrice: 800,
        stars: [4, 5],
        amenities: ['wifi', 'pool'],
      });
    });

    it('never calls the API for an unusable stay and says why, with a way home', async () => {
      const yesterday = addDays(todayIn(), -1);
      await open(`/search?city=F%C3%A8s&checkIn=${yesterday}&checkOut=${CHECK_OUT}`);
      expect(api.search).not.toHaveBeenCalled();
      expect(text(el().querySelector('h1'))).toBe('Search results');
      expect(text(el().querySelector('.invalid p-message'))).toContain(
        'Check-in cannot be in the past.',
      );
      expect(el().querySelector('.invalid a')!.getAttribute('href')).toBe('/');
      expect(el().querySelector('app-search-form form')).not.toBeNull();
      expect(el().querySelector('app-search-filters')).toBeNull();
    });

    it('cancels a running search when the URL becomes unusable', async () => {
      await open(`/search?${STAY}`);
      const first = api.last();
      await harness.navigateByUrl('/search?city=');
      await answer(first, page(hotels(2)));
      expect(api.search).toHaveBeenCalledTimes(1);
      expect(el().querySelector('app-hotel-card')).toBeNull();
      expect(text(el())).toContain('Choose a city.');
    });
  });

  describe('header', () => {
    it('shows the city heading, the prefilled search form and the stay summary in English', async () => {
      await open(`/search?city=F%C3%A8s&checkIn=${CHECK_IN}&checkOut=${CHECK_OUT}&guests=3`);
      expect(text(el().querySelector('h1'))).toBe('Hotels in Fès');
      expect(text(el().querySelector('.summary'))).toBe(
        `3 nights, ${formatDateRange(CHECK_IN, CHECK_OUT, 'en')} · Fès`.replace(/\s+/g, ' '),
      );
      const form = harness.fixture.debugElement.query(By.css('app-search-form')).componentInstance;
      expect(form.initial()).toMatchObject({ city: 'Fès', guests: 3 });
    });

    it('re-formats the summary when the language switches to French', async () => {
      await open(`/search?${STAY}`);
      await TestBed.inject(LanguageService).use('fr');
      await stable();
      expect(text(el().querySelector('h1'))).toBe('Hôtels à Fès');
      expect(text(el().querySelector('.summary'))).toBe(
        `3 nuits, ${formatDateRange(CHECK_IN, CHECK_OUT, 'fr')} · Fès`.replace(/\s+/g, ' '),
      );
    });

    it('uses the singular for a one-night stay', async () => {
      await open(`/search?city=Agadir&checkIn=${CHECK_IN}&checkOut=${addDays(CHECK_IN, 1)}`);
      expect(text(el().querySelector('.summary'))).toMatch(/^1 night, /);
    });
  });

  describe('loading and results', () => {
    it('shows busy skeleton cards first, then one card per hotel and the count', async () => {
      await open(`/search?${STAY}`);
      expect(status()).toBe('Searching for hotels…');
      const busy = el().querySelector('.results-list')!;
      expect(busy.getAttribute('aria-busy')).toBe('true');
      expect(busy.querySelectorAll('p-skeleton').length).toBeGreaterThan(0);

      await answer(api.last(), page(hotels(2)));
      expect(cards()).toEqual(['Hotel 0', 'Hotel 1']);
      expect(el().querySelector('.results-list')!.getAttribute('aria-busy')).toBe('false');
      expect(el().querySelector('p-skeleton')).toBeNull();
      expect(status()).toBe('2 hotels');
      expect(el().querySelector('.load-more')).toBeNull();
      expect(el().querySelector('.degraded')).toBeNull();
    });

    it('announces a single hotel in the singular', async () => {
      await open(`/search?${STAY}`);
      await answer(api.last(), page(hotels(1)));
      expect(status()).toBe('1 hotel');
    });

    it('loads the next page, appends it and moves focus to the first new hotel', async () => {
      await open(`/search?${STAY}`);
      await answer(api.last(), page(hotels(20), { hasMore: true }));
      expect(status()).toBe('20 hotels shown, more available');

      button('.load-more').click();
      await stable();
      expect(api.last().page).toBe(1);
      expect(api.last().criteria).toBe(api.calls[0].criteria);
      expect(button('.load-more').disabled).toBe(true);
      expect(cards()).toHaveLength(20);

      await answer(api.last(), page(hotels(5, 20), { page: 1 }));
      expect(cards()).toHaveLength(25);
      expect(cards()[20]).toBe('Hotel 20');
      expect(status()).toBe('25 hotels');
      expect(el().querySelector('.load-more')).toBeNull();
      expect(document.activeElement?.id).toBe('result-20');
    });

    it('does not show a hotel twice when pages overlap', async () => {
      await open(`/search?${STAY}`);
      await answer(api.last(), page(hotels(20), { hasMore: true }));
      button('.load-more').click();
      await stable();
      await answer(api.last(), page(hotels(4, 18), { page: 1 }));
      expect(cards()).toHaveLength(22);
      expect(new Set(cards()).size).toBe(22);
      expect(document.activeElement?.id).toBe('result-20');
    });

    it('never appends a page that belongs to an older query', async () => {
      await open(`/search?${STAY}`);
      await answer(api.last(), page(hotels(20), { hasMore: true }));
      button('.load-more').click();
      await stable();
      const staleMore = api.last();

      await harness.navigateByUrl(`/search?${STAY}&stars=5`);
      const fresh = api.last();
      expect(fresh.page).toBe(0);
      await answer(staleMore, page(hotels(5, 100), { page: 1 }));
      expect(el().querySelector('app-hotel-card')).toBeNull();

      await answer(fresh, page(hotels(1, 500)));
      expect(cards()).toEqual(['Hotel 500']);
    });

    it('drops the first page of a query the guest already left', async () => {
      await open(`/search?${STAY}`);
      const stale = api.last();
      await harness.navigateByUrl(`/search?${STAY}&amenities=pool`);
      const fresh = api.last();
      await answer(stale, page(hotels(3)));
      expect(status()).toBe('Searching for hotels…');
      await answer(fresh, page(hotels(1, 50)));
      expect(cards()).toEqual(['Hotel 50']);
    });

    it('warns that amenity filters may not apply when any page is degraded', async () => {
      await open(`/search?${STAY}`);
      await answer(api.last(), page(hotels(20), { hasMore: true }));
      expect(el().querySelector('.degraded')).toBeNull();
      button('.load-more').click();
      await stable();
      await answer(api.last(), page(hotels(1, 20), { page: 1, degraded: true }));
      expect(text(el().querySelector('.degraded'))).toBe(
        'Search is running in a reduced mode: amenity filters may not be applied and results are sorted by name. Try again in a few minutes for full results.',
      );
    });
  });

  describe('empty results', () => {
    it('suggests other dates when nothing is available', async () => {
      await open(`/search?${STAY}`);
      await answer(api.last(), page([]));
      expect(status()).toBe('No hotels');
      expect(text(el().querySelector('.empty'))).toContain('Try other dates or another city.');
      expect(el().querySelector('.empty-clear')).toBeNull();
    });

    it('offers to clear the filters when they are set', async () => {
      await open(`/search?${STAY}&stars=5&minPrice=100`);
      await answer(api.last(), page([]));
      expect(text(el().querySelector('.empty'))).toContain('No hotel matches these filters.');
      button('.empty-clear').click();
      await stable();
      expect(url()).toBe(
        `/search?city=Fès&checkIn=${CHECK_IN}&checkOut=${CHECK_OUT}&guests=2&rooms=1`,
      );
      expect(api.last().criteria).toMatchObject({ stars: [], amenities: [] });
      expect(api.last().criteria.minPrice).toBeUndefined();
    });

    it('offers the next page instead of "no hotels" when a page is empty but more exist', async () => {
      await open(`/search?${STAY}&minPrice=900`);
      await answer(api.last(), page([], { hasMore: true }));
      expect(status()).toBe('No hotels on this page, more available');
      expect(el().querySelector('.empty')).toBeNull();
      expect(el().querySelector('app-hotel-card')).toBeNull();

      button('.load-more').click();
      await stable();
      expect(api.last().page).toBe(1);
      await answer(api.last(), page(hotels(2, 40), { page: 1 }));
      expect(cards()).toEqual(['Hotel 40', 'Hotel 41']);
      expect(status()).toBe('2 hotels');
      expect(el().querySelector('.load-more')).toBeNull();
      expect(document.activeElement?.id).toBe('result-0');
    });

    it('keeps offering more across consecutive empty pages and gives focus back to the button', async () => {
      await open(`/search?${STAY}&minPrice=900`);
      await answer(api.last(), page([], { hasMore: true }));
      button('.load-more').click();
      await stable();
      await answer(api.last(), page([], { page: 1, hasMore: true }));
      expect(status()).toBe('No hotels on this page, more available');
      expect(el().querySelector('.empty')).toBeNull();
      expect(document.activeElement).toBe(button('.load-more'));

      button('.load-more').click();
      await stable();
      expect(api.last().page).toBe(2);
      await answer(api.last(), page(hotels(1, 60), { page: 2 }));
      expect(cards()).toEqual(['Hotel 60']);
      expect(document.activeElement?.id).toBe('result-0');
    });

    it('says "no hotels" once the last page is also empty', async () => {
      await open(`/search?${STAY}&minPrice=900`);
      await answer(api.last(), page([], { hasMore: true }));
      button('.load-more').click();
      await stable();
      await answer(api.last(), page([], { page: 1 }));
      expect(status()).toBe('No hotels');
      expect(text(el().querySelector('.empty'))).toContain('No hotel matches these filters.');
      expect(el().querySelector('.load-more')).toBeNull();
    });

    it('announces the empty page with more in French', async () => {
      await open(`/search?${STAY}`, 'fr');
      await answer(api.last(), page([], { hasMore: true }));
      expect(status()).toBe('Aucun hôtel sur cette page, d’autres sont disponibles');
    });
  });

  describe('errors', () => {
    it('a 400 says the search is invalid and links home', async () => {
      await open(`/search?${STAY}`);
      await fail(api.last(), new HttpErrorResponse({ status: 400 }));
      expect(text(el().querySelector('.search-error'))).toContain('This search is not valid.');
      expect(el().querySelector('.search-error a')!.getAttribute('href')).toBe('/');
      expect(el().querySelector('.retry')).toBeNull();
      expect(status()).toBe('');
    });

    it.each([
      ['a server error', new HttpErrorResponse({ status: 503 })],
      ['a network error', new HttpErrorResponse({ status: 0 })],
      ['contract drift', new ApiContractError('search: "items" missing')],
    ])('%s says search is unavailable and Retry re-runs the same query', async (_, error) => {
      await open(`/search?${STAY}`);
      const failed = api.last();
      await fail(failed, error);
      expect(text(el().querySelector('.search-error'))).toContain(
        'Search is unavailable right now.',
      );
      button('.retry').click();
      await stable();
      expect(api.calls).toHaveLength(2);
      expect(api.last().criteria).toBe(failed.criteria);
      expect(api.last().page).toBe(0);
      await answer(api.last(), page(hotels(1)));
      expect(cards()).toEqual(['Hotel 0']);
    });

    it('a failed "load more" keeps the hotels and retries the next page', async () => {
      await open(`/search?${STAY}`);
      await answer(api.last(), page(hotels(20), { hasMore: true }));
      button('.load-more').click();
      await stable();
      await fail(api.last(), new HttpErrorResponse({ status: 500 }));
      expect(cards()).toHaveLength(20);
      expect(text(el().querySelector('.more-error'))).toBe('The next hotels could not be loaded.');
      expect(text(button('.load-more'))).toBe('Try again');

      button('.load-more').click();
      await stable();
      expect(api.last().page).toBe(1);
      await answer(api.last(), page(hotels(2, 20), { page: 1 }));
      expect(cards()).toHaveLength(22);
      expect(el().querySelector('.more-error')).toBeNull();
    });
  });

  describe('filters', () => {
    it('labels every filter input and collapses the panel behind a toggle on mobile', async () => {
      await open(`/search?${STAY}`);
      for (const id of [
        'filter-min-price',
        'filter-max-price',
        'filter-star-1',
        'filter-star-5',
        'filter-amenity-pool',
      ]) {
        expect(el().querySelector(`label[for="${id}"]`), id).not.toBeNull();
      }
      const toggle = el().querySelector<HTMLButtonElement>('.filters-toggle')!;
      const panel = el().querySelector('#filters-panel')!;
      expect(toggle.getAttribute('aria-controls')).toBe('filters-panel');
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(panel.classList.contains('open')).toBe(false);
      toggle.click();
      await stable();
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(panel.classList.contains('open')).toBe(true);
    });

    it('shows the filters from the URL', async () => {
      await open(`/search?${STAY}&stars=4&amenities=spa&minPrice=150`);
      expect(el().querySelector<HTMLInputElement>('#filter-star-4')!.checked).toBe(true);
      expect(el().querySelector<HTMLInputElement>('#filter-star-3')!.checked).toBe(false);
      expect(el().querySelector<HTMLInputElement>('#filter-amenity-spa')!.checked).toBe(true);
      expect(filters()['price'].getRawValue()).toEqual({ min: 150, max: null });
    });

    it('a checkbox puts the filter in the URL at once and reloads from page 0', async () => {
      await open(`/search?${STAY}`);
      await answer(api.last(), page(hotels(20), { hasMore: true }));
      await check('filter-star-4');
      expect(url()).toBe(
        `/search?city=Fès&checkIn=${CHECK_IN}&checkOut=${CHECK_OUT}&guests=2&rooms=1&stars=4`,
      );
      expect(api.last().page).toBe(0);
      expect(api.last().criteria.stars).toEqual([4]);
      expect(status()).toBe('Searching for hotels…');

      await check('filter-amenity-pool');
      expect(url()).toContain('&stars=4&amenities=pool');
      expect(api.last().criteria).toMatchObject({ stars: [4], amenities: ['pool'] });
      expect(api.calls).toHaveLength(3);
    });

    it('prices apply after a pause in typing, once', async () => {
      await open(`/search?${STAY}`);
      const price = filters()['price'];
      price.setValue({ min: 1, max: null });
      price.setValue({ min: 12, max: null });
      price.setValue({ min: 120, max: 450.5 });
      await stable();
      expect(api.calls).toHaveLength(1);
      await new Promise((resolve) => setTimeout(resolve, PRICE_DEBOUNCE_MS + 100));
      await stable();
      expect(url()).toContain('&minPrice=120&maxPrice=450.5');
      expect(api.calls).toHaveLength(2);
      expect(api.last().criteria).toMatchObject({ minPrice: 120, maxPrice: 450.5 });
    });

    it('refuses a minimum above the maximum with a hint instead of searching', async () => {
      await open(`/search?${STAY}`);
      filters()['price'].setValue({ min: 900, max: 100 });
      await new Promise((resolve) => setTimeout(resolve, PRICE_DEBOUNCE_MS + 100));
      await stable();
      expect(text(el().querySelector('.price-error'))).toBe(
        'The minimum must be less than or equal to the maximum.',
      );
      expect(api.calls).toHaveLength(1);
      expect(url()).not.toContain('Price');
    });

    it('"Clear filters" appears only with filters and removes them all', async () => {
      await open(`/search?${STAY}`);
      expect(el().querySelector('app-search-filters .clear')).toBeNull();
      await harness.navigateByUrl(`/search?${STAY}&stars=3&amenities=wifi&maxPrice=700`);
      button('app-search-filters .clear').click();
      await stable();
      expect(url()).toBe(
        `/search?city=Fès&checkIn=${CHECK_IN}&checkOut=${CHECK_OUT}&guests=2&rooms=1`,
      );
      expect(el().querySelector<HTMLInputElement>('#filter-star-3')!.checked).toBe(false);
      expect(el().querySelector('app-search-filters .clear')).toBeNull();
    });
  });
});
