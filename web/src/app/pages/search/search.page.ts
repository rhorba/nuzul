import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { SkeletonModule } from 'primeng/skeleton';
import { EMPTY, Observable, Subject, catchError, map, of, switchMap } from 'rxjs';
import { HotelResult, SearchApi, SearchPage } from '../../core/api/search.api';
import { Lang, LanguageService } from '../../core/i18n/language.service';
import { HotelCard } from '../../search/hotel-card/hotel-card';
import {
  CriteriaResult,
  SearchCriteria,
  parseCriteria,
  queryParamsOf,
  toQueryParams,
  todayIn,
} from '../../search/search-criteria';
import {
  SearchFilters,
  Filters,
  NO_FILTERS,
  hasFilters,
} from '../../search/search-filters/search-filters';
import { SearchForm } from '../../search/search-form/search-form';
import { formatDateRange, nightsLabel } from '../../search/stay-format';

/** Skeleton cards on first load: about one screen of results. */
export const SKELETON_CARDS = 3;

interface PageRequest {
  readonly criteria: SearchCriteria;
  readonly page: number;
}

type Outcome = { readonly request: PageRequest } & (
  { readonly page: SearchPage } | { readonly error: unknown }
);

/** 'invalid': the API refused the search (400); 'unavailable': anything else (network, 5xx, contract drift). */
export type ResultsError = 'invalid' | 'unavailable';

export interface ResultsState {
  readonly status: 'idle' | 'loading' | 'ready' | 'error';
  readonly items: readonly HotelResult[];
  /** Last page appended. */
  readonly page: number;
  readonly hasMore: boolean;
  readonly degraded: boolean;
  readonly error?: ResultsError;
  /** The "load more" request, separate so a failure there keeps the hotels already shown. */
  readonly more: 'idle' | 'loading' | 'error';
}

const IDLE: ResultsState = {
  status: 'idle',
  items: [],
  page: 0,
  hasMore: false,
  degraded: false,
  more: 'idle',
};

function errorKind(error: unknown): ResultsError {
  return error instanceof HttpErrorResponse && error.status === 400 ? 'invalid' : 'unavailable';
}

/**
 * /search: the URL holds the whole search (stay + filters), so results can be shared, reloaded and walked with Back.
 * Every change goes through the URL; the page only reads it, parses it with the same parseCriteria as the form and
 * loads page 0. One request pipeline with switchMap: a new search or a retry cancels whatever is in flight, so a
 * response for an older query can never land in (or be appended to) the current list.
 */
@Component({
  selector: 'app-search-results-page',
  imports: [
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    SkeletonModule,
    HotelCard,
    SearchFilters,
    SearchForm,
  ],
  templateUrl: './search.page.html',
  styleUrl: './search.page.scss',
})
export class SearchResultsPage {
  private readonly api = inject(SearchApi);
  private readonly router = inject(Router);
  private readonly language = inject(LanguageService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  private readonly requests = new Subject<PageRequest | null>();
  private lastRequest: PageRequest | undefined;

  protected readonly skeletons = Array.from({ length: SKELETON_CARDS }, (_, i) => i);
  protected readonly query = signal<CriteriaResult | undefined>(undefined);
  protected readonly state = signal<ResultsState>(IDLE);

  protected readonly criteria = computed(() => {
    const query = this.query();
    return query?.ok ? query.criteria : undefined;
  });
  protected readonly filtered = computed(() => {
    const criteria = this.criteria();
    return criteria !== undefined && hasFilters(criteria);
  });

  /** "3 nights, 27–30 Dec · Fès", re-formatted when the language changes. */
  protected readonly summary = computed(() => {
    const criteria = this.criteria();
    if (!criteria) {
      return undefined;
    }
    return {
      nights: nightsLabel(criteria.checkIn, criteria.checkOut),
      dates: formatDateRange(criteria.checkIn, criteria.checkOut, this.language.active() as Lang),
      city: criteria.city,
    };
  });

  /** The search form is rebuilt when the stay changes (e.g. Back to another city) so it never shows a stale stay. */
  protected readonly stayKey = computed(() => {
    const c = this.criteria();
    return c ? [c.city, c.checkIn, c.checkOut, c.guests, c.rooms].join('|') : '';
  });

  constructor() {
    this.requests
      .pipe(
        switchMap((request) => (request ? this.fetch(request) : EMPTY)),
        takeUntilDestroyed(),
      )
      .subscribe((outcome) => this.settle(outcome));

    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed())
      .subscribe((params) => {
        const query = parseCriteria(queryParamsOf(params), todayIn());
        this.query.set(query);
        this.state.set(IDLE);
        // An unusable stay is never sent: the API would refuse it, and the page already says why.
        this.send(query.ok ? { criteria: query.criteria, page: 0 } : null);
      });
  }

  protected loadMore(): void {
    const criteria = this.criteria();
    if (criteria && this.state().more !== 'loading') {
      this.send({ criteria, page: this.state().page + 1 });
    }
  }

  /** Re-runs the request that failed: page 0 after a search error, the next page after a "load more" error. */
  protected retry(): void {
    if (this.lastRequest) {
      this.send(this.lastRequest);
    }
  }

  /**
   * Filters go to the URL as a new history entry (no replaceUrl): each filter set is a search the guest may want to
   * step Back to, and prices are debounced, so typing does not flood the history.
   */
  protected applyFilters(filters: Filters): void {
    const criteria = this.criteria();
    if (criteria) {
      // Rebuild from the stay: a price bound the guest removed must not survive from the old criteria.
      const { city, checkIn, checkOut, guests, rooms } = criteria;
      const next: SearchCriteria = { city, checkIn, checkOut, guests, rooms, ...filters };
      void this.router.navigate(['/search'], { queryParams: toQueryParams(next) });
    }
  }

  protected clearFilters(): void {
    this.applyFilters(NO_FILTERS);
  }

  private send(request: PageRequest | null): void {
    if (request) {
      this.lastRequest = request;
    }
    this.requests.next(request);
  }

  private fetch(request: PageRequest): Observable<Outcome> {
    this.state.update((state) =>
      request.page === 0 ? { ...IDLE, status: 'loading' } : { ...state, more: 'loading' },
    );
    return this.api.search(request.criteria, request.page).pipe(
      map((page): Outcome => ({ request, page })),
      catchError((error: unknown) => of<Outcome>({ request, error })),
    );
  }

  private settle(outcome: Outcome): void {
    const first = outcome.request.page === 0;
    if ('error' in outcome) {
      this.state.update((state) =>
        first
          ? { ...IDLE, status: 'error', error: errorKind(outcome.error) }
          : { ...state, more: 'error' },
      );
      return;
    }
    const { hasMore, degraded } = outcome.page;
    const before = this.state().items.length;
    // Offset pages can overlap (a degraded page sorted by name next to a ranked one, or inventory moving between
    // pages): a hotel already shown is not shown twice.
    const shown = new Set(first ? [] : this.state().items.map((hotel) => hotel.hotelId));
    const items = outcome.page.items.filter((hotel) => !shown.has(hotel.hotelId));
    this.state.update((state) => ({
      status: 'ready',
      items: first ? items : [...state.items, ...items],
      page: outcome.request.page,
      hasMore,
      degraded: (!first && state.degraded) || degraded,
      more: 'idle',
    }));
    if (!first && items.length > 0) {
      this.focusResult(before);
    } else if (!first && hasMore) {
      // Nothing new on this page but more behind it: the disabled button lost focus while loading, so give it back.
      this.focusLoadMore();
    }
  }

  private focusLoadMore(): void {
    afterNextRender(
      {
        write: () =>
          this.host.nativeElement.querySelector<HTMLElement>('.load-more button')?.focus(),
      },
      { injector: this.injector },
    );
  }

  /**
   * After "load more", focus moves to the first new hotel: the button is disabled while loading (which drops its
   * focus) and disappears on the last page, so keeping focus there is unreliable; the new card is where reading
   * continues.
   */
  private focusResult(index: number): void {
    afterNextRender(
      {
        write: () =>
          this.host.nativeElement.querySelector<HTMLElement>(`#result-${index}`)?.focus(),
      },
      { injector: this.injector },
    );
  }
}
