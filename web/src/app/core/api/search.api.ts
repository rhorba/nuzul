import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { SearchCriteria, toQueryParams } from '../../search/search-criteria';
import { APP_CONFIG } from '../config/app-config';
import { components } from './schema';

type CitiesResponse = components['schemas']['CitiesResponse'];
type SearchResponse = components['schemas']['SearchResponse'];
type SearchItem = components['schemas']['Item'];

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

/** The API answered 2xx with a body the SPA cannot use (contract drift); shown as a generic error. */
export class ApiContractError extends Error {
  override readonly name = 'ApiContractError';
}

export const PAGE_SIZE = 20;

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new ApiContractError(`search: "${field}" missing`);
  }
  return value;
}

function requireNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ApiContractError(`search: "${field}" missing`);
  }
  return value;
}

/** The card draws one glyph per star: anything but a whole 1–5 is treated as unrated. */
function toStars(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5 ? value : null;
}

function toHotel(item: SearchItem): HotelResult {
  return {
    hotelId: requireString(item.hotelId, 'hotelId'),
    name: requireString(item.name, 'name'),
    city: requireString(item.city, 'city'),
    stars: toStars(item.stars),
    amenities: (item.amenities ?? []).filter((a): a is string => typeof a === 'string'),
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

export function toCities(response: CitiesResponse): string[] {
  if (!Array.isArray(response.cities)) {
    throw new ApiContractError('cities: "cities" missing');
  }
  return response.cities.filter((c): c is string => typeof c === 'string' && c !== '');
}

/** Public search endpoints (anonymous; the auth interceptor still adds a token when signed in, which is harmless). */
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
}
