import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { AuthOptions, AuthenticatedResult, LoginResponse, OidcSecurityService } from 'angular-auth-oidc-client';
import { BehaviorSubject, NEVER, Observable, map, of, throwError, timer } from 'rxjs';
import { AUTH_REDIRECT, AuthService, CALLBACK_AUTH_TIMEOUT_MS, STARTUP_AUTH_TIMEOUT_MS } from './auth.service';
import { fakeJwt } from './fake-jwt.spec-util';
import { InMemorySecurityStorage } from './in-memory-security-storage';
import { RETURN_PATH_KEY } from './return-path';

/** OidcSecurityService stand-in with just the members AuthService uses. */
class FakeOidc {
  readonly authenticated = new BehaviorSubject<AuthenticatedResult>({ isAuthenticated: false, allConfigsAuthenticated: [] });
  accessToken = '';
  idToken = '';
  checkResult: Observable<Partial<LoginResponse>> = of({ isAuthenticated: false });

  readonly checkAuthIncludingServer = vi.fn(() => this.checkResult);
  readonly checkAuth = vi.fn(() => of<Partial<LoginResponse>>({ isAuthenticated: true }));
  readonly preloadAuthWellKnownDocument = vi.fn(() => of({}));
  readonly authorize = vi.fn<(configId?: string, options?: AuthOptions) => void>();
  readonly logoff = vi.fn((): Observable<unknown> => of(null));
  readonly logoffLocal = vi.fn(() => this.signOut());

  get isAuthenticated$() {
    return this.authenticated.asObservable();
  }

  getAccessToken() {
    return of(this.accessToken);
  }

  getIdToken() {
    return of(this.idToken);
  }

  signIn(accessClaims: Record<string, unknown>, idClaims: Record<string, unknown>): void {
    this.accessToken = fakeJwt(accessClaims);
    this.idToken = fakeJwt(idClaims);
    this.authenticated.next({ isAuthenticated: true, allConfigsAuthenticated: [] });
  }

  signOut(): void {
    this.accessToken = '';
    this.idToken = '';
    this.authenticated.next({ isAuthenticated: false, allConfigsAuthenticated: [] });
  }
}

const GUEST_ACCESS = { realm_access: { roles: ['GUEST'] }, email: 'guest@nuzul.local' };
const GUEST_ID = { given_name: 'Amina', preferred_username: 'guest@nuzul.local', email: 'guest@nuzul.local' };

describe('AuthService', () => {
  let oidc: FakeOidc;
  let redirect: ReturnType<typeof vi.fn>;
  let persistFlowData: ReturnType<typeof vi.fn>;

  function setUp(path = '/'): AuthService {
    history.replaceState(null, '', path);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: OidcSecurityService, useValue: oidc },
        { provide: InMemorySecurityStorage, useValue: { persistFlowData } },
        { provide: TranslocoService, useValue: { getActiveLang: () => 'fr' } },
        { provide: AUTH_REDIRECT, useValue: redirect },
      ],
    });
    return TestBed.inject(AuthService);
  }

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    oidc = new FakeOidc();
    redirect = vi.fn();
    persistFlowData = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    history.replaceState(null, '', '/');
  });

  describe('state', () => {
    it('starts signed out', () => {
      const auth = setUp();
      expect(auth.isAuthenticated()).toBe(false);
      expect(auth.displayName()).toBeNull();
      expect(auth.roles()).toEqual([]);
      expect(auth.accessToken()).toBeNull();
      expect(auth.hasRole('GUEST')).toBe(false);
    });

    it('follows the library: name from the id token, roles from the access token', () => {
      const auth = setUp();
      oidc.signIn({ realm_access: { roles: ['GUEST', 'HOTEL_ADMIN'] } }, GUEST_ID);
      expect(auth.isAuthenticated()).toBe(true);
      expect(auth.displayName()).toBe('Amina');
      expect(auth.roles()).toEqual(['GUEST', 'HOTEL_ADMIN']);
      expect(auth.hasRole('HOTEL_ADMIN')).toBe(true);
      expect(auth.hasRole('PLATFORM_ADMIN')).toBe(false);
      expect(auth.accessToken()).toBe(oidc.accessToken);
    });

    it('picks up renewed tokens and sign-out', () => {
      const auth = setUp();
      oidc.signIn(GUEST_ACCESS, GUEST_ID);
      oidc.signIn({ realm_access: { roles: ['GUEST', 'PLATFORM_ADMIN'] } }, GUEST_ID);
      expect(auth.hasRole('PLATFORM_ADMIN')).toBe(true);
      oidc.signOut();
      expect(auth.isAuthenticated()).toBe(false);
      expect(auth.accessToken()).toBeNull();
    });

    it('treats "authenticated" without an access token as signed out', () => {
      const auth = setUp();
      oidc.authenticated.next({ isAuthenticated: true, allConfigsAuthenticated: [] });
      expect(auth.isAuthenticated()).toBe(false);
    });

    it('never exposes the e-mail as display name', () => {
      const auth = setUp();
      oidc.signIn(GUEST_ACCESS, { preferred_username: 'guest@nuzul.local', email: 'guest@nuzul.local' });
      expect(auth.isAuthenticated()).toBe(true);
      expect(auth.displayName()).toBeNull();
    });
  });

  describe('login', () => {
    it('stores the return path, asks for the app language and persists flow data right before leaving', () => {
      const auth = setUp();
      auth.login('/hotels/7?nights=2');
      expect(sessionStorage.getItem(RETURN_PATH_KEY)).toBe('/hotels/7?nights=2');
      const options = oidc.authorize.mock.calls[0][1]!;
      expect(options.customParams).toEqual({ ui_locales: 'fr' });
      expect(persistFlowData).not.toHaveBeenCalled();

      options.urlHandler!('http://kc/auth?x=1');
      expect(persistFlowData).toHaveBeenCalledTimes(1);
      expect(redirect).toHaveBeenCalledWith('http://kc/auth?x=1');
      expect(persistFlowData.mock.invocationCallOrder[0]).toBeLessThan(redirect.mock.invocationCallOrder[0]);
    });

    it('defaults the return path to the current route', () => {
      const auth = setUp();
      auth.login();
      expect(sessionStorage.getItem(RETURN_PATH_KEY)).toBe('/');
    });

    it.each(['//evil.example/x', '/\\evil.example', 'https://evil.example'])('replaces unsafe %s with /', (path) => {
      const auth = setUp();
      auth.login(path);
      expect(sessionStorage.getItem(RETURN_PATH_KEY)).toBe('/');
    });

    it('still logs in when sessionStorage is blocked', () => {
      const auth = setUp();
      vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
        throw new DOMException('blocked', 'SecurityError');
      });
      auth.login('/x');
      expect(oidc.authorize).toHaveBeenCalledTimes(1);
    });
  });

  describe('logout', () => {
    it('ends the Keycloak session through the redirect and clears local tokens', () => {
      const auth = setUp();
      oidc.signIn(GUEST_ACCESS, GUEST_ID);
      oidc.logoff.mockImplementation(() => {
        const options = oidc.logoff.mock.calls[0] as unknown as [string | undefined, { urlHandler(url: string): void }];
        options[1].urlHandler('http://kc/logout?id_token_hint=x');
        return of(null);
      });
      auth.logout();
      expect(redirect).toHaveBeenCalledWith('http://kc/logout?id_token_hint=x');
      expect(oidc.logoffLocal).toHaveBeenCalled();
      expect(auth.isAuthenticated()).toBe(false);
    });

    it('clears local tokens even if the library fails', () => {
      const auth = setUp();
      oidc.signIn(GUEST_ACCESS, GUEST_ID);
      oidc.logoff.mockReturnValue(throwError(() => new Error('no config')));
      auth.logout();
      expect(auth.isAuthenticated()).toBe(false);
    });
  });

  describe('init (startup check)', () => {
    it('runs the silent server check on a normal start', async () => {
      const auth = setUp('/hotels');
      oidc.checkResult = of({ isAuthenticated: true });
      await auth.init();
      expect(oidc.checkAuthIncludingServer).toHaveBeenCalledTimes(1);
      expect(oidc.preloadAuthWellKnownDocument).not.toHaveBeenCalled();
      expect(location.pathname).toBe('/hotels');
    });

    it('on the authorize callback: loads discovery first, then lands on the stored return path', async () => {
      sessionStorage.setItem(RETURN_PATH_KEY, '/hotels/7?nights=2');
      const auth = setUp('/?code=abc&state=xyz');
      oidc.checkResult = of({ isAuthenticated: true });
      await auth.init();
      expect(oidc.preloadAuthWellKnownDocument).toHaveBeenCalledTimes(1);
      expect(`${location.pathname}${location.search}`).toBe('/hotels/7?nights=2');
      expect(sessionStorage.getItem(RETURN_PATH_KEY)).toBeNull();
    });

    it('ignores an unsafe stored return path', async () => {
      sessionStorage.setItem(RETURN_PATH_KEY, '//evil.example/x');
      const auth = setUp('/?code=abc&state=xyz');
      oidc.checkResult = of({ isAuthenticated: true });
      await auth.init();
      expect(location.host).not.toBe('evil.example');
      expect(location.pathname).toBe('/');
      expect(sessionStorage.getItem(RETURN_PATH_KEY)).toBeNull();
    });

    it('drops the return path when the callback did not sign in', async () => {
      sessionStorage.setItem(RETURN_PATH_KEY, '/hotels/7');
      const auth = setUp('/?error=access_denied&state=xyz');
      await auth.init();
      expect(location.pathname).toBe('/');
      expect(location.search).toBe('');
      expect(sessionStorage.getItem(RETURN_PATH_KEY)).toBeNull();
    });

    it('strips code and state from the URL even when the callback times out', async () => {
      vi.useFakeTimers();
      sessionStorage.setItem(RETURN_PATH_KEY, '/hotels/7');
      const auth = setUp('/?code=abc&state=xyz');
      oidc.checkResult = NEVER;
      const done = auth.init();
      await vi.advanceTimersByTimeAsync(CALLBACK_AUTH_TIMEOUT_MS);
      await done;
      expect(`${location.pathname}${location.search}`).toBe('/');
    });

    it('gives a returning login longer than the silent cap to finish the code exchange', async () => {
      vi.useFakeTimers();
      sessionStorage.setItem(RETURN_PATH_KEY, '/hotels/7');
      const auth = setUp('/?code=abc&state=xyz');
      oidc.checkResult = timer(STARTUP_AUTH_TIMEOUT_MS * 2).pipe(map(() => ({ isAuthenticated: true })));
      let done = false;
      void auth.init().then(() => (done = true));
      await vi.advanceTimersByTimeAsync(STARTUP_AUTH_TIMEOUT_MS);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(STARTUP_AUTH_TIMEOUT_MS);
      expect(done).toBe(true);
      expect(location.pathname).toBe('/hotels/7');
    });

    it.each(['/?state=x', '/hotels?code=PROMO&state=y', '/hotels?code=PROMO'])(
      '%s is not an authorize callback',
      async (path) => {
        sessionStorage.setItem(RETURN_PATH_KEY, '/elsewhere');
        const auth = setUp(path);
        oidc.checkResult = of({ isAuthenticated: true });
        await auth.init();
        expect(oidc.preloadAuthWellKnownDocument).not.toHaveBeenCalled();
        expect(`${location.pathname}${location.search}`).toBe(path);
        expect(sessionStorage.getItem(RETURN_PATH_KEY)).toBeNull();
      },
    );

    it('late silent sign-in after the cap: starts the periodic renewal through checkAuth once', async () => {
      vi.useFakeTimers();
      const auth = setUp();
      oidc.checkResult = NEVER;
      const done = auth.init();
      await vi.advanceTimersByTimeAsync(STARTUP_AUTH_TIMEOUT_MS);
      await done;
      expect(oidc.checkAuth).not.toHaveBeenCalled();
      oidc.signIn(GUEST_ACCESS, GUEST_ID);
      expect(auth.isAuthenticated()).toBe(true);
      expect(oidc.checkAuth).toHaveBeenCalledTimes(1);
      oidc.signIn(GUEST_ACCESS, GUEST_ID);
      expect(oidc.checkAuth).toHaveBeenCalledTimes(1);
    });

    it('late silent sign-in: a failing checkAuth is swallowed, the user stays signed in', async () => {
      vi.useFakeTimers();
      const auth = setUp();
      oidc.checkResult = NEVER;
      oidc.checkAuth.mockReturnValue(throwError(() => new Error('could not find matching config for state x')));
      const errors = vi.fn();
      window.addEventListener('error', errors);
      const done = auth.init();
      await vi.advanceTimersByTimeAsync(STARTUP_AUTH_TIMEOUT_MS);
      await done;
      oidc.signIn(GUEST_ACCESS, GUEST_ID);
      await vi.advanceTimersByTimeAsync(0);
      window.removeEventListener('error', errors);
      expect(oidc.checkAuth).toHaveBeenCalledTimes(1);
      expect(errors).not.toHaveBeenCalled();
      expect(auth.isAuthenticated()).toBe(true);
    });

    it('no extra checkAuth when the silent check answered in time', async () => {
      const auth = setUp();
      oidc.checkResult = of({ isAuthenticated: false });
      await auth.init();
      oidc.signIn(GUEST_ACCESS, GUEST_ID);
      expect(oidc.checkAuth).not.toHaveBeenCalled();
    });

    it('login_required on the silent check: simply signed out', async () => {
      const auth = setUp();
      oidc.checkResult = of({ isAuthenticated: false, errorMessage: 'login_required' });
      await expect(auth.init()).resolves.toBeUndefined();
      expect(auth.isAuthenticated()).toBe(false);
      expect(redirect).not.toHaveBeenCalled();
      expect(oidc.authorize).not.toHaveBeenCalled();
    });

    it('Keycloak down: starts signed out without rejecting', async () => {
      const auth = setUp();
      oidc.checkResult = throwError(() => new Error('connection refused'));
      await expect(auth.init()).resolves.toBeUndefined();
      expect(auth.isAuthenticated()).toBe(false);
    });

    it('Keycloak slow: gives up after the startup cap', async () => {
      vi.useFakeTimers();
      const auth = setUp();
      oidc.checkResult = NEVER;
      let done = false;
      void auth.init().then(() => (done = true));
      await vi.advanceTimersByTimeAsync(STARTUP_AUTH_TIMEOUT_MS - 1);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(done).toBe(true);
      expect(auth.isAuthenticated()).toBe(false);
    });

    it('survives blocked sessionStorage', async () => {
      const auth = setUp();
      vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
        throw new DOMException('blocked', 'SecurityError');
      });
      await expect(auth.init()).resolves.toBeUndefined();
    });
  });
});

describe('AUTH_REDIRECT', () => {
  it('navigates the page by default', async () => {
    const { DOCUMENT } = await import('@angular/common');
    const assign = vi.fn();
    TestBed.configureTestingModule({
      providers: [{ provide: DOCUMENT, useValue: { defaultView: { location: { assign } } } }],
    });
    TestBed.inject(AUTH_REDIRECT)('http://kc/auth');
    expect(assign).toHaveBeenCalledWith('http://kc/auth');
  });
});
