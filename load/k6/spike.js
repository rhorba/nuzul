// Story 6.4, the release gate of the test strategy ("Load"): 500 guests try to reserve one of 10 rooms at the same
// moment. Expected: exactly 10 holds (201) and 490 SOLD_OUT (409), no other answer, and the 10 winners all confirm.
// load/run.sh then checks the database (reserved never above total, 10 CONFIRMED) and the Prometheus counters.
//
// One VU = one guest (own token, own Idempotency-Key): see lib/keycloak.js. All VUs start together and send one
// request each; nothing retries, so every answer is counted exactly once.
import http from 'k6/http';
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import { API, JSON_HEADERS } from './lib/config.js';
import { deprovision, provision } from './lib/keycloak.js';
import { createStayHotel, retireHotel } from './lib/hotel.js';

const GUESTS = Number(__ENV.GUESTS || 500);
const ROOMS = Number(__ENV.ROOMS || 10);

const held = new Counter('reserve_held');
const soldOut = new Counter('reserve_sold_out');
const otherAnswer = new Counter('reserve_other');
const confirmed = new Counter('confirm_ok');
const confirmFailed = new Counter('confirm_failed');
// Reported, not gated (see thresholds): reserve latency on its own, without the confirms.
const reserveMs = new Trend('reserve_duration', true);

export const options = {
  setupTimeout: '10m',
  teardownTimeout: '5m',
  scenarios: {
    spike: { executor: 'per-vu-iterations', vus: GUESTS, iterations: 1, maxDuration: '3m' },
  },
  thresholds: {
    reserve_held: [`count==${ROOMS}`],
    reserve_sold_out: [`count==${GUESTS - ROOMS}`],
    reserve_other: ['count==0'],
    confirm_ok: [`count==${ROOMS}`],
    confirm_failed: ['count==0'],
    // Latency is reported, not gated: 500 requests in the same instant are ~33x the designed peak (system design,
    // capacity math: ~15 reservations/s), so they queue on the pool of 10 whatever the code does. The reserve p95 NFR
    // is gated by reserve-rate.js at the designed peak and a 10x flash step.
    checks: ['rate==1'],
  },
  summaryTrendStats: ['min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  const identities = provision(GUESTS, { admin: true });
  const stay = createStayHotel(identities.admin, { total: ROOMS, nights: 2 });
  return { guests: identities.guests, admin: identities.admin, stay };
}

export default function (data) {
  const token = data.guests[__VU - 1];
  const auth = { ...JSON_HEADERS, Authorization: `Bearer ${token}` };
  const res = http.post(
    `${API}/api/v1/reservations`,
    JSON.stringify({ roomTypeId: data.stay.roomTypeId, checkIn: data.stay.checkIn, checkOut: data.stay.checkOut, rooms: 1 }),
    { headers: { ...auth, 'Idempotency-Key': crypto.randomUUID() }, tags: { name: 'reserve' } },
  );
  reserveMs.add(res.timings.duration);

  if (res.status === 201) {
    held.add(1);
    const confirm = http.post(
      `${API}/api/v1/reservations/${res.json('id')}/confirm`,
      JSON.stringify({ paymentToken: 'tok_demo_4242' }),
      { headers: auth, tags: { name: 'confirm' } },
    );
    const ok = check(confirm, { 'confirm is 200 CONFIRMED': (r) => r.status === 200 && r.json('status') === 'CONFIRMED' });
    (ok ? confirmed : confirmFailed).add(1);
  } else if (res.status === 409) {
    soldOut.add(1);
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
