import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';

export const LANGS = ['fr', 'en'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'fr';
export const LANG_STORAGE_KEY = 'nuzul.lang';

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && (LANGS as readonly string[]).includes(value);
}

/**
 * Active UI language: stored choice, else the first fr/en browser language, else French. Keeps <html lang> in sync
 * and stores only an explicit switch (localStorage holds a UI preference, nothing personal).
 */
@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly doc = inject(DOCUMENT);
  private readonly transloco = inject(TranslocoService);

  readonly active = this.transloco.activeLang;

  /** Called once before first render (app initializer): picks the language and waits for its messages. */
  async init(): Promise<void> {
    await this.apply(this.initialLang());
  }

  async use(lang: Lang): Promise<void> {
    await this.apply(lang);
    try {
      this.doc.defaultView?.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // storage blocked: the choice lasts for this page only
    }
  }

  other(): Lang {
    return this.transloco.getActiveLang() === 'fr' ? 'en' : 'fr';
  }

  private async apply(lang: Lang): Promise<void> {
    await firstValueFrom(this.transloco.load(lang));
    this.transloco.setActiveLang(lang);
    this.doc.documentElement.lang = lang;
  }

  private initialLang(): Lang {
    const win = this.doc.defaultView;
    try {
      const stored = win?.localStorage.getItem(LANG_STORAGE_KEY);
      if (isLang(stored)) {
        return stored;
      }
    } catch {
      // storage blocked: fall through to the browser languages
    }
    for (const tag of win?.navigator.languages ?? []) {
      const base = tag.toLowerCase().split('-')[0];
      if (isLang(base)) {
        return base;
      }
    }
    return DEFAULT_LANG;
  }
}
