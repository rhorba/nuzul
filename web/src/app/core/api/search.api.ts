import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, throwError } from 'rxjs';
import { SearchCriteria, StayCriteria, toQueryParams, toStayParams } from '../../search/search-criteria';
import { APP_CONFIG } from '../config/app-config';
import { components } from './schema';

type CitiesResponse = components['schemas']['CitiesResponse'];
type SearchResponse = components['schemas']['SearchResponse'];
type SearchItem = components['schemas']['Item'];
type HotelPageResponse = components['schemas']['HotelPageResponse'];
type HotelPageRoomType = components['schemas']['HotelPageRoomType'];
type HotelPageNight = components['schemas']['HotelPageNight'];

/** One hotel in the results: its cheapest fitting room type for the stay. Every field present (checked on receipt). */
export interface HotelResult {
  readonly hotelId: string;
  readonly name: string;
  readonly city: string;
  readonly stars: number | null;
  readonly amenities: readonly string[];
  readonly roomTypeId: string;
  readonly stayTotalMad: number;
  readonly nightlyFromMad: number;
}

export interface SearchPage {
  readonly items: readonly HotelResult[];
  readonly page: number;
  readonly hasMore: boolean;
  /** Search ran on the Postgres fallback: results are ordered by name and filters may be partial. */
  readonly degraded: boolean;
}

/** The hotel itself, on its page. */
export interface HotelDetails {
  readonly id: string;
  readonly name: string;
  readonly city: string;
  readonly address: string | null;
  readonly stars: number | null;
  readonly amenities: readonly string[];
  /** Photo URLs, oldest first (the first is the cover); empty when it has none. */
  readonly photos: readonly string[];
}

/** One night of the stay; the price is per room, null when the night has no price set. */
export interface NightPrice {
  readonly night: string;
  readonly priceMad: number | null;
}

export type UnavailableReason = 'TOO_SMALL' | 'SOLD_OUT';

/** A room type priced for the stay: the total for all rooms when bookable, otherwise why it is not. */
export type RoomTypeOffer = {
  readonly roomTypeId: string;
  readonly name: string;
  readonly capacity: number;
  readonly bedConfig: string | null;
  readonly nights: readonly NightPrice[];
} & (
  | { readonly available: true; readonly stayTotalMad: number }
  | { readonly available: false; readonly reason: UnavailableReason }
);

export interface HotelView {
  readonly hotel: HotelDetails;
  /** As the API orders them: available cheapest first, then unavailable. */
  readonly roomTypes: readonly RoomTypeOffer[];
}

/** A 404 is an answer ("no such hotel"), not a failure: the page shows it differently from an error. */
export type HotelLookup = { readonly found: true; readonly view: HotelView } | { readonly found: false };

/** The API answered 2xx with a body the SPA cannot use (contract drift); shown as a generic error. */
export class ApiContractError extends Error {
  override readonly name = 'ApiContractError';
}

export const PAGE_SIZE = 20;

function requireString(value: unknown, field: string, where = 'search'): string {
  if (typeof value !== 'string' || value === '') {
    throw new ApiContractError(`${where}: "${field}" missing`);
  }
  return value;
}

function requireNumber(value: unknown, field: string, where = 'search'): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ApiContractError(`${where}: "${field}" missing`);
  }
  return value;
}

/** The card draws one glyph per star: anything but a whole 1–5 is treated as unrated. */
function toStars(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5 ? value : null;
}

function strings(values: readonly unknown[] | undefined): string[] {
  return (values ?? []).filter((a): a is string => typeof a === 'string');
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function toHotel(item: SearchItem): HotelResult {
  return {
    hotelId: requireString(item.hotelId, 'hotelId'),
    name: requireString(item.name, 'name'),
    city: requireString(item.city, 'city'),
    stars: toStars(item.stars),
    amenities: strings(item.amenities),
    roomTypeId: requireString(item.roomTypeId, 'roomTypeId'),
    stayTotalMad: requireNumber(item.stayTotalMad, 'stayTotalMad'),
    nightlyFromMad: requireNumber(item.nightlyFromMad, 'nightlyFromMad'),
  };
}

export function toSearchPage(response: SearchResponse): SearchPage {
  if (!Array.isArray(response.items)) {
    throw new ApiContractError('search: "items" missing');
  }
  return {
    items: response.items.map(toHotel),
    page: requireNumber(response.page, 'page'),
    hasMore: response.hasMore === true,
    degraded: response.degraded === true,
  };
}

function toNight(night: HotelPageNight): NightPrice {
  return {
    night: requireString(night.night, 'night', 'hotel'),
    priceMad: typeof night.priceMad === 'number' && Number.isFinite(night.priceMad) ? night.priceMad : null,
  };
}

function toRoomType(roomType: HotelPageRoomType): RoomTypeOffer {
  if (!Array.isArray(roomType.nights)) {
    throw new ApiContractError('hotel: "nights" missing');
  }
  const common = {
    roomTypeId: requireString(roomType.roomTypeId, 'roomTypeId', 'hotel'),
    name: requireString(roomType.name, 'name', 'hotel'),
    capacity: requireNumber(roomType.capacity, 'capacity', 'hotel'),
    bedConfig: optionalString(roomType.bedConfig),
    nights: roomType.nights.map(toNight),
  };
  if (roomType.available === true) {
    return { ...common, available: true, stayTotalMad: requireNumber(roomType.stayTotalMad, 'stayTotalMad', 'hotel') };
  }
  const reason = roomType.unavailableReason;
  if (reason !== 'TOO_SMALL' && reason !== 'SOLD_OUT') {
    throw new ApiContractError('hotel: "unavailableReason" missing');
  }
  return { ...common, available: false, reason };
}

export function toHotelView(response: HotelPageResponse): HotelView {
  const hotel = response.hotel;
  if (!hotel) {
    throw new ApiContractError('hotel: "hotel" missing');
  }
  return {
    hotel: {
      id: requireString(hotel.id, 'id', 'hotel'),
      name: requireString(hotel.name, 'name', 'hotel'),
      city: requireString(hotel.city, 'city', 'hotel'),
      address: optionalString(hotel.address),
      stars: toStars(hotel.stars),
      amenities: strings(hotel.amenities),
      photos: strings(hotel.photos).filter((url) => url !== ''),
    },
    roomTypes: (response.roomTypes ?? []).map(toRoomType),
  };
}

export function toCities(response: CitiesResponse): string[] {
  if (!Array.isArray(response.cities)) {
    throw new ApiContractError('cities: "cities" missing');
  }
  return response.cities.filter((c): c is string => typeof c === 'string' && c !== '');
}

/** Public search and hotel page endpoints (anonymous; the auth interceptor still adds a token when signed in, which is harmless). */
@Injectable({ providedIn: 'root' })
export class SearchApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(APP_CONFIG).apiBaseUrl;

  cities(): Observable<string[]> {
    return this.http.get<CitiesResponse>(`${this.base}/v1/cities`).pipe(map(toCities));
  }

  search(criteria: SearchCriteria, page = 0, size = PAGE_SIZE): Observable<SearchPage> {
    const params = new HttpParams({
      fromObject: { ...toQueryParams(criteria), page: String(page), size: String(size) },
    });
    return this.http.get<SearchResponse>(`${this.base}/v1/search`, { params }).pipe(map(toSearchPage));
  }

  /** The hotel page for a stay; an unknown or inactive hotel (404) resolves to `{ found: false }`. */
  hotel(id: string, stay: StayCriteria): Observable<HotelLookup> {
    const params = new HttpParams({ fromObject: toStayParams(stay) });
    return this.http.get<HotelPageResponse>(`${this.base}/v1/hotels/${encodeURIComponent(id)}`, { params }).pipe(
      map((response): HotelLookup => ({ found: true, view: toHotelView(response) })),
      catchError((error: unknown) =>
        error instanceof HttpErrorResponse && error.status === 404
          ? of<HotelLookup>({ found: false })
          : throwError(() => error),
      ),
    );
  }
}
