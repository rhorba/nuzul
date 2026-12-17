import { Component } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

/** The room types of one of the admin's hotels (story 5.1). Placeholder: the list comes in a later batch. */
@Component({
  selector: 'app-admin-room-types-page',
  imports: [TranslocoPipe],
  template: `<h1>{{ 'admin.roomTypes.heading' | transloco }}</h1>`,
})
export class AdminRoomTypesPage {}
