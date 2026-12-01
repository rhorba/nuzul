import { DOCUMENT } from '@angular/common';
import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { APP_CONFIG } from '../config/app-config';
import { AuthService } from './auth.service';

/**
 * True when `requestUrl` targets the API: same origin as the API (this page's origin for a relative base such as
 * "/api") and a path equal to the base path or below it ("/api" or "/api/..."; never "/apix"). Both URLs are
 * resolved and normalised by the browser's URL parser first, so "//evil.example/api" or "/api/../x" cannot slip
 * through. Deliberately not the library's secureRoutes, which is a plain string-prefix match.
 */
export function isApiUrl(requestUrl: string, apiBaseUrl: string, documentBaseUrl: string): boolean {
  let target: URL;
  let base: URL;
  try {
    target = new URL(requestUrl, documentBaseUrl);
    base = new URL(apiBaseUrl, documentBaseUrl);
  } catch {
    return false;
  }
  if (target.origin !== base.origin) {
    return false;
  }
  const prefix = base.pathname.replace(/\/+$/, '');
  return target.pathname === prefix || target.pathname.startsWith(`${prefix}/`);
}

/** Adds the bearer access token to API calls only; Keycloak and any other host never see it. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(AuthService).accessToken();
  if (!token) {
    return next(req);
  }
  const { apiBaseUrl } = inject(APP_CONFIG);
  const documentBaseUrl = inject(DOCUMENT).baseURI;
  if (!isApiUrl(req.url, apiBaseUrl, documentBaseUrl)) {
    return next(req);
  }
  return next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
};
