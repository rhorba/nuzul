import { Component } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { SearchForm } from '../../search/search-form/search-form';

/** Home: the search form; results open on /search (story 4.2). */
@Component({
  selector: 'app-home-page',
  imports: [TranslocoPipe, SearchForm],
  template: `
    <section class="hero">
      <h1>{{ 'home.heading' | transloco }}</h1>
      <p class="lead">{{ 'home.lead' | transloco }}</p>
      <app-search-form />
    </section>
  `,
  styles: `
    .hero {
      max-width: 72rem;
      margin: 0 auto;
    }

    .lead {
      color: var(--p-nuzul-muted);
    }
  `,
})
export class HomePage {}
