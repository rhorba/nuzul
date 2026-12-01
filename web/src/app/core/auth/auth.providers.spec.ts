import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationInitStatus } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { AbstractSecurityStorage, LogLevel, OidcSecurityService, provideAuth } from 'angular-auth-oidc-client';
import { AppConfig } from '../config/app-config';
import { provideI18n } from '../i18n/i18n.providers';
import { LANG_STORAGE_KEY } from '../i18n/language.service';
import { AUTH_REDIRECT, AuthService } from './auth.service';
import { oidcConfig, provideNuzulAuth } from './auth.providers';
import { FLOW_STORAGE_PREFIX, InMemorySecurityStorage } from './in-memory-security-storage';
import { RETURN_PATH_KEY } from './return-path';

const CONFIG: AppConfig = {
  oidcIssuer: 'http://localhost:8180/realms/nuzul',
  oidcClientId: 'nuzul-web',
  apiBaseUrl: '/api',
};
const ORIGIN = 'http://localhost:4200';

describe('oidcConfig', () => {
  it('is code flow with silent iframe renewal, in-memory friendly and silent in the console', () => {
    const config = oidcConfig(CONFIG, ORIGIN);
    expect(config).toMatchObject({
      authority: CONFIG.oidcIssuer,
      clientId: 'nuzul-web',
      responseType: 'code',
      redirectUrl: 'http://localhost:4200/',
      postLogoutRedirectUri: 'http://localhost:4200/',
      checkRedirectUrlWhenCheckingIfIsCallback: true,
      silentRenew: true,
      silentRenewUrl: 'http://localhost:4200/silent-renew.html',
      useRefreshToken: false,
      autoUserInfo: false,
      triggerAuthorizationResultEvent: true,
      logLevel: LogLevel.None,
    });
    expect(config.disablePkce).toBeFalsy();
  });
});

describe('provideNuzulAuth', () => {
  it('replaces the library storage with the in-memory one and runs the startup check', async () => {
    const init = vi.fn(() => Promise.resolve());
    TestBed.configureTestingModule({
      providers: [...provideNuzulAuth(CONFIG, ORIGIN), { provide: AuthService, useValue: { init } }],
    });
    await TestBed.inject(ApplicationInitStatus).donePromise;
    expect(TestBed.inject(AbstractSecurityStorage)).toBe(TestBed.inject(InMemorySecurityStorage));
    expect(init).toHaveBeenCalledTimes(1);
  });

  it('defaults the origin to the current page', () => {
    // Only checks the factory does not throw without an explicit origin
    expect(provideNuzulAuth(CONFIG).length).toBe(3);
  });
});

/** Real library + real storage, only HTTP and the page navigation are faked. */
describe('login through the real library', () => {
  let redirect: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem(LANG_STORAGE_KEY, 'en');
    redirect = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        ...provideI18n(),
        provideAuth({ config: oidcConfig(CONFIG, ORIGIN) }),
        { provide: AbstractSecurityStorage, useExisting: InMemorySecurityStorage },
        { provide: AUTH_REDIRECT, useValue: redirect },
      ],
    });
    await TestBed.inject(ApplicationInitStatus).donePromise;
  });

  it('sends the browser to Keycloak with PKCE S256 and the app language; only flow data reaches sessionStorage', async () => {
    TestBed.inject(AuthService).login('/hotels/42?nights=2');
    TestBed.inject(HttpTestingController)
      .expectOne(`${CONFIG.oidcIssuer}/.well-known/openid-configuration`)
      .flush({
        issuer: CONFIG.oidcIssuer,
        authorization_endpoint: `${CONFIG.oidcIssuer}/protocol/openid-connect/auth`,
        token_endpoint: `${CONFIG.oidcIssuer}/protocol/openid-connect/token`,
        end_session_endpoint: `${CONFIG.oidcIssuer}/protocol/openid-connect/logout`,
        jwks_uri: `${CONFIG.oidcIssuer}/protocol/openid-connect/certs`,
      });
    await vi.waitFor(() => expect(redirect).toHaveBeenCalledTimes(1));

    const url = new URL(redirect.mock.calls[0][0] as string);
    expect(`${url.origin}${url.pathname}`).toBe(`${CONFIG.oidcIssuer}/protocol/openid-connect/auth`);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get('ui_locales')).toBe('en');
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:4200/');
    expect(url.searchParams.get('client_id')).toBe('nuzul-web');

    expect(localStorage.getItem(RETURN_PATH_KEY)).toBeNull();
    expect(sessionStorage.getItem(RETURN_PATH_KEY)).toBe('/hotels/42?nights=2');
    const flowKey = Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i)!).find((k) =>
      k.startsWith(FLOW_STORAGE_PREFIX),
    )!;
    const flow = JSON.parse(sessionStorage.getItem(flowKey)!) as Record<string, string>;
    expect(Object.keys(flow).sort()).toEqual(['authNonce', 'authStateControl', 'codeVerifier']);
    expect(flow['authStateControl']).toBe(url.searchParams.get('state'));
    expect(flow['authNonce']).toBe(url.searchParams.get('nonce'));
    // Endpoints and everything else stayed in memory
    expect(sessionStorage.length).toBe(2);
    expect(localStorage.length).toBe(1);
  });

  it('the library reads and writes through the in-memory storage', () => {
    const oidc = TestBed.inject(OidcSecurityService);
    let state: string | undefined;
    oidc.setState('abc').subscribe();
    oidc.getState().subscribe((s) => (state = s));
    expect(state).toBe('abc');
    expect(sessionStorage.length).toBe(0);
  });
});

/** RS256-signed JWT, so the real library's signature, nonce, iss, aud and exp checks run for real. */
async function signedJwt(key: CryptoKey, payload: Record<string, unknown>): Promise<string> {
  const encode = (value: unknown) =>
    btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  const input = `${encode({ alg: 'RS256', typ: 'JWT', kid: 'k1' })}.${encode(payload)}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(input)),
  );
  const sig = btoa(String.fromCharCode(...signature))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `${input}.${sig}`;
}

/** Real library, real storage and AuthService; only Keycloak's HTTP answers are faked. */
describe('authorize callback through the real library', () => {
  const issuer = CONFIG.oidcIssuer;

  afterEach(() => history.replaceState(null, '', '/'));

  it('lands on the stored return path with code/state stripped, and the library never navigates', async () => {
    const keys = await crypto.subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true,
      ['sign', 'verify'],
    );
    const jwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
    const now = Math.floor(Date.now() / 1000);
    const idToken = await signedJwt(keys.privateKey, {
      iss: issuer,
      aud: 'nuzul-web',
      azp: 'nuzul-web',
      sub: 'u1',
      iat: now,
      exp: now + 300,
      nonce: 'nonce-1',
      given_name: 'Amina',
    });
    const accessToken = await signedJwt(keys.privateKey, { iss: issuer, exp: now + 300, realm_access: { roles: ['GUEST'] } });

    localStorage.clear();
    sessionStorage.clear();
    // What login() left behind before the redirect
    sessionStorage.setItem(
      `${FLOW_STORAGE_PREFIX}0-nuzul-web`,
      JSON.stringify({ authStateControl: 'state-1', authNonce: 'nonce-1', codeVerifier: 'v'.repeat(67) }),
    );
    sessionStorage.setItem(RETURN_PATH_KEY, '/hotels/42?nights=2');
    history.replaceState(null, '', '/?code=code-1&state=state-1&session_state=s1');

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: TranslocoService, useValue: { getActiveLang: () => 'fr' } },
        provideAuth({ config: oidcConfig(CONFIG, location.origin) }),
        { provide: AbstractSecurityStorage, useExisting: InMemorySecurityStorage },
        { provide: AUTH_REDIRECT, useValue: vi.fn() },
      ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const backend = TestBed.inject(HttpTestingController);
    const auth = TestBed.inject(AuthService);

    const done = auth.init();
    await answer(backend, '/.well-known/openid-configuration', {
      issuer,
      authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
      token_endpoint: `${issuer}/protocol/openid-connect/token`,
      end_session_endpoint: `${issuer}/protocol/openid-connect/logout`,
      jwks_uri: `${issuer}/protocol/openid-connect/certs`,
    });
    const tokenRequest = await answer(backend, '/protocol/openid-connect/token', {
      access_token: accessToken,
      id_token: idToken,
      token_type: 'Bearer',
      expires_in: 300,
    });
    await answer(backend, '/protocol/openid-connect/certs', { keys: [{ ...jwk, kid: 'k1', alg: 'RS256', use: 'sig' }] });
    await done;

    expect(String(tokenRequest.body)).toContain(`code_verifier=${'v'.repeat(67)}`);
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.displayName()).toBe('Amina');
    expect(auth.roles()).toEqual(['GUEST']);
    expect(`${location.pathname}${location.search}`).toBe('/hotels/42?nights=2');
    expect(navigate).not.toHaveBeenCalled();
    // Flow data and return path are gone; tokens never reached browser storage
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
    TestBed.inject(OidcSecurityService).logoffLocal();
  });
});

async function answer(backend: HttpTestingController, urlPart: string, body: object) {
  const req = await vi.waitFor(() => {
    const [match] = backend.match((r) => r.url.includes(urlPart));
    if (!match) {
      throw new Error(`no request to ${urlPart} yet`);
    }
    return match;
  });
  req.flush(body);
  return req.request;
}
