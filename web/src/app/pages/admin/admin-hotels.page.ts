import { Component } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

/** The hotel admin's own hotels (story 5.1). Placeholder: the list comes in the next batch. */
@Component({
  selector: 'app-admin-hotels-page',
  imports: [TranslocoPipe],
  template: `<h1>{{ 'admin.hotels.heading' | transloco }}</h1>`,
})
export class AdminHotelsPage {}
