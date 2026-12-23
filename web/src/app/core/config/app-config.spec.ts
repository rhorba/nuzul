import { AppConfigError, loadAppConfig, parseAppConfig } from './app-config';

const valid = {
  oidcIssuer: 'http://localhost:8180/realms/nuzul/',
  oidcClientId: 'nuzul-web',
  apiBaseUrl: '/api/',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('parseAppConfig', () => {
  it('accepts a valid config and trims trailing slashes', () => {
    expect(parseAppConfig(valid)).toEqual({
      oidcIssuer: 'http://localhost:8180/realms/nuzul',
      oidcClientId: 'nuzul-web',
      apiBaseUrl: '/api',
    });
  });

  it('accepts an absolute https API URL', () => {
    expect(parseAppConfig({ ...valid, apiBaseUrl: 'https://api.nuzul.ma' }).apiBaseUrl).toBe('https://api.nuzul.ma');
  });

  it.each([null, [], 'x', 42])('rejects a non-object %s', (raw) => {
    expect(() => parseAppConfig(raw)).toThrow(AppConfigError);
  });

  it.each(['oidcIssuer', 'oidcClientId', 'apiBaseUrl'])('rejects a missing or blank %s', (key) => {
    expect(() => parseAppConfig({ ...valid, [key]: undefined })).toThrow(`"${key}" is missing or empty`);
    expect(() => parseAppConfig({ ...valid, [key]: '  ' })).toThrow(`"${key}" is missing or empty`);
    expect(() => parseAppConfig({ ...valid, [key]: 7 })).toThrow(`"${key}" is missing or empty`);
  });

  it.each(['javascript:alert(1)', 'ftp://kc/realms/nuzul', 'not a url', 'https://user:pw@kc/realms/nuzul'])(
    'rejects issuer %s',
    (oidcIssuer) => {
      expect(() => parseAppConfig({ ...valid, oidcIssuer })).toThrow('"oidcIssuer" must be an http(s) URL');
    },
  );

  it('rejects a client id with unexpected characters', () => {
    expect(() => parseAppConfig({ ...valid, oidcClientId: 'web"><script>' })).toThrow('"oidcClientId"');
  });

  it.each(['api', '//evil.example/api', 'javascript:alert(1)'])('rejects API base %s', (apiBaseUrl) => {
    expect(() => parseAppConfig({ ...valid, apiBaseUrl })).toThrow('"apiBaseUrl" must be a path');
  });

  it('keeps a PrimeUI license key, trimmed', () => {
    expect(parseAppConfig({ ...valid, primeuiLicense: ' abc.DEF-1_2 ' }).primeuiLicense).toBe('abc.DEF-1_2');
  });

  it.each([undefined, null, '', '  '])('starts without a PrimeUI license key (%s)', (primeuiLicense) => {
    expect(parseAppConfig({ ...valid, primeuiLicense })).not.toHaveProperty('primeuiLicense');
  });

  it('rejects a PrimeUI license key that is not a string', () => {
    expect(() => parseAppConfig({ ...valid, primeuiLicense: 7 })).toThrow('"primeuiLicense" must be a string');
  });
});

describe('loadAppConfig', () => {
  it('fetches without cache and parses', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(valid));
    await expect(loadAppConfig(fetchFn)).resolves.toMatchObject({ oidcClientId: 'nuzul-web' });
    expect(fetchFn).toHaveBeenCalledWith('/config.json', { cache: 'no-store' });
  });

  it('reports a network failure', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError('offline'));
    await expect(loadAppConfig(fetchFn)).rejects.toThrow('could not be fetched from /config.json');
  });

  it('reports an HTTP error', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('nope', { status: 404 }));
    await expect(loadAppConfig(fetchFn)).rejects.toThrow('HTTP 404');
  });

  it('reports invalid JSON', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('<html>', { status: 200 }));
    await expect(loadAppConfig(fetchFn)).rejects.toThrow('not valid JSON');
  });
});
