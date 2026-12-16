// Story 6.4: temporary identities for a load run, through the LOCAL Keycloak's admin API. deploy/keycloak/realm-nuzul.json
// is not changed: the realm has no client that allows a password grant, so setup() adds one (nuzul-loadtest, public,
// password grant only, audience nuzul-api like nuzul-web) and removes it, with the users, in teardown().
//
// Each guest is its own user: the API's rate limits are per guest (30 holds a minute, 5 unpaid holds), so 500 VUs
// sharing one user would measure the limiter, not the inventory guard.
import http from 'k6/http';
import { fail } from 'k6';
import { JSON_HEADERS, KC_ADMIN_PASSWORD, KC_ADMIN_USER, KEYCLOAK, REALM, RUN_ID } from './config.js';

export const CLIENT_ID = `nuzul-loadtest-${RUN_ID}`;
const ADMIN_BASE = `${KEYCLOAK}/admin/realms/${REALM}`;
const PASSWORD = `load-${RUN_ID}`;
const BATCH = 25;

function expect(res, status, what) {
  if (res.status !== status) {
    fail(`${what}: HTTP ${res.status} ${String(res.body).slice(0, 300)}`);
  }
  return res;
}

function adminToken() {
  const res = expect(
    http.post(`${KEYCLOAK}/realms/master/protocol/openid-connect/token`, {
      grant_type: 'password',
      client_id: 'admin-cli',
      username: KC_ADMIN_USER,
      password: KC_ADMIN_PASSWORD,
    }),
    200,
    'keycloak admin token',
  );
  return res.json('access_token');
}

function adminHeaders(token) {
  return { headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` } };
}

function createClient(token) {
  expect(
    http.post(
      `${ADMIN_BASE}/clients`,
      JSON.stringify({
        clientId: CLIENT_ID,
        publicClient: true,
        directAccessGrantsEnabled: true,
        standardFlowEnabled: false,
        protocolMappers: [
          {
            name: 'audience-nuzul-api',
            protocol: 'openid-connect',
            protocolMapper: 'oidc-audience-mapper',
            config: {
              'included.client.audience': 'nuzul-api',
              'access.token.claim': 'true',
              'id.token.claim': 'false',
            },
          },
        ],
      }),
      adminHeaders(token),
    ),
    201,
    'create load-test client',
  );
}

function realmRole(token, name) {
  return expect(http.get(`${ADMIN_BASE}/roles/${name}`, adminHeaders(token)), 200, `read role ${name}`).json();
}

function userRequest(token, username) {
  return {
    method: 'POST',
    url: `${ADMIN_BASE}/users`,
    body: JSON.stringify({
      username,
      email: `${username}@load.nuzul.local`,
      emailVerified: true,
      firstName: 'Load',
      lastName: username,
      enabled: true,
      credentials: [{ type: 'password', value: PASSWORD, temporary: false }],
    }),
    params: adminHeaders(token),
  };
}

function userId(res, username) {
  if (res.status !== 201) {
    fail(`create user ${username}: HTTP ${res.status} ${String(res.body).slice(0, 300)}`);
  }
  const location = res.headers.Location || res.headers.location;
  return location.substring(location.lastIndexOf('/') + 1);
}

function passwordGrant(username) {
  return {
    method: 'POST',
    url: `${KEYCLOAK}/realms/${REALM}/protocol/openid-connect/token`,
    body: { grant_type: 'password', client_id: CLIENT_ID, username, password: PASSWORD, scope: 'openid' },
  };
}

/**
 * Creates the client, `guests` users with role GUEST and (when `admin`) one HOTEL_ADMIN, and signs them all in.
 * Returns { guests: [token...], admin: token | null }. Tokens live 300 s (realm accessTokenLifespan): use them in the
 * run that follows, not later.
 */
export function provision(guests, { admin = false } = {}) {
  const token = adminToken();
  createClient(token);
  const guestRole = realmRole(token, 'GUEST');
  const adminRole = admin ? realmRole(token, 'HOTEL_ADMIN') : null;

  const users = [];
  for (let i = 0; i < guests; i++) users.push({ name: `lt${RUN_ID}-g${i}`, role: guestRole });
  if (admin) users.push({ name: `lt${RUN_ID}-admin`, role: adminRole });

  for (let i = 0; i < users.length; i += BATCH) {
    const chunk = users.slice(i, i + BATCH);
    const created = http.batch(chunk.map((u) => userRequest(token, u.name)));
    const roleCalls = created.map((res, j) => ({
      method: 'POST',
      url: `${ADMIN_BASE}/users/${userId(res, chunk[j].name)}/role-mappings/realm`,
      body: JSON.stringify([chunk[j].role]),
      params: adminHeaders(token),
    }));
    http.batch(roleCalls).forEach((res, j) => expect(res, 204, `role for ${chunk[j].name}`));
  }

  const tokens = [];
  for (let i = 0; i < users.length; i += BATCH) {
    const chunk = users.slice(i, i + BATCH);
    http.batch(chunk.map((u) => passwordGrant(u.name))).forEach((res, j) => {
      tokens.push(expect(res, 200, `sign in ${chunk[j].name}`).json('access_token'));
    });
  }

  return { guests: tokens.slice(0, guests), admin: admin ? tokens[guests] : null };
}

/** Removes this run's users and client. Safe to call after a partial provision. */
export function deprovision() {
  const token = adminToken();
  for (;;) {
    const page = http.get(`${ADMIN_BASE}/users?search=lt${RUN_ID}-&max=200&briefRepresentation=true`, adminHeaders(token));
    const ids = page.status === 200 ? page.json().map((u) => u.id) : [];
    if (ids.length === 0) break;
    http.batch(ids.map((id) => ({ method: 'DELETE', url: `${ADMIN_BASE}/users/${id}`, params: adminHeaders(token) })));
  }
  const clients = http.get(`${ADMIN_BASE}/clients?clientId=${CLIENT_ID}`, adminHeaders(token));
  if (clients.status === 200) {
    clients.json().forEach((c) => http.del(`${ADMIN_BASE}/clients/${c.id}`, null, adminHeaders(token)));
  }
}
