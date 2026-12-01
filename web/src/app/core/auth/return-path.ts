/** sessionStorage key for the in-app path to land on after the Keycloak round trip. */
export const RETURN_PATH_KEY = 'nuzul.auth.returnPath';

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/**
 * Only same-app paths: must start with "/" but not "//" or "/\" (both mean another host to a browser). Control
 * characters are refused too, since browsers strip tabs and newlines from URLs ("/\t/evil" becomes "//evil").
 */
export function isSafeReturnPath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.startsWith('/') &&
    !path.startsWith('//') &&
    !path.startsWith('/\\') &&
    !CONTROL_CHARS.test(path)
  );
}

export function safeReturnPath(path: unknown): string {
  return isSafeReturnPath(path) ? path : '/';
}
