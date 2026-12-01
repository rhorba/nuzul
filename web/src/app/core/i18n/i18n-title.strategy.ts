import { DestroyRef, Injectable, effect, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';

/** Route `title` values are message keys (e.g. 'title.home'); the page title follows the active language. */
@Injectable()
export class I18nTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly transloco = inject(TranslocoService);
  private readonly key = signal<string | undefined>(undefined);

  constructor() {
    super();
    const ref = effect(() => {
      const key = this.key();
      this.transloco.activeLang();
      if (key) {
        this.title.setTitle(this.transloco.translate(key));
      }
    });
    inject(DestroyRef).onDestroy(() => ref.destroy());
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.key.set(this.buildTitle(snapshot));
  }
}
