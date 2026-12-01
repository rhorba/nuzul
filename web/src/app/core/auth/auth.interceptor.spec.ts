import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { authInterceptor, isApiUrl } from './auth.interceptor';
import { AuthService } from './auth.service';

const PAGE = 'http://localhost:4200/';

describe('isApiUrl', () => {
  describe('relative base /api', () => {
    it.each([
      ['/api/v1/x', true],
      ['/api', true],
      ['/api/', true],
      ['api/v1/x', true],
      ['http://localhost:4200/api/v1/x', true],
      ['/apix', false],
      ['/apix/v1', false],
      ['/other/api/v1', false],
      ['/api/../admin', false],
      ['https://evil.example/api/v1', false],
      ['//evil.example/api', false],
      ['http://localhost:4201/api/v1', false],
      ['https://localhost:4200/api/v1', false],
      ['http://[bad', false],
    ])('%s -> %s', (url, expected) => {
      expect(isApiUrl(url, '/api', PAGE)).toBe(expected);
    });
  });

  describe('absolute base', () => {
    it.each([
      ['https://api.nuzul.ma/x', true],
      ['https://api.nuzul.ma', true],
      ['https://api.nuzul.ma.evil.com/x', false],
      ['https://evil.com/https://api.nuzul.ma/x', false],
      ['http://api.nuzul.ma/x', false],
      ['https://api.nuzul.ma:8443/x', false],
      ['/x', false],
    ])('base https://api.nuzul.ma: %s -> %s', (url, expected) => {
      expect(isApiUrl(url, 'https://api.nuzul.ma', PAGE)).toBe(expected);
    });

    it.each([
      ['https://nuzul.ma/api/v1', true],
      ['https://nuzul.ma/apix', false],
      ['https://nuzul.ma/', false],
    ])('base https://nuzul.ma/api: %s -> %s', (url, expected) => {
      expect(isApiUrl(url, 'https://nuzul.ma/api', PAGE)).toBe(expected);
    });
  });
});

describe('authInterceptor', () => {
  let token: string | null;

  function setUp(apiBaseUrl: string) {
    const config: AppConfig = { oidcIssuer: 'http://localhost:8180/realms/nuzul', oidcClientId: 'nuzul-web', apiBaseUrl };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: config },
        { provide: AuthService, useValue: { accessToken: () => token } },
      ],
    });
    return { http: TestBed.inject(HttpClient), backend: TestBed.inject(HttpTestingController) };
  }

  function authHeaderFor(url: string, apiBaseUrl = '/api'): string | null {
    const { http, backend } = setUp(apiBaseUrl);
    http.get(url).subscribe();
    const req = backend.expectOne(url);
    req.flush({});
    return req.request.headers.get('Authorization');
  }

  beforeEach(() => (token = 'access-token'));

  it('adds the bearer token to API calls', () => {
    expect(authHeaderFor('/api/v1/x')).toBe('Bearer access-token');
  });

  it('leaves look-alike paths alone', () => {
    expect(authHeaderFor('/apix')).toBeNull();
  });

  it('never sends the token to another host', () => {
    expect(authHeaderFor('https://evil.example/api/v1')).toBeNull();
  });

  it('never sends the token to a protocol-relative URL', () => {
    expect(authHeaderFor('//evil.example/api')).toBeNull();
  });

  it('matches an absolute API base by exact origin', () => {
    expect(authHeaderFor('https://api.nuzul.ma/x', 'https://api.nuzul.ma')).toBe('Bearer access-token');
    TestBed.resetTestingModule();
    expect(authHeaderFor('https://api.nuzul.ma.evil.com/x', 'https://api.nuzul.ma')).toBeNull();
  });

  it('adds nothing when signed out', () => {
    token = null;
    expect(authHeaderFor('/api/v1/x')).toBeNull();
  });
});
