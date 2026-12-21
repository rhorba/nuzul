import { HttpClient, HttpErrorResponse, HttpEventType, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, filter, map, throwError } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { components } from './schema';
import { ApiContractError } from './search.api';

type HotelResponse = components['schemas']['HotelResponse'];
type HotelPageResponse = components['schemas']['PageResponseHotelResponse'];
type RoomTypeResponse = components['schemas']['RoomTypeResponse'];
type CalendarNightResponse = components['schemas']['CalendarNightResponse'];
type PhotoResponse = components['schemas']['PhotoResponse'];
type PhotoUploadResponse = components['schemas']['PhotoUploadResponse'];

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
 * One night of a room type's calendar. total is null when the night has no inventory yet; priceMad and refundable are
 * null when it has no rate. reserved counts the rooms held or booked (0 with no inventory).
 */
export interface CalendarNight {
  /** ISO date (YYYY-MM-DD). */
  readonly night: string;
  readonly total: number | null;
  readonly reserved: number;
  readonly priceMad: number | null;
  readonly refundable: boolean | null;
}

/** The number of rooms to sell on one night. */
export interface NightTotal {
  readonly night: string;
  readonly total: number;
}

/** The price and refund policy of one night. */
export interface NightRate {
  readonly night: string;
  readonly priceMad: number;
  readonly refundable: boolean;
}

/** The image types the API accepts for a hotel photo. */
export const PHOTO_CONTENT_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];
/** The API's largest photo upload, in bytes (5 MB: app.photo.max-bytes). */
export const PHOTO_MAX_BYTES = 5_242_880;
/** Photos a hotel holds at most (app.photo.max-per-hotel). */
export const PHOTO_MAX_PER_HOTEL = 30;

/**
 * Where and how the browser uploads one photo: a presigned PUT to `url` (another origin: S3, MinIO locally) with
 * exactly `headers`, before `expiresAt`. `key` names the upload when it is confirmed.
 */
export interface PhotoUpload {
  readonly key: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly expiresAt: string;
}

/** One photo of a hotel, as the admin sees it. url is its public address (the CDN). */
export interface AdminPhoto {
  readonly id: string;
  readonly url: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly createdAt: string;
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

/**
 * 409: the change conflicts with the current state. code is the problem's code (INVENTORY_BELOW_RESERVED: a total
 * lower than the rooms already reserved, nothing saved); nights are the ISO dates the problem names, if any.
 */
export class AdminConflictError extends Error {
  override readonly name = 'AdminConflictError';

  constructor(
    readonly code: string | null,
    readonly nights: readonly string[],
  ) {
    super('Conflict');
  }
}

/**
 * 422: the request was understood but cannot be carried out in the current state. code is the problem's code
 * (PHOTO_NOT_UPLOADED: nothing at the key yet; PHOTO_UPLOAD_MISMATCH: what was uploaded is not what was presigned).
 */
export class AdminUnprocessableError extends Error {
  override readonly name = 'AdminUnprocessableError';

  constructor(readonly code: string | null) {
    super('Unprocessable');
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

export function toCalendarNight(response: CalendarNightResponse): CalendarNight {
  const where = 'admin calendar night';
  // The schema says non-null, but the API sends null for a night with no inventory or no rate
  const { refundable } = response as { refundable?: boolean | null };
  return {
    night: requireString(response.night, 'night', where),
    total: optionalNumber(response.total),
    reserved: requireNumber(response.reserved, 'reserved', where),
    priceMad: optionalNumber(response.priceMad),
    refundable: typeof refundable === 'boolean' ? refundable : null,
  };
}

export function toAdminPhoto(response: PhotoResponse): AdminPhoto {
  const where = 'admin photo';
  return {
    id: requireString(response.id, 'id', where),
    url: requireString(response.url, 'url', where),
    contentType: requireString(response.contentType, 'contentType', where),
    sizeBytes: requireNumber(response.sizeBytes, 'sizeBytes', where),
    createdAt: requireString(response.createdAt, 'createdAt', where),
  };
}

export function toPhotoUpload(response: PhotoUploadResponse): PhotoUpload {
  const where = 'photo upload';
  if (response.method !== 'PUT') {
    throw new ApiContractError(`${where}: "method" is not PUT`);
  }
  const headers = response.headers;
  if (!headers || typeof headers !== 'object' || Object.values(headers).some((v) => typeof v !== 'string')) {
    throw new ApiContractError(`${where}: "headers" missing`);
  }
  return {
    key: requireString(response.key, 'key', where),
    url: requireString(response.url, 'url', where),
    headers: { ...headers },
    expiresAt: requireString(response.expiresAt, 'expiresAt', where),
  };
}

function problemCode(body: unknown): string | null {
  const problem = body && typeof body === 'object' ? (body as { code?: unknown }) : {};
  return typeof problem.code === 'string' && problem.code !== '' ? problem.code : null;
}

function toConflictError(body: unknown): AdminConflictError {
  const problem = body && typeof body === 'object' ? (body as { nights?: unknown }) : {};
  const nights = Array.isArray(problem.nights) ? problem.nights.filter((n) => typeof n === 'string') : [];
  return new AdminConflictError(problemCode(body), nights);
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

/**
 * 400 → AdminValidationError, 404 → AdminNotFoundError, 409 → AdminConflictError, 422 → AdminUnprocessableError;
 * anything else is returned as is.
 */
export function toAdminError(error: unknown): unknown {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 400) {
      return toValidationError(error.error);
    }
    if (error.status === 404) {
      return new AdminNotFoundError();
    }
    if (error.status === 409) {
      return toConflictError(error.error);
    }
    if (error.status === 422) {
      return new AdminUnprocessableError(problemCode(error.error));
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
 * A hotel admin's own hotels, their room types and each room type's calendar (HOTEL_ADMIN token, attached by the auth
 * interceptor). Calls error with AdminValidationError on a 400, AdminNotFoundError on a 404, AdminConflictError on a
 * 409, AdminUnprocessableError on a 422, ApiContractError on a malformed success and the HttpErrorResponse otherwise.
 * The photo upload itself (uploadPhoto) goes to S3, not the API: its errors are passed on as they are.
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

  private photosUrl(hotelId: string, part?: string): string {
    const root = `${this.hotelsUrl(hotelId)}/photos`;
    return part === undefined ? root : `${root}/${encodeURIComponent(part)}`;
  }

  private roomTypeUrl(roomTypeId: string, part: 'calendar' | 'inventory' | 'rates'): string {
    return `${this.base}/v1/admin/room-types/${encodeURIComponent(roomTypeId)}/${part}`;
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

  /**
   * One CalendarNight per night of [from, to) (ISO dates), ascending. Both must lie in the booking window
   * ([today, today + 180) in Casablanca), else a 400.
   */
  calendar(roomTypeId: string, from: string, to: string): Observable<readonly CalendarNight[]> {
    const params = new HttpParams().set('from', from).set('to', to);
    const call = this.http.get<CalendarNightResponse[]>(this.roomTypeUrl(roomTypeId, 'calendar'), { params });
    return settle(call, (response) => {
      if (!Array.isArray(response)) {
        throw new ApiContractError('admin calendar: not a list');
      }
      return response.map(toCalendarNight);
    });
  }

  /** All or nothing: a total below the rooms already reserved errors with AdminConflictError naming the nights. */
  setTotals(roomTypeId: string, totals: readonly NightTotal[]): Observable<void> {
    const body = totals as components['schemas']['InventoryNightRequest'][];
    return settle(this.http.put<null>(this.roomTypeUrl(roomTypeId, 'inventory'), body), () => undefined);
  }

  /** All or nothing. */
  setRates(roomTypeId: string, rates: readonly NightRate[]): Observable<void> {
    const body = rates as components['schemas']['RateNightRequest'][];
    return settle(this.http.put<null>(this.roomTypeUrl(roomTypeId, 'rates'), body), () => undefined);
  }

  /** Where to upload one photo. A full hotel errors with AdminConflictError PHOTO_LIMIT_REACHED. */
  presignPhoto(hotelId: string, contentType: string, sizeBytes: number): Observable<PhotoUpload> {
    const body: components['schemas']['PresignPhotoRequest'] = { contentType, sizeBytes };
    return settle(this.http.post<PhotoUploadResponse>(this.photosUrl(hotelId, 'presign'), body), toPhotoUpload);
  }

  /**
   * PUTs the file to the presigned URL with its signed headers, emitting the share sent so far (0 to 100), then
   * completing once S3 answered 2xx. Content-Length is left to the browser, which sets it from the body and refuses it
   * from scripts. The URL is not the API's, so the auth interceptor sends no token with it.
   */
  uploadPhoto(upload: PhotoUpload, file: Blob): Observable<number> {
    const headers = Object.fromEntries(
      Object.entries(upload.headers).filter(([name]) => name.toLowerCase() !== 'content-length'),
    );
    return this.http
      .put(upload.url, file, {
        headers,
        observe: 'events',
        reportUploadProgress: true,
        responseType: 'text',
      })
      .pipe(
        filter(
          (event) =>
            event.type === HttpEventType.Sent ||
            event.type === HttpEventType.UploadProgress ||
            event.type === HttpEventType.Response,
        ),
        map((event) => {
          if (event.type === HttpEventType.UploadProgress) {
            const total = event.total ?? file.size;
            return total > 0 ? Math.min(100, Math.round((event.loaded / total) * 100)) : 0;
          }
          return event.type === HttpEventType.Response ? 100 : 0;
        }),
      );
  }

  /** Makes an uploaded file one of the hotel's photos. */
  confirmPhoto(hotelId: string, key: string): Observable<AdminPhoto> {
    const body: components['schemas']['ConfirmPhotoRequest'] = { key };
    return settle(this.http.post<PhotoResponse>(this.photosUrl(hotelId), body), toAdminPhoto);
  }

  /** Every photo of the hotel, oldest first. */
  listPhotos(hotelId: string): Observable<readonly AdminPhoto[]> {
    return settle(this.http.get<PhotoResponse[]>(this.photosUrl(hotelId)), (response) => {
      if (!Array.isArray(response)) {
        throw new ApiContractError('admin photos: not a list');
      }
      return response.map(toAdminPhoto);
    });
  }

  /** A photo already gone errors with AdminNotFoundError (as does an unknown hotel). */
  deletePhoto(hotelId: string, photoId: string): Observable<void> {
    return settle(this.http.delete<null>(this.photosUrl(hotelId, photoId)), () => undefined);
  }
}
