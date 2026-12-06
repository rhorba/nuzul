import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, ParamMap, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { SkeletonModule } from 'primeng/skeleton';
import {
  EMPTY,
  Observable,
  Subject,
  catchError,
  distinctUntilChanged,
  filter,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';
import { HotelDetails, HotelLookup, HotelView, SearchApi } from '../../core/api/search.api';
import { I18nTitleStrategy } from '../../core/i18n/i18n-title.strategy';
import { Lang, LanguageService } from '../../core/i18n/language.service';
import { isAmenity } from '../../search/amenities';
import {
  StayCriteria,
  StayResult,
  parseStay,
  queryParamsOf,
  toQueryParams,
  toStayParams,
  todayIn,
} from '../../search/search-criteria';
import { SearchForm } from '../../search/search-form/search-form';
import { formatDateRange, formatMad, formatNight, nightsLabel } from '../../search/stay-format';

/** Skeleton room rows on first load. */
export const SKELETON_ROOMS = 2;

interface HotelRequest {
  readonly id: string;
  readonly stay: StayCriteria;
}

type Outcome = { readonly lookup: HotelLookup } | { readonly error: unknown };

/** What the page shows: the hotel id and the stay query, read together from one navigation. */
interface Location {
  readonly id: string;
  readonly query: ParamMap;
  readonly key: string;
}

function stayKeyOf(stay: StayCriteria | undefined): string {
  return stay ? [stay.checkIn, stay.checkOut, stay.guests, stay.rooms].join('|') : '';
}

export type HotelState =
  | { readonly status: 'idle' | 'loading' | 'notFound' }
  | { readonly status: 'ready'; readonly view: HotelView }
  /** 'invalid': the API refused the stay (400); 'unavailable': anything else (network, 5xx, contract drift). */
  | { readonly status: 'error'; readonly error: 'invalid' | 'unavailable' };

/**
 * /hotels/:id: the hotel and its room types priced for the stay in the URL (shareable, reloadable, Back works).
 * Like the results page, every change goes through the URL and one switchMap pipeline loads it, so a response for an
 * older stay never lands. An unusable stay is never sent: the stay editor shows why instead. A new stay for the same
 * hotel keeps the hotel header and reloads only the room list.
 */
@Component({
  selector: 'app-hotel-page',
  imports: [RouterLink, TranslocoPipe, ButtonModule, MessageModule, SkeletonModule, SearchForm],
  templateUrl: './hotel.page.html',
  styleUrl: './hotel.page.scss',
})
export class HotelPage {
  private readonly api = inject(SearchApi);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly language = inject(LanguageService);
  private readonly titles = inject(I18nTitleStrategy);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  private readonly requests = new Subject<HotelRequest | null>();
  private lastRequest: HotelRequest | undefined;
  private currentId: string | undefined;
  /** The stay the guest just submitted: its navigation must not rebuild the form they are in. */
  private submitted: string | undefined;

  protected readonly isAmenity = isAmenity;
  protected readonly skeletons = Array.from({ length: SKELETON_ROOMS }, (_, i) => i);
  protected readonly query = signal<StayResult | undefined>(undefined);
  protected readonly state = signal<HotelState>({ status: 'idle' });
  /** The hotel header: kept while another stay of the same hotel loads, cleared when the hotel changes. */
  protected readonly hotel = signal<HotelDetails | undefined>(undefined);
  /** The stay editor's prefill and identity: a new key rebuilds it (only for a stay that came from outside). */
  protected readonly formStay = signal<StayCriteria | undefined>(undefined);
  protected readonly formKey = signal(0);

  protected readonly stay = computed(() => {
    const query = this.query();
    return query?.ok ? query.stay : undefined;
  });
  protected readonly view = computed(() => {
    const state = this.state();
    return state.status === 'ready' ? state.view : undefined;
  });
  protected readonly error = computed(() => {
    const state = this.state();
    return state.status === 'error' ? state.error : undefined;
  });
  private readonly lang = computed(() => this.language.active() as Lang);

  /** "2 nights, 27–29 Dec · 3 guests, 2 rooms": message keys and counts, translated in the template. */
  protected readonly summary = computed(() => {
    const stay = this.stay();
    if (!stay) {
      return undefined;
    }
    return {
      nights: nightsLabel(stay.checkIn, stay.checkOut),
      dates: formatDateRange(stay.checkIn, stay.checkOut, this.lang()),
      guests: { key: stay.guests === 1 ? 'hotel.guest' : 'hotel.guests', count: stay.guests },
      rooms: { key: stay.rooms === 1 ? 'hotel.room' : 'hotel.rooms', count: stay.rooms },
    };
  });

  /** The results this hotel came from: its city and the same stay (filters are not known here). */
  protected readonly backParams = computed(() => {
    const hotel = this.hotel();
    const stay = this.stay();
    return hotel && stay ? toQueryParams({ city: hotel.city, ...stay, stars: [], amenities: [] }) : undefined;
  });

  protected readonly availableCount = computed(
    () => this.view()?.roomTypes.filter((roomType) => roomType.available).length ?? 0,
  );

  constructor() {
    this.requests
      .pipe(
        switchMap((request) => (request ? this.fetch(request) : EMPTY)),
        takeUntilDestroyed(),
      )
      .subscribe((outcome) => this.settle(outcome));

    // One source per navigation (id and query read together from the snapshot), so changing both at once sends one
    // request, never one for the old id with the new stay. The initial snapshot and its own NavigationEnd are deduped.
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        startWith(null),
        map((): Location => {
          const { paramMap, queryParamMap } = this.route.snapshot;
          const id = paramMap.get('id') ?? '';
          return { id, query: queryParamMap, key: `${id}?${JSON.stringify(queryParamsOf(queryParamMap))}` };
        }),
        distinctUntilChanged((a, b) => a.key === b.key),
        takeUntilDestroyed(),
      )
      .subscribe((location) => this.show(location));

    inject(DestroyRef).onDestroy(() => this.titles.clearRefinement());
  }

  protected money(amount: number): string {
    return formatMad(amount, this.lang());
  }

  protected night(isoDate: string): string {
    return formatNight(isoDate, this.lang());
  }

  /**
   * A new stay is a new URL (history entry, no replaceUrl): Back returns to the prices for the previous stay. The same
   * stay would be the same URL, which the router ignores: it retries a failed load instead, else does nothing.
   */
  protected changeStay(stay: StayCriteria): void {
    const key = stayKeyOf(stay);
    // A submit still navigating is the stay the page is about to show, not the URL's.
    if (key === (this.submitted ?? stayKeyOf(this.stay()))) {
      if (this.state().status === 'error') {
        this.retry();
      }
      return;
    }
    this.submitted = key;
    const forget = () => {
      if (this.submitted === key) {
        this.submitted = undefined;
      }
    };
    void this.router
      .navigate([], { relativeTo: this.route, queryParams: toStayParams(stay) })
      .then((ok) => ok || forget(), forget);
  }

  protected retry(): void {
    if (this.lastRequest) {
      this.send(this.lastRequest);
      this.focusRooms();
    }
  }

  private show({ id, query: queryParams }: Location): void {
    const query = parseStay(queryParamsOf(queryParams), todayIn());
    const stay = query.ok ? query.stay : undefined;
    const sameHotel = id === this.currentId;
    const ownSubmit = sameHotel && this.submitted !== undefined && this.submitted === stayKeyOf(stay);
    this.currentId = id;
    this.submitted = undefined;

    this.query.set(query);
    this.state.set({ status: 'idle' });
    if (!sameHotel) {
      this.hotel.set(undefined);
      this.titles.clearRefinement();
    }
    if (!ownSubmit) {
      this.formStay.set(stay);
      this.formKey.update((key) => key + 1);
    }
    this.send(stay ? { id, stay } : null);
    if (ownSubmit) {
      this.focusRooms();
    }
  }

  /**
   * After the guest's own stay change or a retry, focus goes to the "Rooms" heading: the list it introduces is what
   * changes, and the retry button disappears while loading, which would drop focus to the page.
   */
  private focusRooms(): void {
    afterNextRender(
      { write: () => this.host.nativeElement.querySelector<HTMLElement>('#rooms-heading')?.focus() },
      { injector: this.injector },
    );
  }

  private send(request: HotelRequest | null): void {
    if (request) {
      this.lastRequest = request;
    }
    this.requests.next(request);
  }

  private fetch(request: HotelRequest): Observable<Outcome> {
    this.state.set({ status: 'loading' });
    return this.api.hotel(request.id, request.stay).pipe(
      map((lookup): Outcome => ({ lookup })),
      catchError((error: unknown) => of<Outcome>({ error })),
    );
  }

  private settle(outcome: Outcome): void {
    if ('error' in outcome) {
      const invalid = outcome.error instanceof HttpErrorResponse && outcome.error.status === 400;
      this.state.set({ status: 'error', error: invalid ? 'invalid' : 'unavailable' });
      return;
    }
    if (!outcome.lookup.found) {
      this.state.set({ status: 'notFound' });
      this.hotel.set(undefined);
      this.titles.clearRefinement();
      return;
    }
    const view = outcome.lookup.view;
    this.state.set({ status: 'ready', view });
    this.hotel.set(view.hotel);
    this.titles.refine('title.hotelNamed', { name: view.hotel.name });
  }
}
