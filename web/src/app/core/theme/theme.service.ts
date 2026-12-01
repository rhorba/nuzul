import { DOCUMENT } from '@angular/common';
import { Injectable, effect, inject, signal } from '@angular/core';

export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'nuzul.theme';
export const DARK_CLASS = 'app-dark';

/**
 * Light/dark mode. Starts from the stored choice, else the system preference. Only an explicit toggle is stored
 * (localStorage holds a UI preference only, never tokens or personal data).
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly doc = inject(DOCUMENT);
  private readonly mode = signal<ThemeMode>(this.initialMode());

  readonly current = this.mode.asReadonly();

  constructor() {
    effect(() => {
      this.doc.documentElement.classList.toggle(DARK_CLASS, this.mode() === 'dark');
    });
  }

  toggle(): void {
    const next: ThemeMode = this.mode() === 'dark' ? 'light' : 'dark';
    this.mode.set(next);
    try {
      this.doc.defaultView?.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // storage blocked (private mode, policy): the choice lasts for this page only
    }
  }

  private initialMode(): ThemeMode {
    const win = this.doc.defaultView;
    try {
      const stored = win?.localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === 'light' || stored === 'dark') {
        return stored;
      }
    } catch {
      // storage blocked: fall through to the system preference
    }
    return win?.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
}
