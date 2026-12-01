import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { OidcSecurityService } from 'angular-auth-oidc-client';
import { EMPTY, catchError, filter, firstValueFrom, forkJoin, of, switchMap, take, timeout } from 'rxjs';
import { InMemorySecurityStorage } from './in-memory-security-storage';
import { RETURN_PATH_KEY, isSafeReturnPath, safeReturnPath } from './return-path';
import { decodeJwtPayload, displayNameFrom, realmRolesFrom } from './token-claims';

/** The silent startup check never holds the app longer than this; a slow or absent Keycloak means "signed out". */
export const STARTUP_AUTH_TIMEOUT_MS = 5000;

/**
 * Cap for completing a returning login (discovery, code exchange, signing keys). Longer than the silent cap: timing
 * out cancels the code exchange, and the single-use code cannot be retried.
 */
export const CALLBACK_AUTH_TIMEOUT_MS = 30000;

/** Full-page navigation to Keycloak (authorize, end_session). A token so tests can observe it instead of leaving. */
export const AUTH_REDIRECT = new InjectionToken<(url: string) => void>('AUTH_REDIRECT', {
  providedIn: 'root',
  factory: () => {
    const doc = inject(DOCUMENT);
    return (url: string) => doc.defaultView?.location.assign(url);
  },
});

interface Session {
  readonly accessToken: string;
  readonly displayName: string | null;
  readonly roles: readonly string[];
}

/**
 * The app's only door to OIDC: components and guards use this, never OidcSecurityService. Tokens live in memory
 * (InMemorySecurityStorage); the state below is rebuilt whenever the library reports a new authentication result,
 * including silent renewals.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly oidc = inject(OidcSecurityService);
  private readonly storage = inject(InMemorySecurityStorage);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);
  private readonly redirect = inject(AUTH_REDIRECT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly session = signal<Session | null>(null);

  readonly isAuthenticated = computed(() => this.session() !== null);
  /** Given name or username from the id token; null when only an e-mail is available (never shown). */
  readonly displayName = computed(() => this.session()?.displayName ?? null);
  readonly roles = computed(() => this.session()?.roles ?? []);

  constructor() {
    this.oidc.isAuthenticated$
      .pipe(
        switchMap(({ isAuthenticated }) =>
          isAuthenticated ? forkJoin([this.oidc.getAccessToken(), this.oidc.getIdToken()]) : of(null),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((tokens) => this.session.set(tokens ? toSession(tokens[0], tokens[1]) : null));
  }

  /**
   * App initializer: completes a returning authorize callback (capped at {@link CALLBACK_AUTH_TIMEOUT_MS}), else
   * tries a silent prompt=none check in a hidden iframe (capped at {@link STARTUP_AUTH_TIMEOUT_MS}). Never rejects;
   * on timeout or error the app starts signed out. The iframe's answer can still arrive later: see
   * {@link resumeAfterLateSilentSignIn}.
   */
  async init(): Promise<void> {
    const returnPath = this.takeReturnPath();
    const callback = this.isAuthorizeCallback();
    // The token endpoint is read from the discovery document, which is not kept across the redirect
    const check$ = callback
      ? this.oidc.preloadAuthWellKnownDocument().pipe(switchMap(() => this.oidc.checkAuthIncludingServer()))
      : this.oidc.checkAuthIncludingServer();
    let signedIn = false;
    try {
      const cap = callback ? CALLBACK_AUTH_TIMEOUT_MS : STARTUP_AUTH_TIMEOUT_MS;
      signedIn = (await firstValueFrom(check$.pipe(timeout(cap)))).isAuthenticated;
    } catch {
      // Keycloak unreachable, slow or refusing: start signed out
      if (!callback) {
        this.resumeAfterLateSilentSignIn();
      }
    }
    if (callback) {
      // Runs before the first navigation, so the router starts on the page the user signed in from (or home), and
      // the one-time ?code=&state= never stays in the address bar or history, whatever the outcome
      this.doc.defaultView?.history.replaceState(null, '', signedIn && returnPath ? returnPath : '/');
    }
  }

  /** Leaves for Keycloak's login page in the active app language; comes back to `returnPath` (default: here). */
  login(returnPath: string = this.router.url): void {
    try {
      this.doc.defaultView?.sessionStorage.setItem(RETURN_PATH_KEY, safeReturnPath(returnPath));
    } catch {
      // storage blocked: the user lands on the home page after login
    }
    this.oidc.authorize(undefined, {
      customParams: { ui_locales: this.transloco.getActiveLang() },
      urlHandler: (url) => {
        this.storage.persistFlowData();
        this.redirect(url);
      },
    });
  }

  /** Ends the Keycloak session (end_session with id_token_hint) and drops the in-memory tokens. */
  logout(): void {
    this.oidc.logoff(undefined, { urlHandler: (url) => this.redirect(url) }).subscribe({
      // Without a discovery document the library only returns; make sure the tokens are gone either way
      complete: () => this.oidc.logoffLocal(),
      error: () => this.oidc.logoffLocal(),
    });
  }

  hasRole(role: string): boolean {
    return this.roles().includes(role);
  }

  /** For the HTTP interceptor only. */
  accessToken(): string | null {
    return this.session()?.accessToken ?? null;
  }

  private takeReturnPath(): string | null {
    try {
      const storage = this.doc.defaultView?.sessionStorage;
      const path = storage?.getItem(RETURN_PATH_KEY);
      storage?.removeItem(RETURN_PATH_KEY);
      return isSafeReturnPath(path) ? path : null;
    } catch {
      return null;
    }
  }

  /**
   * The timeout unsubscribed from checkAuthIncludingServer, so its "start periodic renewal" step never ran. The
   * iframe listener stays registered, though, and may still sign the user in; when it does, checkAuth() (no callback
   * in the URL by then) sees valid tokens and starts the periodic token check, so the session keeps renewing.
   */
  private resumeAfterLateSilentSignIn(): void {
    this.oidc.isAuthenticated$
      .pipe(
        filter(({ isAuthenticated }) => isAuthenticated),
        take(1),
        // best effort: a failure here (e.g. a foreign ?state= in the URL) must not surface as an app error
        switchMap(() => this.oidc.checkAuth().pipe(catchError(() => EMPTY))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  /**
   * Keycloak's answer to our authorize redirect: on the redirect path "/" with state plus code (success) or error
   * (e.g. access_denied). "/?state=x" alone or "/hotels?code=PROMO" are ordinary app URLs.
   */
  private isAuthorizeCallback(): boolean {
    const location = this.doc.defaultView?.location;
    if (location?.pathname !== '/') {
      return false;
    }
    const params = new URLSearchParams(location.search);
    return params.has('state') && (params.has('code') || params.has('error'));
  }
}

function toSession(accessToken: string, idToken: string): Session | null {
  if (!accessToken) {
    return null;
  }
  return {
    accessToken,
    displayName: displayNameFrom(decodeJwtPayload(idToken)),
    roles: realmRolesFrom(decodeJwtPayload(accessToken)),
  };
}
