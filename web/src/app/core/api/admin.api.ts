import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { components } from './schema';
import { ApiContractError } from './search.api';

type HotelResponse = components['schemas']['HotelResponse'];
type HotelPageResponse = components['schemas']['PageResponseHotelResponse'];
type RoomTypeResponse = components['schemas']['RoomTypeResponse'];

/** INACTIVE retires a hotel (there is no delete): it leaves search but stays in the admin's list. */
export type HotelStatus = 'ACTIVE' | 'INACTIVE';

/** One of the admin's own hotels. Optional fields the server left out are null (amenities: empty). */
export interface AdminHotel {
  readonly id: string;
  readonly name: string;
  readonly city: string;
  readonly address: string | null;
  readonly stars: number | null;
  readonly amenities: readonly string[];
  readonly lat: number | null;
  readonly lon: number | null;
  readonly status: HotelStatus;
  readonly version: number;
}

/** One page of the admin's hotels; total counts them all, across pages. */
export interface AdminHotelPage {
  readonly items: readonly AdminHotel[];
  readonly page: number;
  readonly size: number;
  readonly total: number;
}

/** What the admin fills in for a new hotel. The owner is never sent: the server takes it from the token. */
export interface HotelInput {
  readonly name: string;
  readonly city: string;
  readonly address?: string;
  /** 1 to 5. */
  readonly stars?: number;
  readonly amenities?: readonly string[];
  readonly lat?: number;
  readonly lon?: number;
}

/** An edit is a full replacement of the editable fields, plus the status. */
export interface HotelUpdate extends HotelInput {
  readonly status: HotelStatus;
}

export interface AdminRoomType {
  readonly id: string;
  readonly hotelId: string;
  readonly name: string;
  readonly capacity: number;
  readonly bedConfig: string | null;
}

/** A new room type, or a full replacement of one. The hotel comes from the path, never the body. */
export interface RoomTypeInput {
  readonly name: string;
  readonly capacity: number;
  readonly bedConfig?: string;
}

/**
 * The server refused the input (400 VALIDATION_FAILED). fieldErrors: the first message for each field named in the
 * problem's `errors` ("field: message"); generalErrors: entries naming no field, else the problem detail.
 */
export class AdminValidationError extends Error {
  override readonly name = 'AdminValidationError';

  constructor(
    readonly fieldErrors: Readonly<Record<string, string>>,
    readonly generalErrors: readonly string[],
  ) {
    super('Validation failed');
  }
}

/**
 * 404: no such hotel or room type, or one owned by another admin (the API never says which, so neither does this).
 */
export class AdminNotFoundError extends Error {
  override readonly name = 'AdminNotFoundError';

  constructor() {
    super('Not found');
  }
}

const STATUSES: readonly string[] = ['ACTIVE', 'INACTIVE'];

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

function optionalNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

export function toAdminHotel(response: HotelResponse): AdminHotel {
  const where = 'admin hotel';
  const { status } = response;
  if (typeof status !== 'string' || !STATUSES.includes(status)) {
    throw new ApiContractError(`${where}: "status" missing`);
  }
  return {
    id: requireString(response.id, 'id', where),
    name: requireString(response.name, 'name', where),
    city: requireString(response.city, 'city', where),
    address: optionalString(response.address),
    stars: optionalNumber(response.stars),
    amenities: Array.isArray(response.amenities) ? response.amenities.filter((a) => typeof a === 'string') : [],
    lat: optionalNumber(response.lat),
    lon: optionalNumber(response.lon),
    status,
    version: requireNumber(response.version, 'version', where),
  };
}

export function toAdminHotelPage(response: HotelPageResponse): AdminHotelPage {
  const where = 'admin hotels';
  if (!Array.isArray(response.items)) {
    throw new ApiContractError(`${where}: "items" missing`);
  }
  return {
    items: response.items.map(toAdminHotel),
    page: requireNumber(response.page, 'page', where),
    size: requireNumber(response.size, 'size', where),
    total: requireNumber(response.total, 'total', where),
  };
}

export function toAdminRoomType(response: RoomTypeResponse): AdminRoomType {
  const where = 'admin room type';
  return {
    id: requireString(response.id, 'id', where),
    hotelId: requireString(response.hotelId, 'hotelId', where),
    name: requireString(response.name, 'name', where),
    capacity: requireNumber(response.capacity, 'capacity', where),
    bedConfig: optionalString(response.bedConfig),
  };
}

function toValidationError(body: unknown): AdminValidationError {
  const fieldErrors: Record<string, string> = {};
  const generalErrors: string[] = [];
  const problem = body && typeof body === 'object' ? (body as { errors?: unknown; detail?: unknown }) : {};
  const entries = Array.isArray(problem.errors) ? problem.errors.filter((e) => typeof e === 'string') : [];
  for (const entry of entries) {
    const split = entry.indexOf(': ');
    const field = split > 0 ? entry.slice(0, split) : '';
    if (!field) {
      generalErrors.push(entry);
    } else if (!Object.hasOwn(fieldErrors, field)) {
      fieldErrors[field] = entry.slice(split + 2);
    }
  }
  if (entries.length === 0 && typeof problem.detail === 'string' && problem.detail !== '') {
    generalErrors.push(problem.detail);
  }
  return new AdminValidationError(fieldErrors, generalErrors);
}

/** 400 → AdminValidationError, 404 → AdminNotFoundError; anything else is returned as it is. */
export function toAdminError(error: unknown): unknown {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 400) {
      return toValidationError(error.error);
    }
    if (error.status === 404) {
      return new AdminNotFoundError();
    }
  }
  return error;
}

function settle<R, T>(call: Observable<R>, mapper: (response: R) => T): Observable<T> {
  return call.pipe(
    map(mapper),
    catchError((error: unknown) => throwError(() => toAdminError(error))),
  );
}

/** Copies the given fields only, so an unset optional field is left out of the body rather than sent as null. */
function definedOnly<T extends object>(input: T): T {
  return Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) as T;
}

/**
 * A hotel admin's own hotels and their room types (HOTEL_ADMIN token, attached by the auth interceptor). Calls error
 * with AdminValidationError on a 400, AdminNotFoundError on a 404, ApiContractError on a malformed success and the
 * HttpErrorResponse otherwise.
 */
@Injectable({ providedIn: 'root' })
export class AdminApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(APP_CONFIG).apiBaseUrl;

  private hotelsUrl(id?: string): string {
    const root = `${this.base}/v1/admin/hotels`;
    return id === undefined ? root : `${root}/${encodeURIComponent(id)}`;
  }

  private roomTypesUrl(hotelId: string, id?: string): string {
    const root = `${this.hotelsUrl(hotelId)}/room-types`;
    return id === undefined ? root : `${root}/${encodeURIComponent(id)}`;
  }

  /** The API accepts a size of 1 to 100. */
  listHotels(page: number, size: number): Observable<AdminHotelPage> {
    const params = new HttpParams().set('page', page).set('size', size);
    return settle(this.http.get<HotelPageResponse>(this.hotelsUrl(), { params }), toAdminHotelPage);
  }

  getHotel(id: string): Observable<AdminHotel> {
    return settle(this.http.get<HotelResponse>(this.hotelsUrl(id)), toAdminHotel);
  }

  createHotel(input: HotelInput): Observable<AdminHotel> {
    const body = definedOnly(input) as components['schemas']['HotelRequest'];
    return settle(this.http.post<HotelResponse>(this.hotelsUrl(), body), toAdminHotel);
  }

  updateHotel(id: string, input: HotelUpdate): Observable<AdminHotel> {
    const body = definedOnly(input) as components['schemas']['UpdateHotelRequest'];
    return settle(this.http.put<HotelResponse>(this.hotelsUrl(id), body), toAdminHotel);
  }

  /** Every room type of the hotel, ordered by name (the API does not page them). */
  listRoomTypes(hotelId: string): Observable<readonly AdminRoomType[]> {
    return settle(this.http.get<RoomTypeResponse[]>(this.roomTypesUrl(hotelId)), (response) => {
      if (!Array.isArray(response)) {
        throw new ApiContractError('admin room types: not a list');
      }
      return response.map(toAdminRoomType);
    });
  }

  createRoomType(hotelId: string, input: RoomTypeInput): Observable<AdminRoomType> {
    const body = definedOnly(input) as components['schemas']['RoomTypeRequest'];
    return settle(this.http.post<RoomTypeResponse>(this.roomTypesUrl(hotelId), body), toAdminRoomType);
  }

  updateRoomType(hotelId: string, id: string, input: RoomTypeInput): Observable<AdminRoomType> {
    const body = definedOnly(input) as components['schemas']['RoomTypeRequest'];
    return settle(this.http.put<RoomTypeResponse>(this.roomTypesUrl(hotelId, id), body), toAdminRoomType);
  }
}
