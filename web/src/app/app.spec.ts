import { ApplicationInitStatus, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { App } from './app';
import { routes } from './app.routes';
import { NEVER, of } from 'rxjs';
import { AdminApi } from './core/api/admin.api';
import { ReservationApi } from './core/api/reservation.api';
import { SearchApi } from './core/api/search.api';
import { AuthService } from './core/auth/auth.service';
import { provideI18n } from './core/i18n/i18n.providers';
import { LANG_STORAGE_KEY } from './core/i18n/language.service';
import { NuzulPreset } from './core/nuzul-preset';
import { DARK_CLASS } from './core/theme/theme.service';
import { addDays, todayIn } from './search/search-criteria';

/** AuthService stand-in: the shell only reads these signals and calls login/logout. */
class FakeAuth {
  readonly user = signal<{ name: string | null } | null>(null);
  readonly isAuthenticated = computed(() => this.user() !== null);
  readonly displayName = computed(() => this.user()?.name ?? null);
  readonly login = vi.fn();
  readonly logout = vi.fn();
  readonly roles = signal<readonly string[]>([]);
  hasRole(role: string): boolean {
    return this.roles().includes(role);
  }
}

let auth: FakeAuth;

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
  auth = new FakeAuth();
  TestBed.configureTestingModule({
    providers: [
      { provide: AuthService, useValue: auth },
      {
        provide: SearchApi,
        useValue: {
          cities: () => of(['Fès']),
          search: () => of({ items: [], page: 0, hasMore: false, degraded: false }),
          hotel: () =>
            of({
              found: true,
              view: {
                hotel: { id: 'h-1', name: 'Riad Yasmine', city: 'Fès', address: null, stars: null, amenities: [], photos: [] },
                roomTypes: [],
              },
            }),
        },
      },
      // The hotel page's Reserve is never clicked here; the reservation pages read one reservation, the list none
      {
        provide: ReservationApi,
        useValue: {
          list: () => of({ ok: true, value: { items: [], page: 0, hasMore: false } }),
          get: (id: string) =>
            of({
              ok: true,
              value: {
                id,
                status: id.startsWith('held') ? 'HELD' : 'CONFIRMED',
                holdExpiresAt: new Date(Date.now() + 600_000).toISOString(),
                totalMad: 3200,
                checkIn: '2026-12-27',
                checkOut: '2026-12-29',
                rooms: 1,
                cancellation: { refundable: false, freeUntil: null },
                roomType: { id: 'rt-1', name: 'Double' },
                hotel: { id: 'h-1', name: 'Riad Yasmine', city: 'Fès' },
              },
            }),
        },
      },
      // The admin pages: no hotels yet; an edit form, a room types page, a calendar and a photos page still loading
      {
        provide: AdminApi,
        useValue: {
          listHotels: () => of({ items: [], page: 0, size: 20, total: 0 }),
          getHotel: () => NEVER,
          listRoomTypes: () => NEVER,
          calendar: () => NEVER,
          listPhotos: () => NEVER,
        },
      },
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

  it('signed out: shows Sign in, which starts the login', async () => {
    const { el } = await render();
    expect(el.querySelector('.user-name')).toBeNull();
    const signIn = el.querySelector<HTMLButtonElement>('.sign-in button, button.sign-in')!;
    expect(signIn.textContent?.trim()).toBe('Sign in');
    signIn.click();
    expect(auth.login).toHaveBeenCalledTimes(1);
  });

  it('signed in: shows the display name and Sign out, which ends the session', async () => {
    auth.user.set({ name: 'Amina' });
    const { el } = await render();
    expect(el.querySelector('.user-name')?.textContent?.trim()).toBe('Amina');
    expect(el.querySelector('.sign-in button, button.sign-in')).toBeNull();
    const signOut = el.querySelector<HTMLButtonElement>('.sign-out button, button.sign-out')!;
    expect(signOut.textContent?.trim()).toBe('Sign out');
    signOut.click();
    expect(auth.logout).toHaveBeenCalledTimes(1);
  });

  it('signed in as a guest: links to My reservations before Sign out, marked when on that page', async () => {
    auth.user.set({ name: 'Amina' });
    auth.roles.set(['GUEST']);
    const { fixture, el } = await render();
    const link = el.querySelector<HTMLAnchorElement>('a.my-reservations')!;
    expect(link.textContent?.trim()).toBe('My reservations');
    expect(link.getAttribute('href')).toBe('/reservations');
    const order = Array.from(el.querySelectorAll('nav a.my-reservations, nav .sign-out'));
    expect(order[0]).toBe(link);
    expect(link.classList).not.toContain('active');
    expect(link.getAttribute('aria-current')).toBeNull();

    await TestBed.inject(Router).navigateByUrl('/reservations');
    await fixture.whenStable();
    expect(link.classList).toContain('active');
    expect(link.getAttribute('aria-current')).toBe('page');

    await TestBed.inject(Router).navigateByUrl('/reservations/r-1');
    await fixture.whenStable();
    expect(link.classList).not.toContain('active');
  });

  it.each([
    ['signed out', null, []],
    ['signed in without the guest role', { name: 'Admin' }, ['HOTEL_ADMIN']],
  ] as const)('%s: no My reservations link', async (_, user, roles) => {
    auth.user.set(user);
    auth.roles.set(roles);
    const { el } = await render();
    expect(el.querySelector('a.my-reservations')).toBeNull();
  });

  // Navigates to the lazy admin list (PrimeNG table): a cold compile, like the 'routes' block below
  it('signed in as a hotel admin: links to My hotels before Sign out, marked when on an admin page', { timeout: 30_000 }, async () => {
    auth.user.set({ name: 'Admin' });
    auth.roles.set(['HOTEL_ADMIN']);
    const { fixture, el } = await render();
    const link = el.querySelector<HTMLAnchorElement>('a.my-hotels')!;
    expect(link.textContent?.trim()).toBe('My hotels');
    expect(link.getAttribute('href')).toBe('/admin/hotels');
    const order = Array.from(el.querySelectorAll('nav a.my-hotels, nav .sign-out'));
    expect(order[0]).toBe(link);
    expect(link.classList).not.toContain('active');

    await TestBed.inject(Router).navigateByUrl('/admin/hotels');
    await fixture.whenStable();
    expect(link.classList).toContain('active');
    expect(link.getAttribute('aria-current')).toBe('page');
  });

  it.each([
    ['signed out', null, []],
    ['signed in as a guest', { name: 'Amina' }, ['GUEST']],
  ] as const)('%s: no My hotels link', async (_, user, roles) => {
    auth.user.set(user);
    auth.roles.set(roles);
    const { el } = await render();
    expect(el.querySelector('a.my-hotels')).toBeNull();
  });

  it('signed in without a usable name: shows a generic label, never the e-mail', async () => {
    auth.user.set({ name: null });
    const { el } = await render();
    expect(el.querySelector('.user-name')?.textContent?.trim()).toBe('My account');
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

// The first lazy route compiles on a cold start, which can exceed the 5 s default on a slow machine.
describe('routes', { timeout: 30_000 }, () => {
  it('home renders the search form with a translated title', async () => {
    await setUp('fr');
    const harness = await RouterTestingHarness.create('/');
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Trouvez votre séjour');
    expect(harness.routeNativeElement?.querySelector('app-search-form form')).not.toBeNull();
    expect(TestBed.inject(Title).getTitle()).toBe('Nuzul · Hôtels au Maroc');
  });

  it('/search renders the results page for the URL criteria with a translated title', async () => {
    await setUp('en');
    const checkIn = addDays(todayIn(), 3);
    const harness = await RouterTestingHarness.create(`/search?city=F%C3%A8s&checkIn=${checkIn}&checkOut=${addDays(checkIn, 2)}`);
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Hotels in Fès');
    expect(harness.routeNativeElement?.querySelector('[role="status"]')?.textContent).toContain('No hotels');
    expect(TestBed.inject(Title).getTitle()).toBe('Search results · Nuzul');
  });

  it('/hotels/:id renders the hotel page and titles it with the hotel name', async () => {
    await setUp('en');
    const checkIn = addDays(todayIn(), 3);
    const harness = await RouterTestingHarness.create(`/hotels/h-1?checkIn=${checkIn}&checkOut=${addDays(checkIn, 2)}`);
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Riad Yasmine');
    expect(TestBed.inject(Title).getTitle()).toBe('Riad Yasmine · Nuzul');
  });

  it.each(['/reservations', '/reservations/r-1/hold', '/reservations/r-1'])('%s signed out: starts login with that path', async (path) => {
    await setUp('en');
    await RouterTestingHarness.create(path);
    expect(auth.login).toHaveBeenCalledWith(path);
  });

  it.each(['/reservations', '/reservations/r-1/hold', '/reservations/r-1'])('%s signed in without the guest role: not found', async (path) => {
    await setUp('en');
    auth.user.set({ name: 'Admin' });
    auth.roles.set(['HOTEL_ADMIN']);
    const harness = await RouterTestingHarness.create(path);
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Page not found');
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('/reservations renders the guest list page with a translated title, not the reservation page', async () => {
    await setUp('fr');
    auth.user.set({ name: 'Amina' });
    auth.roles.set(['GUEST']);
    const harness = await RouterTestingHarness.create('/reservations');
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Mes réservations');
    expect(harness.routeNativeElement?.querySelectorAll('section h2')).toHaveLength(2);
    expect(TestBed.inject(Title).getTitle()).toBe('Mes réservations · Nuzul');
  });

  it('/reservations/:id renders the confirmation page for a guest, titled with the hotel name', async () => {
    await setUp('en');
    auth.user.set({ name: 'Amina' });
    auth.roles.set(['GUEST']);
    const harness = await RouterTestingHarness.create('/reservations/r-1');
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Reservation confirmed');
    expect(TestBed.inject(Title).getTitle()).toBe('Reservation, Riad Yasmine · Nuzul');
  });

  it('/reservations/:id/hold renders the hold page for a guest, titled with the hotel name', async () => {
    await setUp('fr');
    auth.user.set({ name: 'Amina' });
    auth.roles.set(['GUEST']);
    const harness = await RouterTestingHarness.create('/reservations/held-1/hold');
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Finalisez votre réservation');
    expect(harness.routeNativeElement?.querySelector('.countdown-time')).not.toBeNull();
    expect(TestBed.inject(Title).getTitle()).toBe('Finaliser la réservation, Riad Yasmine · Nuzul');
  });

  const adminPaths = [
    '/admin/hotels',
    '/admin/hotels/new',
    '/admin/hotels/h-1',
    '/admin/hotels/h-1/room-types',
    '/admin/hotels/h-1/room-types/rt-1/calendar',
    '/admin/hotels/h-1/photos',
  ];

  it.each(adminPaths)('%s signed out: starts login with that path', async (path) => {
    await setUp('en');
    await RouterTestingHarness.create(path);
    expect(auth.login).toHaveBeenCalledWith(path);
  });

  it.each(adminPaths)('%s signed in without the hotel admin role: not found', async (path) => {
    await setUp('en');
    auth.user.set({ name: 'Amina' });
    auth.roles.set(['GUEST']);
    const harness = await RouterTestingHarness.create(path);
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Page not found');
    expect(auth.login).not.toHaveBeenCalled();
  });

  it.each([
    ['/admin/hotels', 'My hotels', 'My hotels · Nuzul'],
    ['/admin/hotels/new', 'New hotel', 'New hotel · Nuzul'],
    ['/admin/hotels/h-1', 'Edit hotel', 'Edit hotel · Nuzul'],
    ['/admin/hotels/h-1/room-types', 'Room types', 'Room types · Nuzul'],
    ['/admin/hotels/h-1/room-types/rt-1/calendar', 'Calendar', 'Calendar · Nuzul'],
    ['/admin/hotels/h-1/photos', 'Photos', 'Photos · Nuzul'],
  ])('%s renders its admin page for a hotel admin, with a translated title', async (path, heading, title) => {
    await setUp('en');
    auth.user.set({ name: 'Admin' });
    auth.roles.set(['HOTEL_ADMIN']);
    const harness = await RouterTestingHarness.create(path);
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent?.trim()).toBe(heading);
    expect(TestBed.inject(Title).getTitle()).toBe(title);
  });

  it('/admin/hotels/new is titled in French for a hotel admin', async () => {
    await setUp('fr');
    auth.user.set({ name: 'Admin' });
    auth.roles.set(['HOTEL_ADMIN']);
    const harness = await RouterTestingHarness.create('/admin/hotels/new');
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent?.trim()).toBe('Nouvel hôtel');
    expect(TestBed.inject(Title).getTitle()).toBe('Nouvel hôtel · Nuzul');
  });

  it('unknown paths render the not-found page', async () => {
    await setUp('en');
    const harness = await RouterTestingHarness.create('/nope/deeper');
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Page not found');
    expect(harness.routeNativeElement?.querySelector('a')?.getAttribute('href')).toBe('/');
    expect(TestBed.inject(Title).getTitle()).toBe('Page not found · Nuzul');
  });
});
