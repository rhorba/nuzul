import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { SkeletonModule } from 'primeng/skeleton';
import { TableLazyLoadEvent, TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { Subject, catchError, map, of, switchMap, tap } from 'rxjs';
import { AdminApi, AdminHotel, AdminHotelPage, HotelStatus } from '../../core/api/admin.api';

/** Hotels per page. */
export const PAGE_SIZE = 20;

/** Skeleton rows while the first page loads. */
const SKELETON_ROWS = 3;

/**
 * `loading`/`error`: nothing to show yet (first load, or a retry after a failure). `ready` keeps the page shown while
 * the next one loads (`turning`), so the table and its paginator stay in place.
 */
export type HotelsState =
  | { readonly status: 'loading' | 'error'; readonly page: number }
  | { readonly status: 'ready'; readonly result: AdminHotelPage; readonly turning: boolean };

/** Status tag: its message key and PrimeNG severity. */
export const STATUS_TAGS: Record<HotelStatus, { readonly key: string; readonly severity: 'success' | 'secondary' }> = {
  ACTIVE: { key: 'admin.hotels.active', severity: 'success' },
  INACTIVE: { key: 'admin.hotels.inactive', severity: 'secondary' },
};

interface Message {
  readonly key: string;
  readonly params?: Record<string, number>;
}

export function messageOf(state: HotelsState): Message {
  if (state.status !== 'ready') {
    return { key: state.status === 'loading' ? 'admin.hotels.loading' : 'admin.hotels.unavailable' };
  }
  if (state.turning) {
    return { key: 'admin.hotels.loadingPage' };
  }
  const { total, page } = state.result;
  if (total === 0) {
    return { key: 'admin.hotels.empty' };
  }
  const pages = Math.ceil(total / PAGE_SIZE);
  if (pages > 1) {
    return { key: 'admin.hotels.countPaged', params: { count: total, page: page + 1, pages } };
  }
  return total === 1 ? { key: 'admin.hotels.countOne' } : { key: 'admin.hotels.countMany', params: { count: total } };
}

/**
 * /admin/hotels: the hotel admin's own hotels, a page of 20 at a time, each with its edit and room type links. One
 * request pipeline (switchMap): a newer page request cancels the one in flight, so an older answer never replaces it.
 */
@Component({
  selector: 'app-admin-hotels-page',
  imports: [RouterLink, TranslocoPipe, ButtonModule, SkeletonModule, TableModule, TagModule],
  templateUrl: './admin-hotels.page.html',
  styleUrl: './admin-hotels.page.scss',
})
export class AdminHotelsPage {
  private readonly api = inject(AdminApi);
  private readonly requests = new Subject<number>();

  protected readonly pageSize = PAGE_SIZE;
  protected readonly skeletons = Array.from({ length: SKELETON_ROWS }, (_, i) => i);
  protected readonly state = signal<HotelsState>({ status: 'loading', page: 0 });
  protected readonly message = computed(() => messageOf(this.state()));

  constructor() {
    this.requests
      .pipe(
        tap((page) =>
          this.state.update((state) =>
            state.status === 'ready' ? { ...state, turning: true } : { status: 'loading', page },
          ),
        ),
        switchMap((page) =>
          this.api.listHotels(page, PAGE_SIZE).pipe(
            map((result): HotelsState => ({ status: 'ready', result, turning: false })),
            catchError(() => of<HotelsState>({ status: 'error', page })),
          ),
        ),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe((state) => this.state.set(state));
    this.requests.next(0);
  }

  protected tagOf(hotel: AdminHotel): (typeof STATUS_TAGS)[HotelStatus] {
    return STATUS_TAGS[hotel.status];
  }

  /** The paginator asked for another page. */
  protected turn(event: TableLazyLoadEvent): void {
    const page = Math.floor((event.first ?? 0) / PAGE_SIZE);
    const state = this.state();
    if (state.status === 'ready' && page !== state.result.page) {
      this.requests.next(page);
    }
  }

  /** The page that failed, again. */
  protected retry(): void {
    const state = this.state();
    if (state.status === 'error') {
      this.requests.next(state.page);
    }
  }
}
