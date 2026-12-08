import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, timeout } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { components } from './schema';
import { ApiContractError } from './search.api';

type HeldReservationResponse = components['schemas']['HeldReservation'];
type ConfirmedResponse = components['schemas']['Confirmed'];
type CancelledResponse = components['schemas']['Cancelled'];
type ReservationDetailResponse = components['schemas']['ReservationDetail'];
type ReservationListPageResponse = components['schemas']['ReservationListPage'];
type ReservationListItemResponse = components['schemas']['ReservationListItem'];

export type ReservationStatus = 'HELD' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED';

/** What the guest asks to hold: one room type for the nights from checkIn up to (not including) checkOut. */
export interface HoldRequest {
  readonly roomTypeId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly rooms: number;
}

/** A new hold (or the replay of one): the price is frozen, the hold ends at holdExpiresAt (ISO instant). */
export interface HeldReservation {
  readonly id: string;
  readonly status: ReservationStatus;
  readonly holdExpiresAt: string;
  readonly totalMad: number;
}

export interface ConfirmedReservation {
  readonly id: string;
  readonly status: ReservationStatus;
  readonly totalMad: number;
}

/**
 * Where the refund of a cancellation stands: NONE (nothing to refund), PENDING (the payment provider has not settled
 * it yet; cancelling again asks it again) or COMPLETED.
 */
export type RefundStatus = 'NONE' | 'PENDING' | 'COMPLETED';

/** The outcome of a cancel (or of its replay): the reservation is CANCELLED, refundMad 0 when nothing is refunded. */
export interface CancelledReservation {
  readonly id: string;
  readonly refund: RefundStatus;
  readonly refundMad: number;
}

/** One of the guest's reservations as stored. A HELD one past holdExpiresAt is still HELD: compare the time. */
export interface ReservationDetail {
  readonly id: string;
  readonly status: ReservationStatus;
  readonly holdExpiresAt: string;
  readonly totalMad: number;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly rooms: number;
  /** freeUntil: cancelling before this instant is free; null when the stay is not refundable. */
  readonly cancellation: { readonly refundable: boolean; readonly freeUntil: string | null };
  readonly roomType: { readonly id: string; readonly name: string };
  readonly hotel: { readonly id: string; readonly name: string; readonly city: string };
}

/** Upcoming: CONFIRMED, or HELD and not yet ended, with check-out after today. Past: everything else. */
export type ReservationScope = 'upcoming' | 'past';

/**
 * One of the guest's reservations in their list: the detail without the cancellation policy. holdExpiresAt is always
 * there for a HELD one; null when the server sent none for another status.
 */
export interface ReservationListItem {
  readonly id: string;
  readonly status: ReservationStatus;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly rooms: number;
  readonly totalMad: number;
  readonly holdExpiresAt: string | null;
  readonly hotel: { readonly id: string; readonly name: string; readonly city: string };
  readonly roomType: { readonly id: string; readonly name: string };
}

/** One page of the list (offset paging: a row can repeat across pages when the list changes in between). */
export interface ReservationListPage {
  readonly items: readonly ReservationListItem[];
  readonly page: number;
  readonly hasMore: boolean;
}

/** Reservations asked for per page of the list (the API accepts 1 to 50). */
export const RESERVATION_PAGE_SIZE = 20;

/**
 * Why a reservation call failed, from the problem `code` (else the status). 'unavailable' covers the network, 5xx,
 * a malformed success body and anything unexpected: the only failures worth retrying as they are.
 */
export type ReservationFailure =
  | 'sold-out'
  | 'rate-limited'
  | 'too-many-holds'
  | 'key-reused'
  | 'invalid'
  | 'not-found'
  | 'expired'
  | 'payment-failed'
  | 'cancelled'
  | 'unauthorized'
  | 'forbidden'
  | 'unavailable';

/**
 * Every call resolves to one of these and never errors, so pages never see an HttpErrorResponse. `serverDate`: the
 * answer's HTTP `Date` header, when it had one (the hold countdown corrects the client clock with it). The header is
 * readable only because the API is same-origin: it is not CORS-safelisted, so a cross-origin API would have to send
 * `Access-Control-Expose-Headers: Date`, else serverDate is absent and the countdown trusts the client clock.
 */
export type ReservationResult<T> =
  | { readonly ok: true; readonly value: T; readonly serverDate?: string }
  | { readonly ok: false; readonly failure: ReservationFailure };

/**
 * A call with no answer by then resolves to 'unavailable'. For a hold the key is kept, so the retry replays a hold the
 * server may have made after all.
 */
export const RESERVATION_TIMEOUT_MS = 20_000;

const STATUSES: readonly string[] = ['HELD', 'CONFIRMED', 'CANCELLED', 'EXPIRED'];
const REFUNDS: readonly string[] = ['NONE', 'PENDING', 'COMPLETED'];

function requireString(value: unknown, field: string, where: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new ApiContractError(`${where}: "${field}" missing`);
  }
  return value;
}

function requireNumber(value: unknown, field: string, where: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ApiContractError(`${where}: "${field}" missing`);
  }
  return value;
}

function requireStatus(value: unknown, where: string): ReservationStatus {
  if (typeof value !== 'string' || !STATUSES.includes(value)) {
    throw new ApiContractError(`${where}: "status" missing`);
  }
  return value as ReservationStatus;
}

type HotelResponse = ReservationDetailResponse['hotel'];
type RoomTypeResponse = ReservationDetailResponse['roomType'];

function toHotel(hotel: HotelResponse, where: string): ReservationDetail['hotel'] {
  if (!hotel) {
    throw new ApiContractError(`${where}: "hotel" missing`);
  }
  return {
    id: requireString(hotel.id, 'hotel.id', where),
    name: requireString(hotel.name, 'hotel.name', where),
    city: requireString(hotel.city, 'hotel.city', where),
  };
}

function toRoomType(roomType: RoomTypeResponse, where: string): ReservationDetail['roomType'] {
  if (!roomType) {
    throw new ApiContractError(`${where}: "roomType" missing`);
  }
  return {
    id: requireString(roomType.id, 'roomType.id', where),
    name: requireString(roomType.name, 'roomType.name', where),
  };
}

export function toHeldReservation(response: HeldReservationResponse): HeldReservation {
  const where = 'hold';
  return {
    id: requireString(response.id, 'id', where),
    status: requireStatus(response.status, where),
    holdExpiresAt: requireString(response.holdExpiresAt, 'holdExpiresAt', where),
    totalMad: requireNumber(response.totalMad, 'totalMad', where),
  };
}

export function toConfirmedReservation(response: ConfirmedResponse): ConfirmedReservation {
  const where = 'confirm';
  return {
    id: requireString(response.id, 'id', where),
    status: requireStatus(response.status, where),
    totalMad: requireNumber(response.totalMad, 'totalMad', where),
  };
}

export function toCancelledReservation(response: CancelledResponse): CancelledReservation {
  const where = 'cancel';
  const { refund } = response;
  if (requireStatus(response.status, where) !== 'CANCELLED') {
    throw new ApiContractError(`${where}: "status" is not CANCELLED`);
  }
  if (typeof refund !== 'string' || !REFUNDS.includes(refund)) {
    throw new ApiContractError(`${where}: "refund" missing`);
  }
  return {
    id: requireString(response.id, 'id', where),
    refund,
    refundMad: requireNumber(response.refundMad, 'refundMad', where),
  };
}

export function toReservationDetail(response: ReservationDetailResponse): ReservationDetail {
  const where = 'reservation';
  const { cancellation, roomType, hotel } = response;
  if (!cancellation || typeof cancellation.refundable !== 'boolean') {
    throw new ApiContractError(`${where}: "cancellation" missing`);
  }
  const room = toRoomType(roomType, where);
  const place = toHotel(hotel, where);
  return {
    id: requireString(response.id, 'id', where),
    status: requireStatus(response.status, where),
    holdExpiresAt: requireString(response.holdExpiresAt, 'holdExpiresAt', where),
    totalMad: requireNumber(response.totalMad, 'totalMad', where),
    checkIn: requireString(response.checkIn, 'checkIn', where),
    checkOut: requireString(response.checkOut, 'checkOut', where),
    rooms: requireNumber(response.rooms, 'rooms', where),
    cancellation: {
      refundable: cancellation.refundable,
      freeUntil:
        typeof cancellation.freeUntil === 'string' && cancellation.freeUntil !== '' ? cancellation.freeUntil : null,
    },
    roomType: room,
    hotel: place,
  };
}

function toReservationListItem(response: ReservationListItemResponse): ReservationListItem {
  const where = 'reservations';
  const status = requireStatus(response.status, where);
  const holdExpiresAt =
    status === 'HELD' || (response.holdExpiresAt !== undefined && response.holdExpiresAt !== null)
      ? requireString(response.holdExpiresAt, 'holdExpiresAt', where)
      : null;
  return {
    id: requireString(response.id, 'id', where),
    status,
    checkIn: requireString(response.checkIn, 'checkIn', where),
    checkOut: requireString(response.checkOut, 'checkOut', where),
    rooms: requireNumber(response.rooms, 'rooms', where),
    totalMad: requireNumber(response.totalMad, 'totalMad', where),
    holdExpiresAt,
    hotel: toHotel(response.hotel, where),
    roomType: toRoomType(response.roomType, where),
  };
}

export function toReservationListPage(response: ReservationListPageResponse): ReservationListPage {
  const where = 'reservations';
  if (!Array.isArray(response.items)) {
    throw new ApiContractError(`${where}: "items" missing`);
  }
  if (typeof response.hasMore !== 'boolean') {
    throw new ApiContractError(`${where}: "hasMore" missing`);
  }
  return {
    items: response.items.map(toReservationListItem),
    page: requireNumber(response.page, 'page', where),
    hasMore: response.hasMore,
  };
}

function problemCode(error: HttpErrorResponse): string | undefined {
  const body: unknown = error.error;
  if (body && typeof body === 'object' && 'code' in body && typeof body.code === 'string') {
    return body.code;
  }
  return undefined;
}

/** Maps any error of a reservation call (a timeout included) to its failure; never throws. */
export function toReservationFailure(error: unknown): ReservationFailure {
  if (!(error instanceof HttpErrorResponse)) {
    return 'unavailable';
  }
  const code = problemCode(error);
  switch (error.status) {
    case 400:
      return 'invalid';
    case 401:
      return 'unauthorized';
    case 402:
      return 'payment-failed';
    case 403:
      return 'forbidden';
    case 404:
      return 'not-found';
    case 409:
      if (code === 'SOLD_OUT') {
        return 'sold-out';
      }
      return code === 'RESERVATION_CANCELLED' ? 'cancelled' : 'unavailable';
    case 410:
      return 'expired';
    case 422:
      return code === 'IDEMPOTENCY_KEY_REUSED' ? 'key-reused' : 'invalid';
    case 429:
      return code === 'TOO_MANY_ACTIVE_HOLDS' ? 'too-many-holds' : 'rate-limited';
    default:
      return 'unavailable';
  }
}

function settle<R, T>(
  call: Observable<HttpResponse<R>>,
  mapper: (response: R) => T,
): Observable<ReservationResult<T>> {
  return call.pipe(
    timeout(RESERVATION_TIMEOUT_MS),
    map((response): ReservationResult<T> => {
      const value = mapper(response.body as R);
      const serverDate = response.headers.get('Date');
      return serverDate ? { ok: true, value, serverDate } : { ok: true, value };
    }),
    catchError((error: unknown) => of<ReservationResult<T>>({ ok: false, failure: toReservationFailure(error) })),
  );
}

/** Guest reservations (GUEST token, attached by the auth interceptor). */
@Injectable({ providedIn: 'root' })
export class ReservationApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(APP_CONFIG).apiBaseUrl;

  /** Holds rooms; the same key with the same request replays the same hold instead of making a second one. */
  hold(request: HoldRequest, idempotencyKey: string): Observable<ReservationResult<HeldReservation>> {
    const headers = new HttpHeaders({ 'Idempotency-Key': idempotencyKey });
    const body: components['schemas']['HoldReservationRequest'] = {
      roomTypeId: request.roomTypeId,
      checkIn: request.checkIn,
      checkOut: request.checkOut,
      rooms: request.rooms,
    };
    return settle(
      this.http.post<HeldReservationResponse>(`${this.base}/v1/reservations`, body, { headers, observe: 'response' }),
      toHeldReservation,
    );
  }

  confirm(id: string, paymentToken: string): Observable<ReservationResult<ConfirmedReservation>> {
    const body: components['schemas']['ConfirmReservationRequest'] = { paymentToken };
    return settle(
      this.http.post<ConfirmedResponse>(`${this.base}/v1/reservations/${encodeURIComponent(id)}/confirm`, body, {
        observe: 'response',
      }),
      toConfirmedReservation,
    );
  }

  /**
   * Cancels a CONFIRMED reservation; the server decides the refund. Safe to repeat: on one already cancelled it
   * answers the current outcome and asks the provider again about a PENDING refund.
   */
  cancel(id: string): Observable<ReservationResult<CancelledReservation>> {
    return settle(
      this.http.post<CancelledResponse>(`${this.base}/v1/reservations/${encodeURIComponent(id)}/cancel`, null, {
        observe: 'response',
      }),
      toCancelledReservation,
    );
  }

  get(id: string): Observable<ReservationResult<ReservationDetail>> {
    return settle(
      this.http.get<ReservationDetailResponse>(`${this.base}/v1/reservations/${encodeURIComponent(id)}`, {
        observe: 'response',
      }),
      toReservationDetail,
    );
  }

  /** One page of the guest's own reservations: upcoming by check-in ascending, past by check-in descending. */
  list(scope: ReservationScope, page: number): Observable<ReservationResult<ReservationListPage>> {
    const params = new HttpParams().set('scope', scope).set('page', page).set('size', RESERVATION_PAGE_SIZE);
    return settle(
      this.http.get<ReservationListPageResponse>(`${this.base}/v1/reservations`, { params, observe: 'response' }),
      toReservationListPage,
    );
  }
}
