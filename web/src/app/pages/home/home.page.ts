import { Component } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

/** Placeholder until the search page (story 4.2). */
@Component({
  selector: 'app-home-page',
  imports: [TranslocoPipe],
  template: `
    <h1>{{ 'home.heading' | transloco }}</h1>
    <p class="lead">{{ 'home.lead' | transloco }}</p>
  `,
  styles: `
    .lead {
      color: var(--p-nuzul-muted);
    }
  `,
})
export class HomePage {}
