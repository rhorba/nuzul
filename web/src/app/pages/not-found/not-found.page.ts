import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink],
  template: `
    <h1>Page not found</h1>
    <p>This page does not exist or has moved.</p>
    <a routerLink="/">Back to home</a>
  `,
})
export class NotFoundPage {}
