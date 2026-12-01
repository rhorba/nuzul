import { Component, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService } from './auth.service';
import { roleGuard } from './role.guard';

@Component({ template: '<h1>admin</h1>' })
class AdminPage {}

@Component({ template: '<h1>not found</h1>' })
class NotFoundPage {}

class FakeAuth {
  readonly roles = signal<string[] | null>(null);
  readonly isAuthenticated = computed(() => this.roles() !== null);
  readonly login = vi.fn();
  hasRole(role: string): boolean {
    return this.roles()?.includes(role) ?? false;
  }
}

describe('roleGuard', () => {
  let auth: FakeAuth;

  beforeEach(() => {
    auth = new FakeAuth();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'admin/hotels', canMatch: [roleGuard('HOTEL_ADMIN')], component: AdminPage },
          { path: '**', component: NotFoundPage },
        ]),
        { provide: AuthService, useValue: auth },
      ],
    });
  });

  async function visit(url: string) {
    const harness = await RouterTestingHarness.create(url);
    return {
      heading: harness.routeNativeElement?.querySelector('h1')?.textContent,
      url: TestBed.inject(Router).url,
    };
  }

  it('signed out: starts login with the attempted URL and blocks the route', async () => {
    const result = await visit('/admin/hotels?page=2');
    expect(auth.login).toHaveBeenCalledWith('/admin/hotels?page=2');
    expect(result.heading).not.toBe('admin');
  });

  it('signed in without the role: shows not-found at the same URL', async () => {
    auth.roles.set(['GUEST']);
    const result = await visit('/admin/hotels');
    expect(result.heading).toBe('not found');
    expect(result.url).toBe('/admin/hotels');
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('signed in with the role: allowed', async () => {
    auth.roles.set(['GUEST', 'HOTEL_ADMIN']);
    const result = await visit('/admin/hotels');
    expect(result.heading).toBe('admin');
  });

  it('falls back to the matched segments when no navigation is in progress', () => {
    const guard = roleGuard('HOTEL_ADMIN');
    const result = TestBed.runInInjectionContext(() =>
      guard({}, [{ path: 'admin' }, { path: 'hotels' }] as Parameters<typeof guard>[1], {} as Parameters<typeof guard>[2]),
    );
    expect(result).toBe(false);
    expect(auth.login).toHaveBeenCalledWith('/admin/hotels');
  });
});
