import { Component } from '@angular/core';

/** Placeholder until the search page (story 4.2). */
@Component({
  selector: 'app-home-page',
  template: `
    <h1>Find your stay in Morocco</h1>
    <p class="lead">Search hotels across Moroccan cities. Search arrives in the next story.</p>
  `,
  styles: `
    .lead {
      color: var(--p-nuzul-muted);
    }
  `,
})
export class HomePage {}
