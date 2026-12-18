import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { SkeletonModule } from 'primeng/skeleton';
import { TableModule } from 'primeng/table';
import { Subscription } from 'rxjs';
import { AdminApi, AdminNotFoundError, AdminValidationError, CalendarNight } from '../../core/api/admin.api';
import { Lang, LanguageService } from '../../core/i18n/language.service';
import { BOOKING_WINDOW_DAYS, addDays, todayIn } from '../../search/search-criteria';
import { formatDateRange, formatMad, formatNight } from '../../search/stay-format';

/** Nights per page: the booking window (180 nights) in two pages. */
export const PAGE_NIGHTS = 90;
const PAGES = BOOKING_WINDOW_DAYS / PAGE_NIGHTS;

/** Skeleton rows while a page of nights loads. */
const SKELETON_ROWS = 8;

/** outOfWindow: the API refused the range (400), e.g. Casablanca's day turned since it was worked out. */
export interface CalendarState {
  readonly status: 'loading' | 'ready' | 'error' | 'outOfWindow' | 'notFound';
}

/** One night as the grid shows it. available is null when the night has no inventory. */
export interface CalendarRow {
  readonly night: string;
  readonly label: string;
  readonly total: number | null;
  readonly reserved: number;
  readonly available: number | null;
  readonly price: string | null;
  readonly refundable: boolean | null;
  readonly soldOut: boolean;
}

function failure(error: unknown): CalendarState['status'] {
  if (error instanceof AdminNotFoundError) {
    return 'notFound';
  }
  return error instanceof AdminValidationError ? 'outOfWindow' : 'error';
}

const trackByNight = (_index: number, row: CalendarRow): string => row.night;

/**
 * /admin/hotels/:hotelId/room-types/:roomTypeId/calendar (story 5.2): rooms, reservations and prices of one room type
 * for each night of the booking window, 90 nights a page. Read-only here; the bulk edit calls reload() after a save.
 */
@Component({
  selector: 'app-admin-calendar-page',
  imports: [RouterLink, TranslocoPipe, ButtonModule, SkeletonModule, TableModule],
  templateUrl: './admin-calendar.page.html',
  styleUrl: './admin-calendar.page.scss',
})
export class AdminCalendarPage {
  private readonly api = inject(AdminApi);
  private readonly language = inject(LanguageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly params = inject(ActivatedRoute).snapshot.paramMap;
  protected readonly hotelId = this.params.get('hotelId')!;
  private readonly roomTypeId = this.params.get('roomTypeId')!;
  /** The window's first night (a Casablanca date), worked out again on every load: the day may turn meanwhile. */
  private readonly today = signal(todayIn());
  private loading: Subscription | undefined;

  protected readonly trackByNight = trackByNight;
  protected readonly skeletons = Array.from({ length: SKELETON_ROWS }, (_, i) => i);
  protected readonly state = signal<CalendarState>({ status: 'loading' });
  /** 0: nights 1 to 90; 1: nights 91 to 180. */
  protected readonly page = signal(0);
  /** From the room types list; null until (or unless) it names this room type. */
  protected readonly roomTypeName = signal<string | null>(null);

  /** The nights of the page shown, as the API sent them (empty while loading or after a failure). */
  readonly nights = signal<readonly CalendarNight[]>([]);

  private readonly lang = computed(() => this.language.active() as Lang);

  /** [from, to) of the page shown, as ISO dates. */
  protected readonly range = computed(() => {
    const from = addDays(this.today(), this.page() * PAGE_NIGHTS);
    return { from, to: addDays(from, PAGE_NIGHTS) };
  });

  /** "18 Dec – 17 Mar": the page's first and last night. */
  protected readonly pageLabel = computed(() => {
    const { from, to } = this.range();
    return formatDateRange(from, addDays(to, -1), this.lang());
  });

  protected readonly hasPrevious = computed(() => this.page() > 0);
  protected readonly hasNext = computed(() => this.page() < PAGES - 1);

  protected readonly rows = computed<readonly CalendarRow[]>(() => {
    const lang = this.lang();
    return this.nights().map((n) => {
      // Not set is null, but read undefined the same: it is never a number
      const total = n.total ?? null;
      const priceMad = n.priceMad ?? null;
      const available = total === null ? null : total - n.reserved;
      return {
        night: n.night,
        label: formatNight(n.night, lang),
        total,
        reserved: n.reserved,
        available,
        price: priceMad === null ? null : formatMad(priceMad, lang),
        refundable: n.refundable ?? null,
        soldOut: available !== null && available <= 0,
      };
    });
  });

  /** The page's live status: loads and failures. */
  protected readonly status = computed(() => {
    switch (this.state().status) {
      case 'loading':
        return 'admin.calendar.loading';
      case 'error':
        return 'admin.calendar.unavailable';
      case 'outOfWindow':
        return 'admin.calendar.outOfWindow';
      case 'notFound':
        return 'admin.calendar.notFound';
      default:
        return undefined;
    }
  });

  constructor() {
    this.loadName();
    this.load();
  }

  /** Loads the page shown again (after a save). */
  reload(): void {
    this.load();
  }

  protected retry(): void {
    this.load();
  }

  protected previous(): void {
    if (this.hasPrevious()) {
      this.page.update((p) => p - 1);
      this.load();
    }
  }

  protected next(): void {
    if (this.hasNext()) {
      this.page.update((p) => p + 1);
      this.load();
    }
  }

  private load(): void {
    // An answer for a page the admin already left (or an older reload) must not land on the one shown
    this.loading?.unsubscribe();
    this.state.set({ status: 'loading' });
    this.nights.set([]);
    // Past midnight in Casablanca yesterday has left the window: the page keeps its index, its dates move on
    this.today.set(todayIn());
    const { from, to } = this.range();
    this.loading = this.api
      .calendar(this.roomTypeId, from, to)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (nights) => {
          this.nights.set(nights);
          this.state.set({ status: 'ready' });
        },
        error: (error: unknown) => this.state.set({ status: failure(error) }),
      });
  }

  /** The heading's room type name, from the call the room types page makes; a failure leaves the plain heading. */
  private loadName(): void {
    this.api
      .listRoomTypes(this.hotelId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (roomTypes) => this.roomTypeName.set(roomTypes.find((r) => r.id === this.roomTypeId)?.name ?? null),
        error: () => undefined,
      });
  }
}
