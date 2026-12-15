// Story 6.4: the read path against the system design's latency targets (search p95 < 300 ms, hotel page p95 < 250 ms),
// anonymous like most of the traffic (read:write ~100:1). Arrival-rate executors: k6 starts requests at the given rate
// whatever the latency, so a slow API shows as latency and dropped iterations, not as a quietly lower rate.
//
// Stays are drawn from 12 date windows over the seeded cities and their hotels, so the hotel page's 30 s Redis cache
// sees both hits and misses (a few dozen keys, many requests each), as a popular-dates crowd would.
import http from 'k6/http';
import { check, fail } from 'k6';
import { API } from './lib/config.js';

const PEAK_SEARCH = Number(__ENV.PEAK_SEARCH_RPS || 100);
const PEAK_HOTEL = Number(__ENV.PEAK_HOTEL_RPS || 50);
const WINDOWS = 12;

function ramp(peak) {
  return [
    { target: Math.round(peak / 4), duration: '30s' },
    { target: peak, duration: '1m' },
    { target: peak, duration: '2m' },
    { target: 0, duration: '15s' },
  ];
}

export const options = {
  scenarios: {
    search: {
      executor: 'ramping-arrival-rate', exec: 'search', startRate: 1, timeUnit: '1s',
      preAllocatedVUs: 50, maxVUs: 300, stages: ramp(PEAK_SEARCH),
    },
    hotel: {
      executor: 'ramping-arrival-rate', exec: 'hotel', startRate: 1, timeUnit: '1s',
      preAllocatedVUs: 30, maxVUs: 200, stages: ramp(PEAK_HOTEL),
    },
  },
  thresholds: {
    'http_req_duration{name:search}': ['p(95)<300'],
    'http_req_duration{name:hotel}': ['p(95)<250'],
    http_req_failed: ['rate<0.01'],
    dropped_iterations: ['count==0'],
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

function isoDate(daysFromToday) {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  return d.toISOString().slice(0, 10);
}

/** Window i: check-in 14 + 5i days out, 1–3 nights. */
function stay(i) {
  const start = 14 + 5 * i;
  return { checkIn: isoDate(start), checkOut: isoDate(start + 1 + (i % 3)) };
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

export function setup() {
  const cities = http.get(`${API}/api/v1/cities`).json('cities');
  if (!cities || cities.length === 0) fail('no cities: start the API with APP_SEED_ENABLED=true (load/run.sh up does)');
  const s = stay(0);
  const hotels = [];
  cities.forEach((city) => {
    const page = http.get(
      `${API}/api/v1/search?city=${encodeURIComponent(city)}&checkIn=${s.checkIn}&checkOut=${s.checkOut}&guests=2&rooms=1&size=50`,
    );
    if (page.status === 200) page.json('items').forEach((h) => hotels.push(h.hotelId));
  });
  if (hotels.length === 0) fail('search found no seeded hotels');
  return { cities, hotels };
}

export function search(data) {
  const s = stay(Math.floor(Math.random() * WINDOWS));
  const res = http.get(
    `${API}/api/v1/search?city=${encodeURIComponent(pick(data.cities))}&checkIn=${s.checkIn}&checkOut=${s.checkOut}` +
      `&guests=${1 + Math.floor(Math.random() * 2)}&rooms=1`,
    { tags: { name: 'search' } },
  );
  check(res, { 'search 200': (r) => r.status === 200 });
}

export function hotel(data) {
  const s = stay(Math.floor(Math.random() * WINDOWS));
  const res = http.get(
    `${API}/api/v1/hotels/${pick(data.hotels)}?checkIn=${s.checkIn}&checkOut=${s.checkOut}&guests=2&rooms=1`,
    { tags: { name: 'hotel' } },
  );
  check(res, { 'hotel page 200': (r) => r.status === 200 });
}
