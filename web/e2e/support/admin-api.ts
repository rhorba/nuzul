import { request, type APIRequestContext, type APIResponse } from '@playwright/test';
import { E2E_API_URL } from './env';

/** A run-unique bookable stay: one hotel, one room type with one room on each night of [checkIn, checkOut). */
export interface Stay {
  readonly hotelId: string;
  readonly hotelName: string;
  readonly roomTypeId: string;
  readonly roomTypeName: string;
  /** ISO dates (yyyy-MM-dd); checkOut is the morning after the last night (half-open range). */
  readonly checkIn: string;
  readonly checkOut: string;
}

export interface StayOptions {
  /** Rooms sellable per night (default 1: one booking sells the room type out). */
  readonly total?: number;
  /** Nights in the stay (default 3). */
  readonly nights?: number;
  /** Price of each night, MAD (default "850.00"). */
  readonly priceMad?: string;
  /** Room type capacity (default 2). */
  readonly capacity?: number;
}

/** Admin endpoints as the HOTEL_ADMIN the token belongs to. Dispose the context when done. */
export async function adminApi(token: string): Promise<APIRequestContext> {
  return request.newContext({
    baseURL: E2E_API_URL,
    extraHTTPHeaders: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
}

/**
 * Creates a fresh hotel in Marrakech through the admin API, with one room type, inventory and rates for a stay
 * starting 30 days ahead (UTC; inside the 180-day booking window). Every call makes its own hotel, so tests and
 * repeated runs never share rooms and the same dates are safe.
 *
 * The hotel page (/hotels/{id}) reads Postgres and works at once; search reads Elasticsearch, which learns of the
 * hotel through outbox -> Kafka -> indexer (see README.md for the delay).
 */
export async function createStayHotel(api: APIRequestContext, options: StayOptions = {}): Promise<Stay> {
  const { total = 1, nights = 3, priceMad = '850.00', capacity = 2 } = options;
  const runId = Date.now();
  const hotelName = `E2E Riad ${runId}`;
  const roomTypeName = 'Chambre Atlas';

  const hotel = await json<{ id: string }>(
    await api.post('/api/v1/admin/hotels', {
      data: {
        name: hotelName,
        city: 'Marrakech',
        address: 'Derb E2E, Médina, Marrakech',
        stars: 4,
        amenities: ['wifi', 'breakfast'],
        lat: 31.6295,
        lon: -7.9811,
      },
    }),
    201,
    'create hotel',
  );

  const roomType = await json<{ id: string }>(
    await api.post(`/api/v1/admin/hotels/${hotel.id}/room-types`, {
      data: { name: roomTypeName, capacity, bedConfig: '1 lit double' },
    }),
    201,
    'create room type',
  );

  const first = addDays(todayUtc(), 30);
  const dates = Array.from({ length: nights }, (_, i) => isoDate(addDays(first, i)));

  await expectStatus(
    await api.put(`/api/v1/admin/room-types/${roomType.id}/inventory`, {
      data: dates.map((night) => ({ night, total })),
    }),
    204,
    'set inventory',
  );
  await expectStatus(
    await api.put(`/api/v1/admin/room-types/${roomType.id}/rates`, {
      data: dates.map((night) => ({ night, priceMad, refundable: true })),
    }),
    204,
    'set rates',
  );

  return {
    hotelId: hotel.id,
    hotelName,
    roomTypeId: roomType.id,
    roomTypeName,
    checkIn: dates[0],
    checkOut: isoDate(addDays(first, nights)),
  };
}

/**
 * Retires a hotel (PUT status INACTIVE: there is no DELETE), so it leaves search and the city's results stay short
 * for later runs. Its reservations stay listed in My reservations.
 */
export async function retireHotel(api: APIRequestContext, hotelId: string): Promise<void> {
  const hotel = await json<Record<string, unknown>>(
    await api.get(`/api/v1/admin/hotels/${hotelId}`),
    200,
    'read hotel',
  );
  const { name, city, address, stars, amenities, lat, lon } = hotel;
  await expectStatus(
    await api.put(`/api/v1/admin/hotels/${hotelId}`, {
      data: { name, city, address, stars, amenities, lat, lon, status: 'INACTIVE' },
    }),
    200,
    'retire hotel',
  );
}

/** The hotel page for `stay`, 2 guests in 1 room. */
export function hotelPath(stay: Stay, guests = 2, rooms = 1): string {
  const q = new URLSearchParams({
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
    guests: String(guests),
    rooms: String(rooms),
  });
  return `/hotels/${stay.hotelId}?${q.toString()}`;
}

async function expectStatus(res: APIResponse, status: number, what: string): Promise<void> {
  if (res.status() !== status) {
    throw new Error(`${what}: expected HTTP ${status}, got ${res.status()} ${await res.text()}`);
  }
}

async function json<T>(res: APIResponse, status: number, what: string): Promise<T> {
  await expectStatus(res, status, what);
  return (await res.json()) as T;
}

function todayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
