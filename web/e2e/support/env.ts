/**
 * Where the stack under test lives and who signs in. Defaults are the local compose stack and the demo users of
 * deploy/keycloak/realm-nuzul.json: local-only demo credentials, never real ones.
 */
function env(name: string, fallback: string): string {
  const value = process.env[name];
  return value && value.trim() !== '' ? value.trim() : fallback;
}

/** The SPA (production nginx image). */
export const E2E_BASE_URL = env('E2E_BASE_URL', 'http://localhost:4200');
/** The API origin, without /api, for direct calls from helpers (admin setup). The browser reaches the API on the
 * app origin instead (E2E_BASE_URL/api, through the e2e proxy). */
export const E2E_API_URL = env('E2E_API_URL', 'http://localhost:8080');
/** Mailpit's HTTP API and UI. */
export const E2E_MAILPIT_URL = env('E2E_MAILPIT_URL', 'http://localhost:8025');

export interface E2eUser {
  readonly username: string;
  readonly password: string;
}

/** Realm role GUEST. */
export const GUEST: E2eUser = {
  username: env('E2E_GUEST_USER', 'guest@nuzul.local'),
  password: env('E2E_GUEST_PASSWORD', 'guest'),
};

/** Realm roles GUEST and HOTEL_ADMIN. */
export const ADMIN: E2eUser = {
  username: env('E2E_ADMIN_USER', 'admin@nuzul.local'),
  password: env('E2E_ADMIN_PASSWORD', 'admin'),
};
