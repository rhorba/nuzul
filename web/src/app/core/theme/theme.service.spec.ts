import { TestBed } from '@angular/core/testing';
import { DARK_CLASS, THEME_STORAGE_KEY, ThemeService } from './theme.service';

function mockSystemDark(dark: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({ matches: dark && query.includes('dark'), media: query }) as MediaQueryList,
  });
}

function create(): ThemeService {
  const service = TestBed.inject(ThemeService);
  TestBed.tick();
  return service;
}

describe('ThemeService', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove(DARK_CLASS);
  });

  afterEach(() => vi.restoreAllMocks());

  it('follows the system preference when nothing is stored, without storing it', () => {
    mockSystemDark(true);
    const service = create();
    expect(service.current()).toBe('dark');
    expect(document.documentElement.classList.contains(DARK_CLASS)).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it('defaults to light', () => {
    mockSystemDark(false);
    expect(create().current()).toBe('light');
    expect(document.documentElement.classList.contains(DARK_CLASS)).toBe(false);
  });

  it('prefers the stored choice over the system', () => {
    mockSystemDark(true);
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    expect(create().current()).toBe('light');
  });

  it('ignores an unknown stored value', () => {
    mockSystemDark(true);
    localStorage.setItem(THEME_STORAGE_KEY, 'purple');
    expect(create().current()).toBe('dark');
  });

  it('toggles, updates the class and stores the choice', () => {
    mockSystemDark(false);
    const service = create();
    service.toggle();
    TestBed.tick();
    expect(service.current()).toBe('dark');
    expect(document.documentElement.classList.contains(DARK_CLASS)).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    service.toggle();
    TestBed.tick();
    expect(document.documentElement.classList.contains(DARK_CLASS)).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('still works when storage throws', () => {
    mockSystemDark(false);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked');
    });
    const service = create();
    expect(service.current()).toBe('light');
    service.toggle();
    expect(service.current()).toBe('dark');
  });
});
