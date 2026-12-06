import { EnvironmentProviders, Injectable, Provider, inject, isDevMode, provideAppInitializer } from '@angular/core';
import { TitleStrategy } from '@angular/router';
import { Translation, TranslocoLoader, provideTransloco } from '@jsverse/transloco';
import { from, Observable } from 'rxjs';
import { I18nTitleStrategy } from './i18n-title.strategy';
import { PrimeLocaleSync } from './prime-locale';
import { DEFAULT_LANG, LANGS, LanguageService } from './language.service';

const MESSAGES: Record<string, () => Promise<Translation>> = {
  fr: () => import('./messages/fr').then((m) => m.fr),
  en: () => import('./messages/en').then((m) => m.en),
};

/** Messages ship as lazy chunks of the app itself: no extra HTTP endpoint, keys checked by the compiler. */
@Injectable({ providedIn: 'root' })
export class BundledMessagesLoader implements TranslocoLoader {
  getTranslation(lang: string): Observable<Translation> {
    const load = MESSAGES[lang];
    if (!load) {
      throw new Error(`No messages for language "${lang}"`);
    }
    return from(load());
  }
}

export function provideI18n(): (Provider | EnvironmentProviders)[] {
  return [
    provideTransloco({
      config: {
        availableLangs: [...LANGS],
        defaultLang: DEFAULT_LANG,
        fallbackLang: DEFAULT_LANG,
        reRenderOnLangChange: true,
        missingHandler: { useFallbackTranslation: true, logMissingKey: isDevMode() },
        prodMode: !isDevMode(),
      },
      loader: BundledMessagesLoader,
    }),
    provideAppInitializer(() => inject(LanguageService).init()),
    provideAppInitializer(() => {
      inject(PrimeLocaleSync);
    }),
    I18nTitleStrategy,
    { provide: TitleStrategy, useExisting: I18nTitleStrategy },
  ];
}
