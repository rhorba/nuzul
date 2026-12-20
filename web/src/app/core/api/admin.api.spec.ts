import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable, firstValueFrom } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import {
  AdminApi,
  AdminConflictError,
  AdminNotFoundError,
  AdminValidationError,
  HotelInput,
  HotelUpdate,
  RoomTypeInput,
  toAdminError,
  toAdminHotel,
  toAdminHotelPage,
  toAdminRoomType,
  toCalendarNight,
} from './admin.api';
import { ApiContractError } from './search.api';

const hotel = {
  id: 'h-1',
  name: 'Riad Yasmine',
  city: 'Fès',
  address: '12 Derb Sidi',
  stars: 4,
  amenities: ['wifi', 'pool'],
  lat: 34.0631,
  lon: -4.9736,
  status: 'ACTIVE' as const,
  version: 3,
};
const bareHotel = { id: 'h-2', name: 'Dar Bleue', city: 'Chefchaouen', status: 'INACTIVE' as const, version: 0 };
const hotelPage = { items: [hotel], page: 1, size: 20, total: 21 };
const roomType = { id: 'rt-1', hotelId: 'h-1', name: 'Double', capacity: 2, bedConfig: '1 queen' };

const hotelInput: HotelInput = {
  name: 'Riad Yasmine',
  city: 'Fès',
  address: '12 Derb Sidi',
  stars: 4,
  amenities: ['wifi', 'pool'],
  lat: 34.0631,
  lon: -4.9736,
};
const hotelUpdate: HotelUpdate = { ...hotelInput, status: 'INACTIVE' };
const roomTypeInput: RoomTypeInput = { name: 'Double', capacity: 2, bedConfig: '1 queen' };

function validation(errors?: unknown, detail?: string): HttpErrorResponse {
  return new HttpErrorResponse({
    status: 400,
    error: { status: 400, code: 'VALIDATION_FAILED', detail, ...(errors === undefined ? {} : { errors }) },
  });
}

describe('admin mapping', () => {
  it('maps a hotel with every field', () => {
    expect(toAdminHotel(hotel)).toEqual(hotel);
  });

  it('maps the optional fields a hotel was sent without to null, amenities to empty', () => {
    expect(toAdminHotel(bareHotel)).toEqual({
      ...bareHotel,
      address: null,
      stars: null,
      amenities: [],
      lat: null,
      lon: null,
    });
  });

  it.each(['id', 'name', 'city', 'status', 'version'] as const)('refuses a hotel without %s', (field) => {
    expect(() => toAdminHotel({ ...hotel, [field]: undefined })).toThrow(ApiContractError);
  });

  it('refuses a hotel with an unknown status', () => {
    expect(() => toAdminHotel({ ...hotel, status: 'DELETED' as never })).toThrow('"status" missing');
  });

  it('maps a page of hotels', () => {
    expect(toAdminHotelPage(hotelPage)).toEqual(hotelPage);
  });

  it.each(['items', 'page', 'size', 'total'] as const)('refuses a page without %s', (field) => {
    expect(() => toAdminHotelPage({ ...hotelPage, [field]: undefined })).toThrow(ApiContractError);
  });

  it('maps a room type, a missing bed configuration as null', () => {
    expect(toAdminRoomType(roomType)).toEqual(roomType);
    expect(toAdminRoomType({ ...roomType, bedConfig: undefined }).bedConfig).toBeNull();
  });

  it.each(['id', 'hotelId', 'name', 'capacity'] as const)('refuses a room type without %s', (field) => {
    expect(() => toAdminRoomType({ ...roomType, [field]: undefined })).toThrow(ApiContractError);
  });
});

describe('calendar mapping', () => {
  const stocked = { night: '2027-01-02', total: 5, reserved: 2, priceMad: 850.5, refundable: true };

  it('maps a stocked and priced night', () => {
    expect(toCalendarNight(stocked)).toEqual(stocked);
  });

  it('maps a night with no inventory and no rate: null and undefined alike become null', () => {
    const bare = { night: '2027-01-02', reserved: 0, total: null, priceMad: undefined } as never;
    expect(toCalendarNight(bare)).toEqual({
      night: '2027-01-02',
      total: null,
      reserved: 0,
      priceMad: null,
      refundable: null,
    });
  });

  it.each(['night', 'reserved'] as const)('refuses a night without %s', (field) => {
    expect(() => toCalendarNight({ ...stocked, [field]: undefined })).toThrow(ApiContractError);
  });
});

describe('admin error mapping', () => {
  it('maps a 400 to field errors, splitting each entry on its first ": "', () => {
    const error = toAdminError(
      validation(['name: must not be blank', 'stars: must be less than or equal to 5', 'address: a: b']),
    );
    expect(error).toBeInstanceOf(AdminValidationError);
    expect((error as AdminValidationError).fieldErrors).toEqual({
      name: 'must not be blank',
      stars: 'must be less than or equal to 5',
      address: 'a: b',
    });
    expect((error as AdminValidationError).generalErrors).toEqual([]);
  });

  it('keeps the first message of a field named twice', () => {
    const error = toAdminError(validation(['name: must not be blank', 'name: size must be between 0 and 200']));
    expect((error as AdminValidationError).fieldErrors).toEqual({ name: 'must not be blank' });
  });

  it('puts an entry without a field in the general errors', () => {
    const error = toAdminError(validation(['the stay is too long', ': no field', 'city: must not be blank']));
    expect((error as AdminValidationError).fieldErrors).toEqual({ city: 'must not be blank' });
    expect((error as AdminValidationError).generalErrors).toEqual(['the stay is too long', ': no field']);
  });

  it('uses the problem detail as the general error when the 400 lists no errors', () => {
    const error = toAdminError(validation(undefined, 'Malformed request'));
    expect(error).toBeInstanceOf(AdminValidationError);
    expect((error as AdminValidationError).fieldErrors).toEqual({});
    expect((error as AdminValidationError).generalErrors).toEqual(['Malformed request']);
  });

  it('ignores entries that are not strings and a 400 without a body', () => {
    expect((toAdminError(validation([7, 'name: x'])) as AdminValidationError).fieldErrors).toEqual({ name: 'x' });
    const bare = toAdminError(new HttpErrorResponse({ status: 400, error: null }));
    expect(bare).toBeInstanceOf(AdminValidationError);
    expect((bare as AdminValidationError).generalErrors).toEqual([]);
  });

  it('maps a 404 to a not-found error', () => {
    const error = toAdminError(new HttpErrorResponse({ status: 404, error: { code: 'HOTEL_NOT_FOUND' } }));
    expect(error).toBeInstanceOf(AdminNotFoundError);
  });

  it('maps a 409 to a conflict error with its code and the nights it names', () => {
    const error = toAdminError(
      new HttpErrorResponse({
        status: 409,
        error: { code: 'INVENTORY_BELOW_RESERVED', nights: ['2027-01-04', 7, '2027-01-02'] },
      }),
    );
    expect(error).toBeInstanceOf(AdminConflictError);
    expect((error as AdminConflictError).code).toBe('INVENTORY_BELOW_RESERVED');
    expect((error as AdminConflictError).nights).toEqual(['2027-01-04', '2027-01-02']);
  });

  it('maps a 409 without a body to a conflict error with no code and no nights', () => {
    const error = toAdminError(new HttpErrorResponse({ status: 409, error: null }));
    expect(error).toBeInstanceOf(AdminConflictError);
    expect((error as AdminConflictError).code).toBeNull();
    expect((error as AdminConflictError).nights).toEqual([]);
  });

  it.each([401, 403, 500, 0])('passes a %i on as it is', (status) => {
    const original = new HttpErrorResponse({ status });
    expect(toAdminError(original)).toBe(original);
  });

  it('passes a non-HTTP error on as it is', () => {
    const original = new ApiContractError('x');
    expect(toAdminError(original)).toBe(original);
  });
});

describe('AdminApi', () => {
  let http: HttpTestingController;
  let api: AdminApi;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: { oidcIssuer: 'http://kc', oidcClientId: 'web', apiBaseUrl: '/api' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(AdminApi);
  });

  afterEach(() => http.verify());

  it('lists one page of the admin hotels', async () => {
    const result = firstValueFrom(api.listHotels(1, 20));
    const req = http.expectOne('/api/v1/admin/hotels?page=1&size=20');
    expect(req.request.method).toBe('GET');
    req.flush(hotelPage);
    expect(await result).toEqual(hotelPage);
  });

  it('reads one hotel, its id encoded', async () => {
    const result = firstValueFrom(api.getHotel('h/1'));
    const req = http.expectOne('/api/v1/admin/hotels/h%2F1');
    expect(req.request.method).toBe('GET');
    req.flush(hotel);
    expect(await result).toEqual(hotel);
  });

  it('creates a hotel with a POST of its fields', async () => {
    const result = firstValueFrom(api.createHotel(hotelInput));
    const req = http.expectOne('/api/v1/admin/hotels');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(hotelInput);
    req.flush(hotel, { status: 201, statusText: 'Created' });
    expect(await result).toEqual(hotel);
  });

  it('sends only the fields given when creating a hotel', async () => {
    const result = firstValueFrom(api.createHotel({ name: 'Dar Bleue', city: 'Chefchaouen' }));
    const req = http.expectOne('/api/v1/admin/hotels');
    expect(Object.keys(req.request.body as object).sort()).toEqual(['city', 'name']);
    req.flush(bareHotel, { status: 201, statusText: 'Created' });
    await result;
  });

  it('updates a hotel with a PUT of its fields and status', async () => {
    const result = firstValueFrom(api.updateHotel('h-1', hotelUpdate));
    const req = http.expectOne('/api/v1/admin/hotels/h-1');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual(hotelUpdate);
    req.flush({ ...hotel, status: 'INACTIVE', version: 4 });
    expect(await result).toEqual({ ...hotel, status: 'INACTIVE', version: 4 });
  });

  it('lists the room types of a hotel (a plain array)', async () => {
    const result = firstValueFrom(api.listRoomTypes('h-1'));
    const req = http.expectOne('/api/v1/admin/hotels/h-1/room-types');
    expect(req.request.method).toBe('GET');
    req.flush([roomType]);
    expect(await result).toEqual([roomType]);
  });

  it('creates a room type with a POST under its hotel', async () => {
    const result = firstValueFrom(api.createRoomType('h-1', roomTypeInput));
    const req = http.expectOne('/api/v1/admin/hotels/h-1/room-types');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(roomTypeInput);
    req.flush(roomType, { status: 201, statusText: 'Created' });
    expect(await result).toEqual(roomType);
  });

  it('updates a room type with a PUT under its hotel', async () => {
    const result = firstValueFrom(api.updateRoomType('h-1', 'rt-1', { name: 'Twin', capacity: 2 }));
    const req = http.expectOne('/api/v1/admin/hotels/h-1/room-types/rt-1');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ name: 'Twin', capacity: 2 });
    req.flush({ ...roomType, name: 'Twin', bedConfig: undefined });
    expect(await result).toEqual({ ...roomType, name: 'Twin', bedConfig: null });
  });

  it('reads the calendar of a room type for [from, to), its id encoded', async () => {
    const nights = [
      { night: '2027-01-02', total: 5, reserved: 5, priceMad: 900, refundable: false },
      { night: '2027-01-03', total: null, reserved: 0, priceMad: null, refundable: null },
    ];
    const result = firstValueFrom(api.calendar('rt/1', '2027-01-02', '2027-01-04'));
    const req = http.expectOne('/api/v1/admin/room-types/rt%2F1/calendar?from=2027-01-02&to=2027-01-04');
    expect(req.request.method).toBe('GET');
    req.flush(nights);
    expect(await result).toEqual(nights);
  });

  it('refuses a calendar that is not a list', async () => {
    const result = firstValueFrom(api.calendar('rt-1', '2027-01-02', '2027-01-04'));
    http.expectOne('/api/v1/admin/room-types/rt-1/calendar?from=2027-01-02&to=2027-01-04').flush({});
    await expect(result).rejects.toBeInstanceOf(ApiContractError);
  });

  it('sets the totals of some nights with a PUT (204)', async () => {
    const totals = [{ night: '2027-01-02', total: 4 }];
    const result = firstValueFrom(api.setTotals('rt-1', totals), { defaultValue: 'done' });
    const req = http.expectOne('/api/v1/admin/room-types/rt-1/inventory');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual(totals);
    req.flush(null, { status: 204, statusText: 'No Content' });
    expect(await result).toBeUndefined();
  });

  it('sets the rates of some nights with a PUT (204)', async () => {
    const rates = [{ night: '2027-01-02', priceMad: 850.5, refundable: true }];
    const result = firstValueFrom(api.setRates('rt-1', rates), { defaultValue: 'done' });
    const req = http.expectOne('/api/v1/admin/room-types/rt-1/rates');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual(rates);
    req.flush(null, { status: 204, statusText: 'No Content' });
    expect(await result).toBeUndefined();
  });

  it('errors with the refused nights when a total is below the rooms reserved (409)', async () => {
    const result = firstValueFrom(api.setTotals('rt-1', [{ night: '2027-01-04', total: 1 }]));
    http
      .expectOne('/api/v1/admin/room-types/rt-1/inventory')
      .flush({ code: 'INVENTORY_BELOW_RESERVED', nights: ['2027-01-04'] }, { status: 409, statusText: 'Conflict' });
    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdminConflictError);
    expect((error as AdminConflictError).code).toBe('INVENTORY_BELOW_RESERVED');
    expect((error as AdminConflictError).nights).toEqual(['2027-01-04']);
  });

  it('errors with a validation error when a night is outside the booking window (400)', async () => {
    const result = firstValueFrom(api.setRates('rt-1', [{ night: '2030-01-01', priceMad: 1, refundable: false }]));
    http
      .expectOne('/api/v1/admin/room-types/rt-1/rates')
      .flush(
        { code: 'NIGHT_OUTSIDE_WINDOW', detail: 'night outside the booking window' },
        { status: 400, statusText: 'Bad Request' },
      );
    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdminValidationError);
    expect((error as AdminValidationError).generalErrors).toEqual(['night outside the booking window']);
  });

  it('errors with the field errors of a 400', async () => {
    const result = firstValueFrom(api.createHotel(hotelInput));
    http
      .expectOne('/api/v1/admin/hotels')
      .flush(
        { code: 'VALIDATION_FAILED', errors: ['name: must not be blank', 'invalid value'] },
        { status: 400, statusText: 'Bad Request' },
      );
    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdminValidationError);
    expect((error as AdminValidationError).fieldErrors).toEqual({ name: 'must not be blank' });
    expect((error as AdminValidationError).generalErrors).toEqual(['invalid value']);
  });

  it.each([
    ['getHotel', '/api/v1/admin/hotels/h-9', (a: AdminApi) => a.getHotel('h-9')],
    ['updateHotel', '/api/v1/admin/hotels/h-9', (a: AdminApi) => a.updateHotel('h-9', hotelUpdate)],
    ['listRoomTypes', '/api/v1/admin/hotels/h-9/room-types', (a: AdminApi) => a.listRoomTypes('h-9')],
    ['createRoomType', '/api/v1/admin/hotels/h-9/room-types', (a: AdminApi) => a.createRoomType('h-9', roomTypeInput)],
    [
      'updateRoomType',
      '/api/v1/admin/hotels/h-9/room-types/rt-1',
      (a: AdminApi) => a.updateRoomType('h-9', 'rt-1', roomTypeInput),
    ],
    [
      'calendar',
      '/api/v1/admin/room-types/rt-9/calendar?from=2027-01-02&to=2027-01-03',
      (a: AdminApi) => a.calendar('rt-9', '2027-01-02', '2027-01-03'),
    ],
    ['setTotals', '/api/v1/admin/room-types/rt-9/inventory', (a: AdminApi) => a.setTotals('rt-9', [])],
    ['setRates', '/api/v1/admin/room-types/rt-9/rates', (a: AdminApi) => a.setRates('rt-9', [])],
  ] as const)('errors with not-found when %s answers 404 (unknown, or another admin\'s)', async (_, path, call) => {
    const result = firstValueFrom(call(api) as Observable<unknown>);
    http.expectOne(path).flush({ code: 'HOTEL_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
    await expect(result).rejects.toBeInstanceOf(AdminNotFoundError);
  });

  it('passes other failures on as they are', async () => {
    const result = firstValueFrom(api.listHotels(0, 20));
    http.expectOne('/api/v1/admin/hotels?page=0&size=20').flush(null, { status: 500, statusText: 'Server Error' });
    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect((error as HttpErrorResponse).status).toBe(500);
  });

  it('errors with a contract error on a malformed success', async () => {
    const result = firstValueFrom(api.getHotel('h-1'));
    http.expectOne('/api/v1/admin/hotels/h-1').flush({ id: 'h-1' });
    await expect(result).rejects.toBeInstanceOf(ApiContractError);
  });
});
