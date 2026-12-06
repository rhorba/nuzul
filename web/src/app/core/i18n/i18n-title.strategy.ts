import { DestroyRef, Injectable, effect, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';

type TitleParams = Record<string, unknown>;

interface PageTitle {
  readonly key: string;
  readonly params?: TitleParams;
}

/**
 * Route `title` values are message keys (e.g. 'title.home'); the page title follows the active language. A page can
 * refine it with its own data (the hotel name) and clears the refinement when that data goes or the page is destroyed.
 * The refinement is kept apart from the route title because the router sets that one after activation: a page that
 * already has its data by then (a synchronous answer) would otherwise lose its title.
 */
@Injectable()
export class I18nTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly transloco = inject(TranslocoService);
  private readonly routeKey = signal<string | undefined>(undefined);
  private readonly refinement = signal<PageTitle | undefined>(undefined);

  constructor() {
    super();
    const ref = effect(() => {
      const routeKey = this.routeKey();
      const current = this.refinement() ?? (routeKey ? { key: routeKey } : undefined);
      this.transloco.activeLang();
      if (current) {
        this.title.setTitle(this.transloco.translate(current.key, current.params));
      }
    });
    inject(DestroyRef).onDestroy(() => ref.destroy());
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.routeKey.set(this.buildTitle(snapshot));
  }

  refine(key: string, params: TitleParams): void {
    this.refinement.set({ key, params });
  }

  clearRefinement(): void {
    this.refinement.set(undefined);
  }
}
