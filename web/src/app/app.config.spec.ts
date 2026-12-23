import { primeNgConfig } from './app.config';
import { NuzulPreset } from './core/nuzul-preset';

const config = { oidcIssuer: 'http://localhost:8180/realms/nuzul', oidcClientId: 'nuzul-web', apiBaseUrl: '/api' };

describe('primeNgConfig', () => {
  it('passes the license key from config.json to PrimeNG', () => {
    expect(primeNgConfig({ ...config, primeuiLicense: 'abc.DEF-1_2' }).license).toBe('abc.DEF-1_2');
  });

  it('sets the theme and no license when there is no key', () => {
    expect(primeNgConfig(config)).toEqual({
      theme: { preset: NuzulPreset, options: { darkModeSelector: '.app-dark' } },
    });
  });
});
