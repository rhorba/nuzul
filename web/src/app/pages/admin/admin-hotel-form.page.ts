import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';

/**
 * Creates a hotel (admin/hotels/new) or edits one (admin/hotels/:id) (story 5.1). Placeholder: the form comes in the
 * next batch. The two URLs are two routes, so the page never switches mode in place.
 */
@Component({
  selector: 'app-admin-hotel-form-page',
  imports: [TranslocoPipe],
  template: `<h1>{{ (editing ? 'admin.hotelForm.editHeading' : 'admin.hotelForm.createHeading') | transloco }}</h1>`,
})
export class AdminHotelFormPage {
  protected readonly editing = inject(ActivatedRoute).snapshot.paramMap.has('id');
}
