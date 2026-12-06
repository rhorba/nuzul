import type { ParamMap } from '@angular/router';
import { AMENITIES, isAmenity } from './amenities';

/** Mirrors the API (SearchController / SearchCriteria / BookingWindow) so the SPA never sends a request it rejects. */
export const BOOKING_WINDOW_DAYS = 180;
export const MAX_NIGHTS = 30;
export const MAX_ROOMS = 9;
/** Search has no upper bound but the hotel page API refuses more: a larger party books in several stays. */
export const MAX_GUESTS = 30;
export const MAX_CITY_LENGTH = 100;
export const MAX_AMENITIES = 10;
/** The API's application time zone: "today" for the booking window is a Casablanca date. */
export const BOOKING_TIME_ZONE = 'Africa/Casablanca';

export interface SearchCriteria {
  readonly city: string;
  /** ISO dates (YYYY-MM-DD): arrival day and departure day (half-open: checkOut is not a night). */
  readonly checkIn: string;
  readonly checkOut: string;
  readonly guests: number;
  readonly rooms: number;
  readonly minPrice?: number;
  readonly maxPrice?: number;
  readonly stars: readonly number[];
  readonly amenities: readonly string[];
}

/** Why the stay itself is unusable; optional filters that are invalid are dropped instead. */
export type CriteriaError =
  | 'missingCity'
  | 'badDates'
  | 'pastCheckIn'
  | 'beyondWindow'
  | 'checkOutNotAfterCheckIn'
  | 'tooManyNights'
  | 'badGuests'
  | 'badRooms';

/** Dates and party: what the hotel page prices room types for. */
export type StayCriteria = Pick<SearchCriteria, 'checkIn' | 'checkOut' | 'guests' | 'rooms'>;

export type StayResult = { ok: true; stay: StayCriteria } | { ok: false; error: Exclude<CriteriaError, 'missingCity'> };

export type CriteriaResult = { ok: true; criteria: SearchCriteria } | { ok: false; error: CriteriaError };

export type QueryParams = Readonly<Record<string, string | readonly string[] | undefined>>;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CONTROL_CHARS = /\p{Cc}/u;
const PRICE = /^\d{1,8}(\.\d{1,2})?$/;
const INTEGER = /^\d{1,4}$/;

/** Router query map as the plain params parseCriteria reads (repeated keys stay arrays). */
export function queryParamsOf(map: ParamMap): QueryParams {
  return Object.fromEntries(map.keys.map((key) => [key, map.getAll(key)]));
}

/** The calendar date in `zone` at `now`, as YYYY-MM-DD. */
export function todayIn(zone: string = BOOKING_TIME_ZONE, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    now,
  );
}

/** A real calendar date in YYYY-MM-DD form (rejects 2026-02-30). */
export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000);
}

function first(value: string | readonly string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : value?.[0];
}

function all(value: string | readonly string[] | undefined): readonly string[] {
  if (value === undefined) {
    return [];
  }
  return typeof value === 'string' ? [value] : value;
}

function integer(value: string | undefined, fallback: number): number | undefined {
  if (value === undefined || value === '') {
    return fallback;
  }
  return INTEGER.test(value) ? Number(value) : undefined;
}

function price(value: string | undefined): number | undefined {
  return value !== undefined && PRICE.test(value) ? Number(value) : undefined;
}

/** The stay alone (hotel page): same rules and defaults as the search, without a city or filters. */
export function parseStay(params: QueryParams, today: string = todayIn()): StayResult {
  const checkIn = first(params['checkIn']) ?? '';
  const checkOut = first(params['checkOut']) ?? '';
  if (!isIsoDate(checkIn) || !isIsoDate(checkOut)) {
    return { ok: false, error: 'badDates' };
  }
  if (checkIn < today) {
    return { ok: false, error: 'pastCheckIn' };
  }
  if (checkIn >= addDays(today, BOOKING_WINDOW_DAYS)) {
    return { ok: false, error: 'beyondWindow' };
  }
  if (checkOut <= checkIn) {
    return { ok: false, error: 'checkOutNotAfterCheckIn' };
  }
  if (nightsBetween(checkIn, checkOut) > MAX_NIGHTS) {
    return { ok: false, error: 'tooManyNights' };
  }
  const guests = integer(first(params['guests']), 2);
  if (guests === undefined || guests < 1 || guests > MAX_GUESTS) {
    return { ok: false, error: 'badGuests' };
  }
  const rooms = integer(first(params['rooms']), 1);
  if (rooms === undefined || rooms < 1 || rooms > MAX_ROOMS) {
    return { ok: false, error: 'badRooms' };
  }
  return { ok: true, stay: { checkIn, checkOut, guests, rooms } };
}

/** Validates the stay (errors) and cleans the filters (invalid values dropped, duplicates removed, stable order). */
export function parseCriteria(params: QueryParams, today: string = todayIn()): CriteriaResult {
  const city = first(params['city'])?.trim() ?? '';
  if (city === '' || city.length > MAX_CITY_LENGTH || CONTROL_CHARS.test(city)) {
    return { ok: false, error: 'missingCity' };
  }
  const parsed = parseStay(params, today);
  if (!parsed.ok) {
    return parsed;
  }
  const { checkIn, checkOut, guests, rooms } = parsed.stay;

  let minPrice = price(first(params['minPrice']));
  let maxPrice = price(first(params['maxPrice']));
  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    minPrice = undefined;
    maxPrice = undefined;
  }
  const stars = [...new Set(all(params['stars']).filter((s) => /^[1-5]$/.test(s)).map(Number))].sort();
  const wanted = new Set(all(params['amenities']).filter(isAmenity));
  const amenities = AMENITIES.filter((a) => wanted.has(a)).slice(0, MAX_AMENITIES);

  return {
    ok: true,
    criteria: {
      city,
      checkIn,
      checkOut,
      guests,
      rooms,
      ...(minPrice !== undefined && { minPrice }),
      ...(maxPrice !== undefined && { maxPrice }),
      stars,
      amenities,
    },
  };
}

/** URL query for the results page (and the API): only set values, arrays as repeated keys. */
export function toQueryParams(criteria: SearchCriteria): Record<string, string | string[]> {
  const params: Record<string, string | string[]> = {
    city: criteria.city,
    checkIn: criteria.checkIn,
    checkOut: criteria.checkOut,
    guests: String(criteria.guests),
    rooms: String(criteria.rooms),
  };
  if (criteria.minPrice !== undefined) {
    params['minPrice'] = String(criteria.minPrice);
  }
  if (criteria.maxPrice !== undefined) {
    params['maxPrice'] = String(criteria.maxPrice);
  }
  if (criteria.stars.length > 0) {
    params['stars'] = criteria.stars.map(String);
  }
  if (criteria.amenities.length > 0) {
    params['amenities'] = [...criteria.amenities];
  }
  return params;
}

/** URL query for the hotel page (and its API call): the stay only. */
export function toStayParams(stay: StayCriteria): Record<string, string> {
  return { checkIn: stay.checkIn, checkOut: stay.checkOut, guests: String(stay.guests), rooms: String(stay.rooms) };
}
