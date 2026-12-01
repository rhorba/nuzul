import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { App } from './app';
import { routes } from './app.routes';
import { NuzulPreset } from './core/nuzul-preset';
import { DARK_CLASS } from './core/theme/theme.service';

function systemLight() {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({ matches: false, media: query }),
  });
}

describe('App shell', () => {
  beforeEach(async () => {
    localStorage.clear();
    document.documentElement.classList.remove(DARK_CLASS);
    systemLight();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(routes),
        providePrimeNG({ theme: { preset: NuzulPreset, options: { darkModeSelector: '.app-dark' } } }),
      ],
    }).compileComponents();
  });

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
  });

  it('skip link focuses main without navigating', async () => {
    const { el } = await render();
    const link = el.querySelector<HTMLAnchorElement>('a.skip-link')!;
    const event = new MouseEvent('click', { cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(el.querySelector('main'));
  });

  it('dark-mode toggle flips aria-pressed and the html class', async () => {
    const { fixture, el } = await render();
    const toggle = el.querySelector<HTMLButtonElement>('button.theme-toggle')!;
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    toggle.click();
    await fixture.whenStable();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(document.documentElement.classList.contains(DARK_CLASS)).toBe(true);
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
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter(routes)] }));

  it('home renders the placeholder', async () => {
    const harness = await RouterTestingHarness.create('/');
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Find your stay');
  });

  it('unknown paths render the not-found page', async () => {
    const harness = await RouterTestingHarness.create('/nope/deeper');
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Page not found');
    expect(harness.routeNativeElement?.querySelector('a')?.getAttribute('href')).toBe('/');
  });
});
