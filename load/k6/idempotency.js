// Story 6.4: an idempotency storm. One guest's client retries the same reserve request (same Idempotency-Key) from 50
// connections at once, the race the unique index reservation_idem settles (system design, "Idempotency"). Expected:
// one reservation, one room taken, and every 201 names that same reservation.
//
// The reservation rate limit (30 POSTs a minute per guest) runs before the handler and counts replays too, so about
// 20 of the 50 answers are 429: allowed here, as is 201. Anything else fails the run.
// Every 201 prints "IDEM id=<id>"; load/run.sh counts the distinct ids (k6 VUs share no memory) and the database rows.
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { API, JSON_HEADERS } from './lib/config.js';
import { deprovision, provision } from './lib/keycloak.js';
import { createStayHotel, retireHotel } from './lib/hotel.js';

const STORM = Number(__ENV.STORM || 50);

const created = new Counter('idem_201');
const limited = new Counter('idem_429');
const other = new Counter('idem_other');

export const options = {
  setupTimeout: '5m',
  scenarios: {
    storm: { executor: 'per-vu-iterations', vus: STORM, iterations: 1, maxDuration: '2m' },
  },
  thresholds: {
    idem_201: ['count>=1'],
    idem_other: ['count==0'],
    checks: ['rate==1'],
  },
  summaryTrendStats: ['min', 'med', 'p(95)', 'max'],
};

export function setup() {
  const identities = provision(1, { admin: true });
  const stay = createStayHotel(identities.admin, { total: 5, nights: 2 });
  return { guest: identities.guests[0], admin: identities.admin, stay, key: crypto.randomUUID() };
}

function reserve(data) {
  return http.post(
    `${API}/api/v1/reservations`,
    JSON.stringify({ roomTypeId: data.stay.roomTypeId, checkIn: data.stay.checkIn, checkOut: data.stay.checkOut, rooms: 1 }),
    {
      headers: { ...JSON_HEADERS, Authorization: `Bearer ${data.guest}`, 'Idempotency-Key': data.key },
      tags: { name: 'reserve-replay' },
    },
  );
}

export default function (data) {
  const res = reserve(data);
  if (res.status === 201) {
    created.add(1);
    console.log(`IDEM id=${res.json('id')}`);
  } else if (res.status === 429) {
    limited.add(1);
  } else {
    other.add(1);
    console.error(`replay: unexpected HTTP ${res.status} ${String(res.body).slice(0, 200)}`);
  }
}

export function teardown(data) {
  if (data && data.guest) {
    const list = http.get(`${API}/api/v1/reservations?scope=upcoming&size=50`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${data.guest}` },
    });
    check(list, { 'the guest has exactly one reservation': (r) => r.status === 200 && r.json('items').length === 1 });
    console.log(`IDEM listed=${list.status === 200 ? listedIds(list) : 'HTTP ' + list.status}`);
  }
  if (data && data.admin && data.stay) {
    retireHotel(data.admin, data.stay.hotelId);
  }
  deprovision();
}

function listedIds(res) {
  return res.json('items').map((i) => i.id).join(',');
}
