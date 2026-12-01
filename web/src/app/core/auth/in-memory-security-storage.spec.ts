import { TestBed } from '@angular/core/testing';
import { FLOW_STORAGE_PREFIX, InMemorySecurityStorage } from './in-memory-security-storage';

const CONFIG_ID = '0-nuzul-web';
const ACCESS = 'access.token.value';
const ID = 'id.token.value';
const REFRESH = 'refresh-token-value';

/** Same shape angular-auth-oidc-client writes: one JSON blob per config id (StoragePersistenceService.write). */
function librarySignedInBlob(): string {
  return JSON.stringify({
    authWellKnownEndPoints: { tokenEndpoint: 'http://kc/token' },
    authStateControl: 'state-123',
    authNonce: 'nonce-456',
    codeVerifier: 'verifier-789',
    authnResult: { access_token: ACCESS, id_token: ID, refresh_token: REFRESH, session_state: 's' },
    authzData: ACCESS,
    access_token_expires_at: 123,
    userData: { given_name: 'Amina', email: 'guest@nuzul.local' },
    jwtKeys: { keys: [] },
    session_state: 's',
  });
}

function allBrowserStorage(): string {
  const dump = (s: Storage) => Array.from({ length: s.length }, (_, i) => `${s.key(i)}=${s.getItem(s.key(i)!)}`);
  return [...dump(localStorage), ...dump(sessionStorage)].join('\n');
}

describe('InMemorySecurityStorage', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('reads back what the library writes, from memory only', () => {
    const storage = TestBed.inject(InMemorySecurityStorage);
    storage.write(CONFIG_ID, librarySignedInBlob());
    expect(storage.read(CONFIG_ID)).toBe(librarySignedInBlob());
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    storage.remove(CONFIG_ID);
    expect(storage.read(CONFIG_ID)).toBeNull();
  });

  it('clear drops everything', () => {
    const storage = TestBed.inject(InMemorySecurityStorage);
    storage.write('a', '{}');
    storage.write('b', '{}');
    storage.clear();
    expect(storage.read('a')).toBeNull();
    expect(storage.read('b')).toBeNull();
  });

  it('persists only state, nonce and PKCE verifier before the redirect; no token ever reaches browser storage', () => {
    const storage = TestBed.inject(InMemorySecurityStorage);
    storage.write(CONFIG_ID, librarySignedInBlob());
    storage.persistFlowData();

    expect(localStorage.length).toBe(0);
    expect(JSON.parse(sessionStorage.getItem(FLOW_STORAGE_PREFIX + CONFIG_ID)!)).toEqual({
      authStateControl: 'state-123',
      authNonce: 'nonce-456',
      codeVerifier: 'verifier-789',
    });
    const everything = allBrowserStorage();
    for (const secret of [ACCESS, ID, REFRESH, 'guest@nuzul.local', 'authnResult', 'authzData']) {
      expect(everything).not.toContain(secret);
    }
  });

  it('writes nothing when there is no flow data', () => {
    const storage = TestBed.inject(InMemorySecurityStorage);
    storage.write(CONFIG_ID, JSON.stringify({ authzData: ACCESS, authNonce: null, codeVerifier: '' }));
    storage.write('broken', 'not json');
    storage.persistFlowData();
    expect(sessionStorage.length).toBe(0);
  });

  it('restores flow data into memory after the redirect and removes it from sessionStorage at once', () => {
    sessionStorage.setItem(
      FLOW_STORAGE_PREFIX + CONFIG_ID,
      JSON.stringify({ authStateControl: 'state-123', codeVerifier: 'verifier-789', authzData: 'smuggled' }),
    );
    sessionStorage.setItem(`${FLOW_STORAGE_PREFIX}junk`, '[1,2]');
    sessionStorage.setItem('nuzul.other', 'kept');

    const storage = TestBed.inject(InMemorySecurityStorage);

    expect(JSON.parse(storage.read(CONFIG_ID)!)).toEqual({ authStateControl: 'state-123', codeVerifier: 'verifier-789' });
    expect(storage.read('junk')).toBeNull();
    expect(sessionStorage.getItem(FLOW_STORAGE_PREFIX + CONFIG_ID)).toBeNull();
    expect(sessionStorage.getItem(`${FLOW_STORAGE_PREFIX}junk`)).toBeNull();
    expect(sessionStorage.getItem('nuzul.other')).toBe('kept');
  });

  it('survives blocked sessionStorage', () => {
    const spy = vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const storage = TestBed.inject(InMemorySecurityStorage);
    storage.write(CONFIG_ID, librarySignedInBlob());
    expect(() => storage.persistFlowData()).not.toThrow();
    expect(storage.read(CONFIG_ID)).toBe(librarySignedInBlob());
    spy.mockRestore();
  });

  it('survives a full sessionStorage', () => {
    const storage = TestBed.inject(InMemorySecurityStorage);
    storage.write(CONFIG_ID, librarySignedInBlob());
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(() => storage.persistFlowData()).not.toThrow();
    spy.mockRestore();
  });
});
