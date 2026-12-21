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
import {
  HeldReservation,
  HoldRequest,
  ReservationFailure,
  ReservationApi,
} from '../../core/api/reservation.api';
import { HotelDetails, HotelLookup, HotelView, RoomTypeOffer, SearchApi } from '../../core/api/search.api';
import { AuthService } from '../../core/auth/auth.service';
import { I18nTitleStrategy } from '../../core/i18n/i18n-title.strategy';
import { Lang, LanguageService } from '../../core/i18n/language.service';
import { HoldKeyStore } from '../../reservation/hold-key-store';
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

/** The answer to a Reserve click, shown beside that room type and announced in the status. */
export interface ReserveNotice {
  readonly roomTypeId: string;
  readonly key: string;
  readonly severity: 'info' | 'warn' | 'error';
}

/**
 * How each failed hold ends. `end`: a retry would get the same answer, so the attempt (and its key) is over;
 * otherwise the key is kept and the next click re-sends it. `reload`: availability changed, show it again.
 */
const HOLD_FAILURES: Record<
  Exclude<ReservationFailure, 'unauthorized'>,
  { readonly key: string; readonly severity: ReserveNotice['severity']; readonly end?: true; readonly reload?: true }
> = {
  'sold-out': { key: 'hotel.reserveTaken', severity: 'warn', end: true, reload: true },
  'not-found': { key: 'hotel.reserveGone', severity: 'warn', end: true, reload: true },
  invalid: { key: 'hotel.reserveInvalid', severity: 'error', end: true },
  'key-reused': { key: 'hotel.reserveFailed', severity: 'error', end: true },
  'rate-limited': { key: 'hotel.reserveRateLimited', severity: 'warn' },
  'too-many-holds': { key: 'hotel.reserveTooManyHolds', severity: 'warn' },
  forbidden: { key: 'hotel.reserveGuestOnly', severity: 'info' },
  // Not answers to a hold; kept as "try again" so nothing is lost
  expired: { key: 'hotel.reserveUnavailable', severity: 'error' },
  'payment-failed': { key: 'hotel.reserveUnavailable', severity: 'error' },
  cancelled: { key: 'hotel.reserveUnavailable', severity: 'error' },
  unavailable: { key: 'hotel.reserveUnavailable', severity: 'error' },
};

/** Allowance for a client clock running ahead of the server when checking that a new hold has not already ended. */
export const HOLD_CLOCK_SKEW_MS = 30_000;

/** A 201 the hold page can use: still HELD, and not already past its end (allowing for clock skew). */
function isLiveHold(held: HeldReservation): boolean {
  const end = Date.parse(held.holdExpiresAt);
  return held.status === 'HELD' && Number.isFinite(end) && end + HOLD_CLOCK_SKEW_MS > Date.now();
}

/** What a hold answer is about: the hotel and what the hold sends (guests do not change it). */
function holdScopeOf(hotelId: string | undefined, request: HoldRequest): string {
  return [hotelId, request.checkIn, request.checkOut, request.rooms].join('|');
}

/** A room type the API just refused as sold out, shown as such whatever the (possibly cached) page says. */
function asSoldOut(roomType: RoomTypeOffer): RoomTypeOffer {
  const { roomTypeId, name, capacity, bedConfig, nights } = roomType;
  return { roomTypeId, name, capacity, bedConfig, nights, available: false, reason: 'SOLD_OUT' };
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
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);
  private readonly reservations = inject(ReservationApi);
  private readonly holdKeys = inject(HoldKeyStore);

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
  /** The room type whose hold is on its way; every Reserve click is ignored until it answers. */
  protected readonly reserving = signal<string | undefined>(undefined);
  protected readonly notice = signal<ReserveNotice | undefined>(undefined);
  /**
   * Room types a hold just found sold out, for the hotel and stay shown (cleared with any change of either). The
   * reload after a 409 may come from the API's short hotel-page cache and still call them available.
   */
  private readonly taken = signal<ReadonlySet<string>>(new Set());
  /** Photo URLs that failed to load: left out of the gallery rather than shown as a broken image. */
  private readonly brokenPhotos = signal<ReadonlySet<string>>(new Set());

  /** The hotel's photos that can be shown, the cover first. */
  protected readonly photos = computed(() => {
    const broken = this.brokenPhotos();
    return (this.hotel()?.photos ?? []).filter((url) => !broken.has(url));
  });

  protected readonly stay = computed(() => {
    const query = this.query();
    return query?.ok ? query.stay : undefined;
  });
  protected readonly view = computed(() => {
    const state = this.state();
    const view = state.status === 'ready' ? state.view : undefined;
    const taken = this.taken();
    if (!view || taken.size === 0) {
      return view;
    }
    return {
      ...view,
      roomTypes: view.roomTypes.map((rt) => (rt.available && taken.has(rt.roomTypeId) ? asSoldOut(rt) : rt)),
    };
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

  protected photoFailed(url: string): void {
    this.brokenPhotos.update((broken) => new Set([...broken, url]));
  }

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

    this.destroyRef.onDestroy(() => this.titles.clearRefinement());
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

  /**
   * Signed out: log in and come back to this hotel and stay (the guest clicks Reserve again; nothing is held on
   * return). Signed in without the guest role: say so, no request. A guest: hold with the attempt's idempotency key,
   * then the hold page.
   */
  protected reserve(roomType: RoomTypeOffer): void {
    const stay = this.stay();
    if (this.reserving() || !stay || !roomType.available) {
      return;
    }
    if (!this.auth.isAuthenticated()) {
      this.auth.login(this.router.url);
      return;
    }
    const roomTypeId = roomType.roomTypeId;
    if (!this.auth.hasRole('GUEST')) {
      this.notice.set({ roomTypeId, ...HOLD_FAILURES.forbidden });
      return;
    }
    const request: HoldRequest = { roomTypeId, checkIn: stay.checkIn, checkOut: stay.checkOut, rooms: stay.rooms };
    const scope = holdScopeOf(this.currentId, request);
    this.notice.set(undefined);
    this.reserving.set(roomTypeId);
    this.reservations
      .hold(request, this.holdKeys.keyFor(request))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        if (result.ok && !isLiveHold(result.value)) {
          // A replay of a hold that has ended: this attempt is over, the next click starts a new one
          this.holdKeys.clear(request);
          this.reserving.set(undefined);
          this.notice.set({ roomTypeId, key: 'hotel.reserveFailed', severity: 'error' });
          return;
        }
        if (result.ok) {
          this.holdKeys.clear(request);
          const done = () => this.reserving.set(undefined);
          void this.router.navigate(['/reservations', result.value.id, 'hold']).then(done, done);
          return;
        }
        this.reserving.set(undefined);
        if (result.failure === 'unauthorized') {
          // The token expired: sign in again; the key stays, so the next click replays any hold already made
          this.auth.login(this.router.url);
          return;
        }
        const outcome = HOLD_FAILURES[result.failure];
        if (outcome.end) {
          this.holdKeys.clear(request);
        }
        const shown = this.stay();
        if (!shown || holdScopeOf(this.currentId, { ...request, ...shown }) !== scope) {
          return; // the guest moved on to another hotel or stay meanwhile: this answer is about one no longer shown
        }
        if (result.failure === 'sold-out') {
          this.taken.update((ids) => new Set(ids).add(roomTypeId));
        }
        this.notice.set({ roomTypeId, key: outcome.key, severity: outcome.severity });
        if (outcome.reload) {
          this.retry();
        }
      });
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
    this.notice.set(undefined);
    this.taken.set(new Set());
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
