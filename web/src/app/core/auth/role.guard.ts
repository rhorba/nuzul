import { inject } from '@angular/core';
import { CanMatchFn, Router, UrlSegment } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * Route needs a realm role. Signed out: off to login, back here afterwards. Signed in without the role: the route
 * does not match, so the "**" not-found page renders at the same URL (the API answers 404, not 403, for the same
 * reason: no hint that the page exists).
 */
export function roleGuard(role: string): CanMatchFn {
  return (_route, segments: UrlSegment[]) => {
    const auth = inject(AuthService);
    if (!auth.isAuthenticated()) {
      const router = inject(Router);
      const attempted = router.currentNavigation()?.extractedUrl;
      auth.login(attempted ? router.serializeUrl(attempted) : `/${segments.map((s) => s.path).join('/')}`);
      return false;
    }
    return auth.hasRole(role);
  };
}
