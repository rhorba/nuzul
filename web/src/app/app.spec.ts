import { ApplicationInitStatus } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { App } from './app';
import { routes } from './app.routes';
import { provideI18n } from './core/i18n/i18n.providers';
import { LANG_STORAGE_KEY } from './core/i18n/language.service';
import { NuzulPreset } from './core/nuzul-preset';
import { DARK_CLASS } from './core/theme/theme.service';

function systemLight() {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({ matches: false, media: query }),
  });
}

async function setUp(lang: 'fr' | 'en') {
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, lang);
  document.documentElement.classList.remove(DARK_CLASS);
  systemLight();
  TestBed.configureTestingModule({
    providers: [
      provideRouter(routes),
      ...provideI18n(),
      providePrimeNG({ theme: { preset: NuzulPreset, options: { darkModeSelector: '.app-dark' } } }),
    ],
  });
  await TestBed.inject(ApplicationInitStatus).donePromise;
}

describe('App shell', () => {
  beforeEach(() => setUp('en'));

  async function render() {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('renders header, main landmark and footer', async () => {
    const { el } = await render();
    expect(el.querySelector('header .brand')?.textContent).toContain('Nuzul');
    expect(el.querySelector('main#main')).not.toBeNull();
    expect(el.querySelector('footer')).not.toBeNull();
    expect(el.querySelector('nav')?.getAttribute('aria-label')).toBe('Site navigation');
  });

  it('skip link focuses main without navigating', async () => {
    const { el } = await render();
    const link = el.querySelector<HTMLAnchorElement>('a.skip-link')!;
    expect(link.textContent?.trim()).toBe('Skip to content');
    const event = new MouseEvent('click', { cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(el.querySelector('main'));
  });

  it('dark-mode toggle flips aria-pressed and the html class', async () => {
    const { fixture, el } = await render();
    const toggle = el.querySelector<HTMLButtonElement>('button.theme-toggle')!;
    expect(toggle.getAttribute('aria-label')).toBe('Dark mode');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    toggle.click();
    await fixture.whenStable();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(document.documentElement.classList.contains(DARK_CLASS)).toBe(true);
  });

  it('language switch re-renders in French without reload and updates html lang', async () => {
    const { fixture, el } = await render();
    const switcher = el.querySelector<HTMLButtonElement>('button.lang-switch')!;
    expect(document.documentElement.lang).toBe('en');
    expect(switcher.textContent?.trim()).toBe('Français');
    expect(switcher.getAttribute('lang')).toBe('fr');
    switcher.click();
    await vi.waitFor(() => expect(document.documentElement.lang).toBe('fr'));
    await fixture.whenStable();
    expect(el.querySelector('a.skip-link')?.textContent?.trim()).toBe('Aller au contenu');
    expect(switcher.textContent?.trim()).toBe('English');
    expect(switcher.getAttribute('lang')).toBe('en');
    expect(localStorage.getItem(LANG_STORAGE_KEY)).toBe('fr');
  });

  it('exposes the Riad calm tokens as CSS variables', async () => {
    await render();
    const css = Array.from(document.head.querySelectorAll('style'))
      .map((s) => s.textContent ?? '')
      .join('\n');
    expect(css).toContain('--p-nuzul-bg');
    expect(css.toLowerCase()).toContain('#fbf8f3');
  });
});

describe('routes', () => {
  it('home renders the placeholder with a translated title', async () => {
    await setUp('fr');
    const harness = await RouterTestingHarness.create('/');
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Trouvez votre séjour');
    expect(TestBed.inject(Title).getTitle()).toBe('Nuzul · Hôtels au Maroc');
  });

  it('unknown paths render the not-found page', async () => {
    await setUp('en');
    const harness = await RouterTestingHarness.create('/nope/deeper');
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Page not found');
    expect(harness.routeNativeElement?.querySelector('a')?.getAttribute('href')).toBe('/');
    expect(TestBed.inject(Title).getTitle()).toBe('Page not found · Nuzul');
  });
});
