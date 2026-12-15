// Story 6.4: where the stack under load runs. load/run.sh starts k6 on the compose network, so the defaults are the
// in-network names. LOCAL ONLY: the Keycloak admin login is compose's bootstrap admin, never a real credential.
export const API = __ENV.API_URL || 'http://nuzul-api-load:8080';
export const KEYCLOAK = __ENV.KEYCLOAK_URL || 'http://keycloak:8080';
export const REALM = __ENV.KEYCLOAK_REALM || 'nuzul';
export const KC_ADMIN_USER = __ENV.KEYCLOAK_ADMIN_USER || 'admin';
export const KC_ADMIN_PASSWORD = __ENV.KEYCLOAK_ADMIN_PASSWORD || 'admin';

// One id per run: users, client and hotel names carry it, so a failed teardown never collides with the next run.
export const RUN_ID = __ENV.RUN_ID || `${Date.now()}`;

export const JSON_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json' };
