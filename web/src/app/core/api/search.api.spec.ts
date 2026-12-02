import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { SearchCriteria } from '../../search/search-criteria';
import { APP_CONFIG } from '../config/app-config';
import { ApiContractError, PAGE_SIZE, SearchApi, toCities, toSearchPage } from './search.api';

const item = {
  hotelId: 'h1',
  name: 'Riad Yasmine',
  city: 'Marrakech',
  stars: 4,
  amenities: ['wifi', 'pool'],
  roomTypeId: 'rt1',
  stayTotalMad: 1250,
  nightlyFromMad: 416.67,
};

const criteria: SearchCriteria = {
  city: 'Fès',
  checkIn: '2026-12-27',
  checkOut: '2026-12-30',
  guests: 2,
  rooms: 1,
  maxPrice: 900,
  stars: [4, 5],
  amenities: ['pool'],
};

describe('response mapping', () => {
  it('maps a search page', () => {
    expect(toSearchPage({ items: [item], page: 0, size: 20, hasMore: true, degraded: false })).toEqual({
      items: [item],
      page: 0,
      hasMore: true,
      degraded: false,
    });
  });

  it('treats stars outside 1–5 or not whole as unrated', () => {
    for (const stars of [0, -1, 6, 2.5, 1e9]) {
      expect(toSearchPage({ items: [{ ...item, stars }], page: 0 }).items[0].stars).toBeNull();
    }
  });

  it('treats missing optional fields safely', () => {
    const page = toSearchPage({ items: [{ ...item, stars: undefined, amenities: undefined }], page: 1 });
    expect(page.items[0].stars).toBeNull();
    expect(page.items[0].amenities).toEqual([]);
    expect(page.hasMore).toBe(false);
    expect(page.degraded).toBe(false);
  });

  it.each(['hotelId', 'name', 'city', 'roomTypeId', 'stayTotalMad', 'nightlyFromMad'] as const)(
    'refuses an item without %s',
    (field) => {
      expect(() => toSearchPage({ items: [{ ...item, [field]: undefined }], page: 0 })).toThrow(ApiContractError);
    },
  );

  it('refuses a page without items or page number', () => {
    expect(() => toSearchPage({ page: 0 })).toThrow('"items" missing');
    expect(() => toSearchPage({ items: [] })).toThrow('"page" missing');
  });

  it('maps cities and refuses a body without them', () => {
    expect(toCities({ cities: ['Agadir', 'Fès'] })).toEqual(['Agadir', 'Fès']);
    expect(() => toCities({})).toThrow(ApiContractError);
  });
});

describe('SearchApi', () => {
  let http: HttpTestingController;
  let api: SearchApi;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: { oidcIssuer: 'http://kc', oidcClientId: 'web', apiBaseUrl: '/api' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(SearchApi);
  });

  afterEach(() => http.verify());

  it('GETs the cities', async () => {
    const result = firstValueFrom(api.cities());
    http.expectOne('/api/v1/cities').flush({ cities: ['Agadir'] });
    await expect(result).resolves.toEqual(['Agadir']);
  });

  it('GETs a search page with repeated filter keys, page and size', async () => {
    const result = firstValueFrom(api.search(criteria, 2));
    const req = http.expectOne((r) => r.url === '/api/v1/search');
    expect(req.request.method).toBe('GET');
    const p = req.request.params;
    expect(p.get('city')).toBe('Fès');
    expect(p.get('checkIn')).toBe('2026-12-27');
    expect(p.get('checkOut')).toBe('2026-12-30');
    expect(p.get('guests')).toBe('2');
    expect(p.get('rooms')).toBe('1');
    expect(p.get('maxPrice')).toBe('900');
    expect(p.has('minPrice')).toBe(false);
    expect(p.getAll('stars')).toEqual(['4', '5']);
    expect(p.getAll('amenities')).toEqual(['pool']);
    expect(p.get('page')).toBe('2');
    expect(p.get('size')).toBe(String(PAGE_SIZE));
    // the city with an accent is percent-encoded on the wire
    expect(req.request.urlWithParams).toContain('city=F%C3%A8s');
    req.flush({ items: [item], page: 2, size: 20, hasMore: false, degraded: true });
    await expect(result).resolves.toMatchObject({ page: 2, degraded: true });
  });
});
