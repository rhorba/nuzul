import { ApplicationInitStatus } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { I18nTitleStrategy } from './i18n-title.strategy';
import { BundledMessagesLoader, provideI18n } from './i18n.providers';
import { isLang, LANG_STORAGE_KEY, LanguageService } from './language.service';
import { en } from './messages/en';
import { fr } from './messages/fr';

function keys(obj: object, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'object' && v !== null ? keys(v as object, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

function browserLanguages(langs: string[]) {
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(langs);
}

async function start(): Promise<LanguageService> {
  TestBed.configureTestingModule({ providers: [provideRouter([]), ...provideI18n()] });
  await TestBed.inject(ApplicationInitStatus).donePromise;
  return TestBed.inject(LanguageService);
}

describe('messages', () => {
  it('fr and en have the same keys and no empty text', () => {
    expect(keys(en).sort()).toEqual(keys(fr).sort());
    for (const messages of [fr, en]) {
      for (const key of keys(messages)) {
        const value = key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], messages);
        expect(String(value).trim(), key).not.toBe('');
      }
    }
  });

  it('loader serves both languages and refuses others', async () => {
    const loader = new BundledMessagesLoader();
    await expect(firstValueFrom(loader.getTranslation('fr'))).resolves.toBe(fr);
    await expect(firstValueFrom(loader.getTranslation('en'))).resolves.toBe(en);
    expect(() => loader.getTranslation('de')).toThrow('No messages for language "de"');
  });

  it('isLang only accepts fr and en', () => {
    expect(isLang('fr')).toBe(true);
    expect(isLang('en')).toBe(true);
    expect(isLang('ar')).toBe(false);
    expect(isLang(undefined)).toBe(false);
  });
});

describe('LanguageService', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('uses the stored choice first', async () => {
    browserLanguages(['fr-FR']);
    localStorage.setItem(LANG_STORAGE_KEY, 'en');
    const service = await start();
    expect(service.active()).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('else the first supported browser language', async () => {
    browserLanguages(['ar-MA', 'en-GB', 'fr']);
    expect((await start()).active()).toBe('en');
  });

  it('else French, and never stores what it guessed', async () => {
    browserLanguages(['ar-MA', 'es']);
    localStorage.setItem(LANG_STORAGE_KEY, 'de');
    const service = await start();
    expect(service.active()).toBe('fr');
    expect(service.other()).toBe('en');
    expect(localStorage.getItem(LANG_STORAGE_KEY)).toBe('de');
  });

  it('survives blocked storage', async () => {
    browserLanguages(['en']);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked');
    });
    const service = await start();
    expect(service.active()).toBe('en');
    await service.use('fr');
    expect(service.active()).toBe('fr');
  });

  it('re-translates the page title when the language changes', async () => {
    browserLanguages(['fr']);
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: '', title: 'title.home', children: [] }]), ...provideI18n()],
    });
    await TestBed.inject(ApplicationInitStatus).donePromise;
    await TestBed.inject(Router).navigateByUrl('/');
    TestBed.tick();
    const title = TestBed.inject(Title);
    expect(title.getTitle()).toBe(fr.title.home);
    await TestBed.inject(LanguageService).use('en');
    TestBed.tick();
    expect(title.getTitle()).toBe(en.title.home);
  });

  it('lets a page refine the title with its data until it clears it, still translated', async () => {
    browserLanguages(['fr']);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', title: 'title.home', children: [] },
          { path: 'hotel', title: 'title.hotel', children: [] },
        ]),
        ...provideI18n(),
      ],
    });
    await TestBed.inject(ApplicationInitStatus).donePromise;
    const router = TestBed.inject(Router);
    const title = TestBed.inject(Title);
    const strategy = TestBed.inject(I18nTitleStrategy);
    // Refined during activation (data already there): the route title set after it does not overwrite it.
    strategy.refine('title.hotelNamed', { name: 'Riad Yasmine' });
    await router.navigateByUrl('/hotel');
    TestBed.tick();
    expect(title.getTitle()).toBe('Riad Yasmine · Nuzul');
    await TestBed.inject(LanguageService).use('en');
    TestBed.tick();
    expect(title.getTitle()).toBe('Riad Yasmine · Nuzul');
    strategy.clearRefinement();
    TestBed.tick();
    expect(title.getTitle()).toBe(en.title.hotel);
    await router.navigateByUrl('/');
    TestBed.tick();
    expect(title.getTitle()).toBe(en.title.home);
  });
});
