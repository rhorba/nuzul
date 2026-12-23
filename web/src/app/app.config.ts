import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { PrimeNGConfigType, providePrimeNG } from 'primeng/config';
import { authInterceptor } from './core/auth/auth.interceptor';
import { provideNuzulAuth } from './core/auth/auth.providers';
import { provideI18n } from './core/i18n/i18n.providers';
import { routes } from './app.routes';
import { APP_CONFIG, AppConfig } from './core/config/app-config';
import { NuzulPreset } from './core/nuzul-preset';

/** PrimeNG settings: the Nuzul theme, plus the license key when config.json has one (story 6.6). */
export function primeNgConfig(config: AppConfig): PrimeNGConfigType {
  return {
    theme: { preset: NuzulPreset, options: { darkModeSelector: '.app-dark' } },
    ...(config.primeuiLicense && { license: config.primeuiLicense }),
  };
}

/** Providers for the app; `config` comes from /config.json, loaded before bootstrap (main.ts). */
export function createAppConfig(config: AppConfig): ApplicationConfig {
  return {
    providers: [
      { provide: APP_CONFIG, useValue: config },
      provideBrowserGlobalErrorListeners(),
      // XHR, not the default fetch backend: fetch cannot report upload progress (hotel photos, story 5.3)
      provideHttpClient(withInterceptors([authInterceptor]), withXhr()),
      provideRouter(routes),
      ...provideI18n(),
      ...provideNuzulAuth(config),
      providePrimeNG(primeNgConfig(config)),
    ],
  };
}
