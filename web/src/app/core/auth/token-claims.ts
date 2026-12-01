/** Claims as a plain record; values are untrusted until checked. */
export type Claims = Readonly<Record<string, unknown>>;

/**
 * Decodes a JWT payload for display and UI decisions only. The library has already validated the id token; the API
 * validates the access token on every call, so no signature check happens here. Returns null for anything malformed.
 */
export function decodeJwtPayload(token: string | null | undefined): Claims | null {
  const part = token?.split('.')[1];
  if (!part) {
    return null;
  }
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const payload: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof payload === 'object' && payload !== null && !Array.isArray(payload) ? (payload as Claims) : null;
  } catch {
    return null;
  }
}

function nonEmpty(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** given_name, else preferred_username unless it is an e-mail address (Keycloak can use the e-mail as username). */
export function displayNameFrom(idClaims: Claims | null): string | null {
  const given = nonEmpty(idClaims?.['given_name']);
  if (given) {
    return given;
  }
  const username = nonEmpty(idClaims?.['preferred_username']);
  return username && !username.includes('@') ? username : null;
}

/** Keycloak realm roles (realm_access.roles of the access token); anything not a string is dropped. */
export function realmRolesFrom(accessClaims: Claims | null): readonly string[] {
  const realmAccess = accessClaims?.['realm_access'];
  if (typeof realmAccess !== 'object' || realmAccess === null) {
    return [];
  }
  const roles = (realmAccess as Record<string, unknown>)['roles'];
  return Array.isArray(roles) ? roles.filter((r): r is string => typeof r === 'string') : [];
}
