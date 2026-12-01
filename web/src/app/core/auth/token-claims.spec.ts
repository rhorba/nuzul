import { fakeJwt } from './fake-jwt.spec-util';
import { decodeJwtPayload, displayNameFrom, realmRolesFrom } from './token-claims';

describe('decodeJwtPayload', () => {
  it('decodes a base64url UTF-8 payload', () => {
    expect(decodeJwtPayload(fakeJwt({ given_name: 'Hélène', n: 1 }))).toEqual({ given_name: 'Hélène', n: 1 });
  });

  it.each([null, undefined, '', 'nodots', 'a.!!!.c', `a.${btoa('[1,2]')}.c`, `a.${btoa('"str"')}.c`, `a.${btoa('null')}.c`])(
    'returns null for %s',
    (token) => {
      expect(decodeJwtPayload(token)).toBeNull();
    },
  );
});

describe('displayNameFrom', () => {
  it('prefers given_name', () => {
    expect(displayNameFrom({ given_name: ' Amina ', preferred_username: 'amina' })).toBe('Amina');
  });

  it('falls back to preferred_username', () => {
    expect(displayNameFrom({ given_name: '  ', preferred_username: 'amina' })).toBe('amina');
  });

  it('never returns an e-mail address', () => {
    expect(displayNameFrom({ preferred_username: 'guest@nuzul.local', email: 'guest@nuzul.local' })).toBeNull();
  });

  it('handles missing claims', () => {
    expect(displayNameFrom(null)).toBeNull();
    expect(displayNameFrom({ given_name: 42 })).toBeNull();
  });
});

describe('realmRolesFrom', () => {
  it('reads realm_access.roles and drops non-strings', () => {
    expect(realmRolesFrom({ realm_access: { roles: ['GUEST', 7, 'HOTEL_ADMIN'] } })).toEqual(['GUEST', 'HOTEL_ADMIN']);
  });

  it.each([null, {}, { realm_access: null }, { realm_access: 'x' }, { realm_access: { roles: 'GUEST' } }])(
    'returns [] for %j',
    (claims) => {
      expect(realmRolesFrom(claims)).toEqual([]);
    },
  );
});
