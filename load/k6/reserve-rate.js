// Story 6.4: the reserve p95 NFR (system design: reserve p95 < 500 ms) at the load the system is designed for, not at
// the spike's 500-in-one-instant burst. Two steps on one room type with 1000 rooms (the inventory maximum), one night:
//   steady  15 reserves/s for 60 s (the designed peak, capacity math): ~900 requests, all while rooms are left;
//   flash   150 reserves/s for 30 s (10x): stock sells out within the first second, so this step is mostly requests
//           for a sold-out stay, each still taking the hot row lock (a lock-free pre-check was tried and reverted:
//           it made this step 10x slower, see docs/load-test-nuzul.md).
// Both steps are gated at p95 < 500 ms. Every room must be held exactly once (load/run.sh checks the database too).
//
// 500 guests take the requests round-robin: at most 2 holds each (cap 5) and ~11 requests each over the run (rate limit
// 30/min). Arrival-rate executors: a request is started on schedule whatever the latency, so slowness shows as latency
// (and dropped_iterations if VUs run out), never as a lower request rate. No confirm: this measures reserve only.
import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { Counter, Trend } from 'k6/metrics';
import { API, JSON_HEADERS } from './lib/config.js';
import { deprovision, provision } from './lib/keycloak.js';
import { createStayHotel, retireHotel } from './lib/hotel.js';

const GUESTS = Number(__ENV.GUESTS || 500);
const ROOMS = Number(__ENV.ROOMS || 1000);
const PEAK_RATE = Number(__ENV.PEAK_RATE || 15);

const held = new Counter('reserve_held');
const soldOut = new Counter('reserve_sold_out');
const otherAnswer = new Counter('reserve_other');
const heldMs = new Trend('reserve_held_duration', true);
const soldOutMs = new Trend('reserve_sold_out_duration', true);

export const options = {
  setupTimeout: '10m',
  teardownTimeout: '5m',
  scenarios: {
    steady: {
      executor: 'constant-arrival-rate', rate: PEAK_RATE, timeUnit: '1s', duration: '60s',
      preAllocatedVUs: 50, maxVUs: 300,
    },
    flash: {
      executor: 'constant-arrival-rate', rate: PEAK_RATE * 10, timeUnit: '1s', duration: '30s', startTime: '60s',
      preAllocatedVUs: 300, maxVUs: 1000,
    },
  },
  thresholds: {
    'http_req_duration{name:reserve,scenario:steady}': ['p(95)<500'],
    'http_req_duration{name:reserve,scenario:flash}': ['p(95)<500'],
    reserve_held: [`count==${ROOMS}`],
    reserve_other: ['count==0'],
    checks: ['rate==1'],
  },
  summaryTrendStats: ['min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  const identities = provision(GUESTS, { admin: true });
  const stay = createStayHotel(identities.admin, { total: ROOMS, nights: 1 });
  return { guests: identities.guests, admin: identities.admin, stay };
}

export default function (data) {
  const token = data.guests[exec.scenario.iterationInTest % GUESTS];
  const res = http.post(
    `${API}/api/v1/reservations`,
    JSON.stringify({ roomTypeId: data.stay.roomTypeId, checkIn: data.stay.checkIn, checkOut: data.stay.checkOut, rooms: 1 }),
    {
      headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}`, 'Idempotency-Key': crypto.randomUUID() },
      tags: { name: 'reserve' },
    },
  );
  if (res.status === 201) {
    held.add(1);
    heldMs.add(res.timings.duration);
  } else if (res.status === 409) {
    soldOut.add(1);
    soldOutMs.add(res.timings.duration);
    check(res, { '409 says SOLD_OUT': (r) => r.json('code') === 'SOLD_OUT' });
  } else {
    otherAnswer.add(1);
    console.error(`reserve: unexpected HTTP ${res.status} ${String(res.body).slice(0, 200)}`);
  }
}

export function teardown(data) {
  if (data && data.admin && data.stay) {
    retireHotel(data.admin, data.stay.hotelId);
  }
  deprovision();
}
