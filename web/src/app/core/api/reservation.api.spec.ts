import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable, firstValueFrom } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import {
  HoldRequest,
  RESERVATION_PAGE_SIZE,
  RESERVATION_TIMEOUT_MS,
  ReservationApi,
  ReservationFailure,
  toCancelledReservation,
  toConfirmedReservation,
  toHeldReservation,
  toReservationDetail,
  toReservationFailure,
  toReservationListPage,
} from './reservation.api';
import { ApiContractError } from './search.api';

const held = { id: 'r-1', status: 'HELD' as const, holdExpiresAt: '2026-12-06T10:10:00Z', totalMad: 1600.5 };
const confirmed = { id: 'r-1', status: 'CONFIRMED' as const, totalMad: 1600.5 };
const cancelled = { id: 'r-1', status: 'CANCELLED' as const, refund: 'PENDING' as const, refundMad: 1600.5 };
const detail = {
  id: 'r-1',
  status: 'HELD' as const,
  holdExpiresAt: '2026-12-06T10:10:00Z',
  totalMad: 1600.5,
  checkIn: '2026-12-27',
  checkOut: '2026-12-29',
  rooms: 2,
  cancellation: { refundable: true, freeUntil: '2026-12-25T23:00:00Z' },
  roomType: { id: 'rt-1', name: 'Double' },
  hotel: { id: 'h-1', name: 'Riad Yasmine', city: 'Fès' },
};

const listItem = {
  id: 'r-1',
  status: 'CONFIRMED' as const,
  checkIn: '2026-12-27',
  checkOut: '2026-12-29',
  rooms: 2,
  totalMad: 1600.5,
  holdExpiresAt: '2026-12-06T10:10:00Z',
  hotel: { id: 'h-1', name: 'Riad Yasmine', city: 'Fès' },
  roomType: { id: 'rt-1', name: 'Double' },
};
const listPage = { items: [listItem], page: 0, size: 20, hasMore: true };

const request: HoldRequest = { roomTypeId: 'rt-1', checkIn: '2026-12-27', checkOut: '2026-12-29', rooms: 2 };

function problem(status: number, code?: string): HttpErrorResponse {
  return new HttpErrorResponse({ status, error: code ? { status, code, detail: 'x' } : null });
}

describe('reservation mapping', () => {
  it('maps a hold', () => {
    expect(toHeldReservation(held)).toEqual(held);
  });

  it.each(['id', 'status', 'holdExpiresAt', 'totalMad'] as const)('refuses a hold without %s', (field) => {
    expect(() => toHeldReservation({ ...held, [field]: undefined })).toThrow(ApiContractError);
  });

  it('refuses an unknown status', () => {
    expect(() => toHeldReservation({ ...held, status: 'PENDING' as never })).toThrow('"status" missing');
  });

  it('maps a confirmation', () => {
    expect(toConfirmedReservation(confirmed)).toEqual(confirmed);
  });

  it.each(['id', 'status', 'totalMad'] as const)('refuses a confirmation without %s', (field) => {
    expect(() => toConfirmedReservation({ ...confirmed, [field]: undefined })).toThrow(ApiContractError);
  });

  it.each(['NONE', 'PENDING', 'COMPLETED'] as const)('maps a cancellation with refund %s', (refund) => {
    expect(toCancelledReservation({ ...cancelled, refund })).toEqual({ id: 'r-1', refund, refundMad: 1600.5 });
  });

  it.each(['HELD', 'CONFIRMED', 'EXPIRED', undefined])('refuses a cancellation whose status is %s', (status) => {
    expect(() => toCancelledReservation({ ...cancelled, status: status as never })).toThrow(ApiContractError);
  });

  it.each(['id', 'refund', 'refundMad'] as const)('refuses a cancellation without %s', (field) => {
    expect(() => toCancelledReservation({ ...cancelled, [field]: undefined })).toThrow(ApiContractError);
  });

  it('refuses a cancellation with an unknown refund or a refund that is not a number', () => {
    expect(() => toCancelledReservation({ ...cancelled, refund: 'LATER' as never })).toThrow('"refund" missing');
    expect(() => toCancelledReservation({ ...cancelled, refundMad: '1600.50' as never })).toThrow(
      '"refundMad" missing',
    );
  });

  it('maps a reservation, a missing freeUntil as null', () => {
    expect(toReservationDetail(detail)).toEqual(detail);
    expect(
      toReservationDetail({ ...detail, cancellation: { refundable: false } }).cancellation,
    ).toEqual({ refundable: false, freeUntil: null });
  });

  it.each(['id', 'status', 'holdExpiresAt', 'totalMad', 'checkIn', 'checkOut', 'rooms'] as const)(
    'refuses a reservation without %s',
    (field) => {
      expect(() => toReservationDetail({ ...detail, [field]: undefined })).toThrow(ApiContractError);
    },
  );

  it('refuses a reservation without its cancellation, room type or hotel, or with parts of them missing', () => {
    expect(() => toReservationDetail({ ...detail, cancellation: undefined })).toThrow('"cancellation" missing');
    expect(() => toReservationDetail({ ...detail, cancellation: {} })).toThrow('"cancellation" missing');
    expect(() => toReservationDetail({ ...detail, roomType: undefined })).toThrow('"roomType" missing');
    expect(() => toReservationDetail({ ...detail, roomType: { id: 'rt-1' } })).toThrow('"roomType.name" missing');
    expect(() => toReservationDetail({ ...detail, hotel: undefined })).toThrow('"hotel" missing');
    expect(() => toReservationDetail({ ...detail, hotel: { id: 'h-1', name: 'Riad' } })).toThrow(
      '"hotel.city" missing',
    );
  });
});

describe('reservation list mapping', () => {
  it('maps a page of reservations', () => {
    expect(toReservationListPage(listPage)).toEqual({ items: [listItem], page: 0, hasMore: true });
  });

  it('maps an empty page, and a missing hold end as null when the reservation is not held', () => {
    expect(toReservationListPage({ items: [], page: 2, size: 20, hasMore: false })).toEqual({
      items: [],
      page: 2,
      hasMore: false,
    });
    const cancelled = { ...listItem, status: 'CANCELLED' as const, holdExpiresAt: undefined };
    expect(toReservationListPage({ ...listPage, items: [cancelled] }).items[0].holdExpiresAt).toBeNull();
  });

  it('maps an explicit null hold end as null when the reservation is not held', () => {
    const confirmed = { ...listItem, holdExpiresAt: null as unknown as string };
    expect(toReservationListPage({ ...listPage, items: [confirmed] }).items[0].holdExpiresAt).toBeNull();
  });

  it('refuses a held reservation without its hold end, missing or null', () => {
    const held = { ...listItem, status: 'HELD' as const, holdExpiresAt: undefined };
    expect(() => toReservationListPage({ ...listPage, items: [held] })).toThrow('"holdExpiresAt" missing');
    const nulled = { ...held, holdExpiresAt: null as unknown as string };
    expect(() => toReservationListPage({ ...listPage, items: [nulled] })).toThrow('"holdExpiresAt" missing');
  });

  it.each(['items', 'page', 'hasMore'] as const)('refuses a page without %s', (field) => {
    expect(() => toReservationListPage({ ...listPage, [field]: undefined })).toThrow(ApiContractError);
  });

  it.each(['id', 'status', 'totalMad', 'checkIn', 'checkOut', 'rooms', 'hotel', 'roomType'] as const)(
    'refuses a listed reservation without %s',
    (field) => {
      expect(() => toReservationListPage({ ...listPage, items: [{ ...listItem, [field]: undefined }] })).toThrow(
        ApiContractError,
      );
    },
  );

  it('refuses a listed reservation with part of its hotel or room type missing', () => {
    const noCity = { ...listItem, hotel: { id: 'h-1', name: 'Riad' } };
    expect(() => toReservationListPage({ ...listPage, items: [noCity] })).toThrow('"hotel.city" missing');
    const noName = { ...listItem, roomType: { id: 'rt-1' } };
    expect(() => toReservationListPage({ ...listPage, items: [noName] })).toThrow('"roomType.name" missing');
  });
});

describe('failure mapping', () => {
  it.each<[number, string | undefined, ReservationFailure]>([
    [409, 'SOLD_OUT', 'sold-out'],
    [409, 'RESERVATION_CANCELLED', 'cancelled'],
    [409, 'CONCURRENT_UPDATE', 'unavailable'],
    [429, 'RATE_LIMITED', 'rate-limited'],
    [429, undefined, 'rate-limited'],
    [429, 'TOO_MANY_ACTIVE_HOLDS', 'too-many-holds'],
    [422, 'IDEMPOTENCY_KEY_REUSED', 'key-reused'],
    [422, undefined, 'invalid'],
    [400, 'VALIDATION_FAILED', 'invalid'],
    [400, 'NIGHT_OUTSIDE_WINDOW', 'invalid'],
    [401, undefined, 'unauthorized'],
    [402, 'PAYMENT_FAILED', 'payment-failed'],
    [403, undefined, 'forbidden'],
    [404, 'RESERVATION_NOT_FOUND', 'not-found'],
    [404, 'ROOM_TYPE_NOT_FOUND', 'not-found'],
    [410, 'HOLD_EXPIRED', 'expired'],
    [500, undefined, 'unavailable'],
    [503, undefined, 'unavailable'],
    [0, undefined, 'unavailable'],
  ])('maps %i %s to %s', (status, code, failure) => {
    expect(toReservationFailure(problem(status, code))).toBe(failure);
  });

  it('treats a non-HTTP error or a body without a string code as unavailable or by status', () => {
    expect(toReservationFailure(new Error('boom'))).toBe('unavailable');
    expect(toReservationFailure(new HttpErrorResponse({ status: 409, error: { code: 7 } }))).toBe('unavailable');
    expect(toReservationFailure(new HttpErrorResponse({ status: 429, error: 'text' }))).toBe('rate-limited');
  });
});

describe('ReservationApi', () => {
  let http: HttpTestingController;
  let api: ReservationApi;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: { oidcIssuer: 'http://kc', oidcClientId: 'web', apiBaseUrl: '/api' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(ReservationApi);
  });

  afterEach(() => http.verify());

  it('posts a hold with the Idempotency-Key header and maps the 201', async () => {
    const result = firstValueFrom(api.hold(request, 'key-1'));
    const req = http.expectOne('/api/v1/reservations');
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('Idempotency-Key')).toBe('key-1');
    expect(req.request.body).toEqual(request);
    req.flush(held, { status: 201, statusText: 'Created' });
    expect(await result).toEqual({ ok: true, value: held });
  });

  it('resolves a refused hold to its failure, never an error', async () => {
    const result = firstValueFrom(api.hold(request, 'key-1'));
    http
      .expectOne('/api/v1/reservations')
      .flush({ code: 'SOLD_OUT' }, { status: 409, statusText: 'Conflict' });
    expect(await result).toEqual({ ok: false, failure: 'sold-out' });
  });

  it('resolves a network error to unavailable', async () => {
    const result = firstValueFrom(api.hold(request, 'key-1'));
    http.expectOne('/api/v1/reservations').error(new ProgressEvent('error'));
    expect(await result).toEqual({ ok: false, failure: 'unavailable' });
  });

  describe('with no answer', () => {
    afterEach(() => vi.useRealTimers());

    it.each([
      ['hold', '/api/v1/reservations', (a: ReservationApi) => a.hold(request, 'key-1')],
      ['confirm', '/api/v1/reservations/r-1/confirm', (a: ReservationApi) => a.confirm('r-1', 'tok_visa')],
      ['get', '/api/v1/reservations/r-1', (a: ReservationApi) => a.get('r-1')],
      ['cancel', '/api/v1/reservations/r-1/cancel', (a: ReservationApi) => a.cancel('r-1')],
      ['list', '/api/v1/reservations?scope=past&page=0&size=20', (a: ReservationApi) => a.list('past', 0)],
    ] as const)('gives up on %s after the timeout, as unavailable, cancelling the request', (_, path, call) => {
      vi.useFakeTimers();
      const results: unknown[] = [];
      (call(api) as Observable<unknown>).subscribe((result) => results.push(result));
      const req = http.expectOne(path);
      vi.advanceTimersByTime(RESERVATION_TIMEOUT_MS - 1);
      expect(results).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(results).toEqual([{ ok: false, failure: 'unavailable' }]);
      expect(req.cancelled).toBe(true);
    });
  });

  it('resolves a malformed 201 to unavailable', async () => {
    const result = firstValueFrom(api.hold(request, 'key-1'));
    http.expectOne('/api/v1/reservations').flush({ id: 'r-1' }, { status: 201, statusText: 'Created' });
    expect(await result).toEqual({ ok: false, failure: 'unavailable' });
  });

  it('confirms with the payment token', async () => {
    const result = firstValueFrom(api.confirm('r/1', 'tok_visa'));
    const req = http.expectOne('/api/v1/reservations/r%2F1/confirm');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ paymentToken: 'tok_visa' });
    req.flush(confirmed);
    expect(await result).toEqual({ ok: true, value: confirmed });
  });

  it('resolves a declined or expired confirm to its failure', async () => {
    const declined = firstValueFrom(api.confirm('r-1', 'tok_declined'));
    http
      .expectOne('/api/v1/reservations/r-1/confirm')
      .flush({ code: 'PAYMENT_FAILED' }, { status: 402, statusText: 'Payment Required' });
    expect(await declined).toEqual({ ok: false, failure: 'payment-failed' });

    const expired = firstValueFrom(api.confirm('r-1', 'tok_visa'));
    http.expectOne('/api/v1/reservations/r-1/confirm').flush({ code: 'HOLD_EXPIRED' }, { status: 410, statusText: 'Gone' });
    expect(await expired).toEqual({ ok: false, failure: 'expired' });
  });

  it('cancels with an empty POST and maps the outcome, with the Date header', async () => {
    const result = firstValueFrom(api.cancel('r/1'));
    const req = http.expectOne('/api/v1/reservations/r%2F1/cancel');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toBeNull();
    req.flush({ ...cancelled, refund: 'COMPLETED' }, { headers: { Date: 'Sun, 06 Dec 2026 10:00:00 GMT' } });
    expect(await result).toEqual({
      ok: true,
      value: { id: 'r-1', refund: 'COMPLETED', refundMad: 1600.5 },
      serverDate: 'Sun, 06 Dec 2026 10:00:00 GMT',
    });
  });

  it.each<[number, string | null, ReservationFailure]>([
    [404, 'RESERVATION_NOT_FOUND', 'not-found'],
    [410, 'HOLD_EXPIRED', 'expired'],
    [409, 'CONCURRENT_UPDATE', 'unavailable'],
    [401, null, 'unauthorized'],
    [400, 'VALIDATION_FAILED', 'invalid'],
    [500, null, 'unavailable'],
    [503, null, 'unavailable'],
  ])('resolves a refused cancel (%i %s) to %s', async (statusCode, code, failure) => {
    const result = firstValueFrom(api.cancel('r-1'));
    http
      .expectOne('/api/v1/reservations/r-1/cancel')
      .flush(code ? { code } : null, { status: statusCode, statusText: 'Refused' });
    expect(await result).toEqual({ ok: false, failure });
  });

  it('resolves a cancel lost to the network, or with a malformed answer, to unavailable', async () => {
    const lost = firstValueFrom(api.cancel('r-1'));
    http.expectOne('/api/v1/reservations/r-1/cancel').error(new ProgressEvent('error'));
    expect(await lost).toEqual({ ok: false, failure: 'unavailable' });

    const malformed = firstValueFrom(api.cancel('r-1'));
    http.expectOne('/api/v1/reservations/r-1/cancel').flush({ ...cancelled, refund: 'MAYBE' });
    expect(await malformed).toEqual({ ok: false, failure: 'unavailable' });
  });

  it('reads one reservation', async () => {
    const result = firstValueFrom(api.get('r-1'));
    const req = http.expectOne('/api/v1/reservations/r-1');
    expect(req.request.method).toBe('GET');
    req.flush(detail);
    expect(await result).toEqual({ ok: true, value: detail });
  });

  it('passes on the Date header of an answer, for the hold countdown to correct the client clock', async () => {
    const result = firstValueFrom(api.get('r-1'));
    http.expectOne('/api/v1/reservations/r-1').flush(detail, { headers: { Date: 'Sun, 06 Dec 2026 10:00:00 GMT' } });
    expect(await result).toEqual({ ok: true, value: detail, serverDate: 'Sun, 06 Dec 2026 10:00:00 GMT' });

    const confirmedResult = firstValueFrom(api.confirm('r-1', 'tok_demo_4242'));
    http
      .expectOne('/api/v1/reservations/r-1/confirm')
      .flush(confirmed, { headers: { Date: 'Sun, 06 Dec 2026 10:01:00 GMT' } });
    expect(await confirmedResult).toEqual({ ok: true, value: confirmed, serverDate: 'Sun, 06 Dec 2026 10:01:00 GMT' });
  });

  it('leaves serverDate out when the answer has no Date header', async () => {
    const result = firstValueFrom(api.get('r-1'));
    http.expectOne('/api/v1/reservations/r-1').flush(detail);
    expect(await result).not.toHaveProperty('serverDate');
  });

  it('resolves an unknown or malformed reservation to its failure', async () => {
    const missing = firstValueFrom(api.get('r-2'));
    http
      .expectOne('/api/v1/reservations/r-2')
      .flush({ code: 'RESERVATION_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
    expect(await missing).toEqual({ ok: false, failure: 'not-found' });

    const malformed = firstValueFrom(api.get('r-1'));
    http.expectOne('/api/v1/reservations/r-1').flush({ ...detail, hotel: undefined });
    expect(await malformed).toEqual({ ok: false, failure: 'unavailable' });
  });

  it('lists one page of the guest reservations for a scope, with the Date header', async () => {
    const result = firstValueFrom(api.list('upcoming', 2));
    const req = http.expectOne('/api/v1/reservations?scope=upcoming&page=2&size=20');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('scope')).toBe('upcoming');
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('size')).toBe(String(RESERVATION_PAGE_SIZE));
    req.flush(listPage, { headers: { Date: 'Sun, 06 Dec 2026 10:00:00 GMT' } });
    expect(await result).toEqual({
      ok: true,
      value: { items: [listItem], page: 0, hasMore: true },
      serverDate: 'Sun, 06 Dec 2026 10:00:00 GMT',
    });
  });

  it('resolves a refused or malformed list to its failure', async () => {
    const signedOut = firstValueFrom(api.list('past', 0));
    http
      .expectOne('/api/v1/reservations?scope=past&page=0&size=20')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(await signedOut).toEqual({ ok: false, failure: 'unauthorized' });

    const malformed = firstValueFrom(api.list('past', 0));
    http.expectOne('/api/v1/reservations?scope=past&page=0&size=20').flush({ items: [{ id: 'r-1' }], page: 0 });
    expect(await malformed).toEqual({ ok: false, failure: 'unavailable' });
  });
});
