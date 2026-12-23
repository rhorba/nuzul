import { InjectionToken } from '@angular/core';

/** Settings that differ per environment. Served as /config.json so one image runs everywhere. */
export interface AppConfig {
  /** Keycloak realm URL, e.g. http://localhost:8180/realms/nuzul */
  readonly oidcIssuer: string;
  /** Public OIDC client of the SPA, e.g. nuzul-web */
  readonly oidcClientId: string;
  /** Where the API lives: a path on this origin (/api) or an absolute http(s) URL */
  readonly apiBaseUrl: string;
  /** PrimeUI license key (public: every visitor can read it). Absent: PrimeNG shows its license badge */
  readonly primeuiLicense?: string;
}

export const APP_CONFIG = new InjectionToken<AppConfig>('APP_CONFIG');

export class AppConfigError extends Error {
  override readonly name = 'AppConfigError';
}

const CLIENT_ID = /^[A-Za-z0-9._-]{1,64}$/;

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password;
  } catch {
    return false;
  }
}

function requireString(raw: Record<string, unknown>, key: keyof AppConfig): string {
  const value = raw[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new AppConfigError(`config.json: "${key}" is missing or empty`);
  }
  return value.trim();
}

function optionalString(raw: Record<string, unknown>, key: keyof AppConfig): string | undefined {
  const value = raw[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new AppConfigError(`config.json: "${key}" must be a string`);
  }
  return value.trim() || undefined;
}

/** Validates the raw JSON; throws AppConfigError naming the first bad key. Trailing slashes are removed. */
export function parseAppConfig(raw: unknown): AppConfig {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new AppConfigError('config.json: expected a JSON object');
  }
  const record = raw as Record<string, unknown>;
  const oidcIssuer = requireString(record, 'oidcIssuer').replace(/\/+$/, '');
  const oidcClientId = requireString(record, 'oidcClientId');
  const apiBaseUrl = requireString(record, 'apiBaseUrl').replace(/\/+$/, '');

  if (!isHttpUrl(oidcIssuer)) {
    throw new AppConfigError('config.json: "oidcIssuer" must be an http(s) URL');
  }
  if (!CLIENT_ID.test(oidcClientId)) {
    throw new AppConfigError('config.json: "oidcClientId" has unexpected characters');
  }
  const relativePath = apiBaseUrl.startsWith('/') && !apiBaseUrl.startsWith('//');
  if (!relativePath && !isHttpUrl(apiBaseUrl)) {
    throw new AppConfigError('config.json: "apiBaseUrl" must be a path starting with / or an http(s) URL');
  }
  const primeuiLicense = optionalString(record, 'primeuiLicense');
  return { oidcIssuer, oidcClientId, apiBaseUrl, ...(primeuiLicense && { primeuiLicense }) };
}

/** Fetches /config.json without caching; any failure becomes an AppConfigError. */
export async function loadAppConfig(fetchFn: typeof fetch = fetch, url = '/config.json'): Promise<AppConfig> {
  let response: Response;
  try {
    response = await fetchFn(url, { cache: 'no-store' });
  } catch {
    throw new AppConfigError(`config.json: could not be fetched from ${url}`);
  }
  if (!response.ok) {
    throw new AppConfigError(`config.json: HTTP ${response.status} from ${url}`);
  }
  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    throw new AppConfigError('config.json: not valid JSON');
  }
  return parseAppConfig(raw);
}
