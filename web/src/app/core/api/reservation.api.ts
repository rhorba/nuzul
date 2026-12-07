import { HttpClient, HttpErrorResponse, HttpHeaders, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, timeout } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { components } from './schema';
import { ApiContractError } from './search.api';

type HeldReservationResponse = components['schemas']['HeldReservation'];
type ConfirmedResponse = components['schemas']['Confirmed'];
type ReservationDetailResponse = components['schemas']['ReservationDetail'];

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

export function toReservationDetail(response: ReservationDetailResponse): ReservationDetail {
  const where = 'reservation';
  const { cancellation, roomType, hotel } = response;
  if (!cancellation || typeof cancellation.refundable !== 'boolean') {
    throw new ApiContractError(`${where}: "cancellation" missing`);
  }
  if (!roomType) {
    throw new ApiContractError(`${where}: "roomType" missing`);
  }
  if (!hotel) {
    throw new ApiContractError(`${where}: "hotel" missing`);
  }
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
    roomType: {
      id: requireString(roomType.id, 'roomType.id', where),
      name: requireString(roomType.name, 'roomType.name', where),
    },
    hotel: {
      id: requireString(hotel.id, 'hotel.id', where),
      name: requireString(hotel.name, 'hotel.name', where),
      city: requireString(hotel.city, 'hotel.city', where),
    },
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

  get(id: string): Observable<ReservationResult<ReservationDetail>> {
    return settle(
      this.http.get<ReservationDetailResponse>(`${this.base}/v1/reservations/${encodeURIComponent(id)}`, {
        observe: 'response',
      }),
      toReservationDetail,
    );
  }
}
