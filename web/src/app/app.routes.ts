import { Routes } from '@angular/router';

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
    path: '**',
    title: 'title.notFound',
    loadComponent: () => import('./pages/not-found/not-found.page').then((m) => m.NotFoundPage),
  },
];
