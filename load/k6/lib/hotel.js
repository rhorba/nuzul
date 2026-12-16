// Story 6.4: a fresh hotel for a run, through the admin API, like web/e2e/support/admin-api.ts (createStayHotel,
// retireHotel). A new hotel per run keeps runs independent: no earlier run's holds or sales on its inventory.
import http from 'k6/http';
import { fail } from 'k6';
import { API, JSON_HEADERS, RUN_ID } from './config.js';

function call(method, path, token, body, status, what) {
  const res = http.request(method, `${API}${path}`, body === undefined ? null : JSON.stringify(body), {
    headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` },
  });
  if (res.status !== status) {
    fail(`${what}: HTTP ${res.status} ${String(res.body).slice(0, 300)}`);
  }
  return res;
}

function isoDate(d) {
  return d.toISOString().slice(0, 10);
}

/** A hotel with one room type: `total` rooms on each of `nights` nights starting 30 days from today (UTC). */
export function createStayHotel(adminToken, { total, nights = 2, priceMad = '850.00' }) {
  const hotel = call(
    'POST',
    '/api/v1/admin/hotels',
    adminToken,
    {
      name: `Load Riad ${RUN_ID}`,
      city: 'Marrakech',
      address: 'Derb Load, Médina, Marrakech',
      stars: 4,
      amenities: ['wifi'],
      lat: 31.6295,
      lon: -7.9811,
    },
    201,
    'create hotel',
  ).json();
  const roomType = call(
    'POST',
    `/api/v1/admin/hotels/${hotel.id}/room-types`,
    adminToken,
    { name: 'Chambre Atlas', capacity: 2, bedConfig: '1 lit double' },
    201,
    'create room type',
  ).json();

  const first = new Date();
  first.setUTCHours(0, 0, 0, 0);
  first.setUTCDate(first.getUTCDate() + 30);
  const dates = [];
  for (let i = 0; i < nights; i++) {
    const d = new Date(first);
    d.setUTCDate(first.getUTCDate() + i);
    dates.push(isoDate(d));
  }
  const checkOut = new Date(first);
  checkOut.setUTCDate(first.getUTCDate() + nights);

  call('PUT', `/api/v1/admin/room-types/${roomType.id}/inventory`, adminToken,
    dates.map((night) => ({ night, total })), 204, 'set inventory');
  call('PUT', `/api/v1/admin/room-types/${roomType.id}/rates`, adminToken,
    dates.map((night) => ({ night, priceMad, refundable: true })), 204, 'set rates');

  return { hotelId: hotel.id, roomTypeId: roomType.id, checkIn: dates[0], checkOut: isoDate(checkOut), total, nights };
}

/** Retires the hotel (status INACTIVE; there is no DELETE), so it leaves search for later runs. */
export function retireHotel(adminToken, hotelId) {
  const h = call('GET', `/api/v1/admin/hotels/${hotelId}`, adminToken, undefined, 200, 'read hotel').json();
  call('PUT', `/api/v1/admin/hotels/${hotelId}`, adminToken,
    { name: h.name, city: h.city, address: h.address, stars: h.stars, amenities: h.amenities, lat: h.lat, lon: h.lon,
      status: 'INACTIVE' },
    200, 'retire hotel');
}
