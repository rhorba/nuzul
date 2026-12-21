import { Routes } from '@angular/router';
import { roleGuard } from './core/auth/role.guard';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'title.home',
    loadComponent: () => import('./pages/home/home.page').then((m) => m.HomePage),
  },
  {
    path: 'search',
    title: 'title.search',
    loadComponent: () => import('./pages/search/search.page').then((m) => m.SearchResultsPage),
  },
  {
    path: 'hotels/:id',
    title: 'title.hotel',
    loadComponent: () => import('./pages/hotel/hotel.page').then((m) => m.HotelPage),
  },
  {
    // Exact path: 'reservations/:id' needs a second segment, so neither route can take the other's URL
    path: 'reservations',
    pathMatch: 'full',
    title: 'title.reservations',
    canMatch: [roleGuard('GUEST')],
    loadComponent: () =>
      import('./pages/my-reservations/my-reservations.page').then((m) => m.MyReservationsPage),
  },
  {
    path: 'reservations/:id/hold',
    title: 'title.hold',
    canMatch: [roleGuard('GUEST')],
    loadComponent: () =>
      import('./pages/reservation-hold/reservation-hold.page').then((m) => m.ReservationHoldPage),
  },
  {
    path: 'reservations/:id',
    title: 'title.reservation',
    canMatch: [roleGuard('GUEST')],
    loadComponent: () => import('./pages/reservation/reservation.page').then((m) => m.ReservationPage),
  },
  {
    path: 'admin/hotels',
    pathMatch: 'full',
    title: 'title.adminHotels',
    canMatch: [roleGuard('HOTEL_ADMIN')],
    loadComponent: () => import('./pages/admin/admin-hotels.page').then((m) => m.AdminHotelsPage),
  },
  {
    // 'new' before ':id', so the create form is not read as a hotel with the id "new"
    path: 'admin/hotels/new',
    title: 'title.adminHotelNew',
    canMatch: [roleGuard('HOTEL_ADMIN')],
    loadComponent: () => import('./pages/admin/admin-hotel-form.page').then((m) => m.AdminHotelFormPage),
  },
  {
    path: 'admin/hotels/:hotelId/room-types/:roomTypeId/calendar',
    title: 'title.adminCalendar',
    canMatch: [roleGuard('HOTEL_ADMIN')],
    loadComponent: () => import('./pages/admin/admin-calendar.page').then((m) => m.AdminCalendarPage),
  },
  {
    path: 'admin/hotels/:id/room-types',
    title: 'title.adminRoomTypes',
    canMatch: [roleGuard('HOTEL_ADMIN')],
    loadComponent: () => import('./pages/admin/admin-room-types.page').then((m) => m.AdminRoomTypesPage),
  },
  {
    path: 'admin/hotels/:id/photos',
    title: 'title.adminPhotos',
    canMatch: [roleGuard('HOTEL_ADMIN')],
    loadComponent: () => import('./pages/admin/admin-photos.page').then((m) => m.AdminPhotosPage),
  },
  {
    path: 'admin/hotels/:id',
    title: 'title.adminHotelEdit',
    canMatch: [roleGuard('HOTEL_ADMIN')],
    loadComponent: () => import('./pages/admin/admin-hotel-form.page').then((m) => m.AdminHotelFormPage),
  },
  {
    path: '**',
    title: 'title.notFound',
    loadComponent: () => import('./pages/not-found/not-found.page').then((m) => m.NotFoundPage),
  },
];
