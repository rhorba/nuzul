import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidatorFn } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SkeletonModule } from 'primeng/skeleton';
import { TableModule } from 'primeng/table';
import { Observable, Subscription, catchError, concat, defer, ignoreElements, of, throwError } from 'rxjs';
import {
  AdminApi,
  AdminConflictError,
  AdminNotFoundError,
  AdminValidationError,
  CalendarNight,
} from '../../core/api/admin.api';
import { Lang, LanguageService } from '../../core/i18n/language.service';
import { BOOKING_WINDOW_DAYS, addDays, todayIn } from '../../search/search-criteria';
import { formatDateRange, formatMad, formatNight } from '../../search/stay-format';
import {
  EditError,
  MAX_PRICE_MAD,
  MAX_TOTAL,
  MIN_PRICE_MAD,
  PRICE_DECIMALS,
  editErrorOf,
  nightIn,
  nightsOf,
} from './calendar-edit';
import { maxDecimals, numberIn } from './hotel-validators';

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
  /** Named by the last save the API refused for going below the rooms reserved. */
  readonly belowReserved: boolean;
}

/** The INVENTORY_BELOW_RESERVED code of a 409 on the totals: nothing was saved. */
export const INVENTORY_BELOW_RESERVED = 'INVENTORY_BELOW_RESERVED';

/** Why a save (or its prices) did not go through: dates outside the window (400), a conflict (409), anything else. */
export type SaveReason = 'window' | 'conflict' | 'failed';

/**
 * What the last bulk save came to. belowReserved: the totals were refused, nothing saved (nights: the refused ISO
 * dates). notSaved: nothing saved; partial: the rooms were saved, the prices were not.
 */
export type SaveOutcome =
  | { readonly kind: 'saved'; readonly first: string; readonly last: string }
  | { readonly kind: 'belowReserved'; readonly nights: readonly string[] }
  | { readonly kind: 'notSaved' | 'partial'; readonly reason: SaveReason };

/** The bulk edit's fields, in the order it shows them (the first invalid one gets focus). */
const EDIT_FIELDS = ['first', 'last', 'rooms', 'price'] as const;
type EditField = (typeof EDIT_FIELDS)[number];

/** The rates call failed after the totals went through. */
class RatesFailed {
  constructor(readonly error: unknown) {}
}

/** The booking window's nights, both included: [today, today + 179]. */
function windowFrom(today: string): { readonly first: string; readonly last: string } {
  return { first: today, last: addDays(today, BOOKING_WINDOW_DAYS - 1) };
}

/** The dates are checked against the window of the moment, not of the last load. */
const currentWindow = () => windowFrom(todayIn());

function reasonOf(error: unknown): SaveReason {
  if (error instanceof AdminValidationError) {
    return 'window';
  }
  return error instanceof AdminConflictError ? 'conflict' : 'failed';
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
 * for each night of the booking window, 90 nights a page. The bulk edit above the grid sets the rooms for sale and/or
 * the price of a range of nights: totals first, then rates (each all or nothing), then the grid loads again.
 */
@Component({
  selector: 'app-admin-calendar-page',
  imports: [
    NgTemplateOutlet,
    ReactiveFormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    InputTextModule,
    MessageModule,
    SkeletonModule,
    TableModule,
  ],
  templateUrl: './admin-calendar.page.html',
  styleUrl: './admin-calendar.page.scss',
})
export class AdminCalendarPage {
  private readonly api = inject(AdminApi);
  private readonly language = inject(LanguageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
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
    const refused = this.refused();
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
        belowReserved: refused.has(n.night),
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

  // --- Bulk edit ---------------------------------------------------------------------------------------------------

  protected readonly maxTotal = MAX_TOTAL;
  protected readonly minPrice = MIN_PRICE_MAD;
  protected readonly maxPrice = MAX_PRICE_MAD;
  /** The booking window as the date fields offer it: [today, today + 179], both included (today of the last load). */
  protected readonly window = computed(() => windowFrom(this.today()));
  protected readonly windowLabel = computed(() => {
    const { first, last } = this.window();
    return { first: formatNight(first, this.lang()), last: formatNight(last, this.lang()) };
  });

  /** A save on its way: the button is disabled and further submits are ignored. */
  protected readonly saving = signal(false);
  /** Submitted at least once: every field's error shows, touched or not. */
  protected readonly submitted = signal(false);
  protected readonly outcome = signal<SaveOutcome | undefined>(undefined);
  /** Nights the API refused for going below the rooms reserved, marked in the grid. */
  private readonly refused = signal<ReadonlySet<string>>(new Set());

  /** The refused nights as the message lists them: the date, and the rooms reserved when the page shown has it. */
  protected readonly refusedNights = computed(() => {
    // Read only while the message shows, i.e. after a belowReserved outcome
    const outcome = this.outcome();
    const refused = outcome?.kind === 'belowReserved' ? outcome.nights : [];
    const lang = this.lang();
    const reserved = new Map(this.nights().map((n) => [n.night, n.reserved]));
    return refused.map((night) => ({ night, label: formatNight(night, lang), reserved: reserved.get(night) }));
  });

  protected readonly savedLabel = computed(() => {
    const outcome = this.outcome();
    return outcome?.kind === 'saved' ? formatDateRange(outcome.first, outcome.last, this.lang()) : '';
  });

  /** Number text the browser could not read (validity.badInput): its null is not "empty". */
  private readonly badInput = new Set<EditField>();
  private readonly readable =
    (field: EditField): ValidatorFn =>
    () =>
      this.badInput.has(field) ? { notNumber: true } : null;

  /** The last night: in the window, and not before the first one. */
  private readonly notBeforeFirst: ValidatorFn = (control: AbstractControl) => {
    const first: unknown = this.form?.controls.first.value;
    const last: unknown = control.value;
    return typeof first === 'string' && typeof last === 'string' && first !== '' && last !== '' && last < first
      ? { beforeFirst: true }
      : null;
  };

  /** At least one of rooms and price: a save that changes nothing is refused before it is sent. */
  private readonly somethingToSet: ValidatorFn = (group) => {
    const { rooms, price } = (group as FormGroup).getRawValue() as { rooms: unknown; price: unknown };
    const empty = (v: unknown) => v === null || v === undefined || v === '';
    return empty(rooms) && empty(price) && !this.badInput.has('rooms') && !this.badInput.has('price')
      ? { nothingToSet: true }
      : null;
  };

  protected readonly form = new FormGroup(
    {
      first: new FormControl('', { nonNullable: true, validators: [nightIn(currentWindow)] }),
      last: new FormControl('', { nonNullable: true, validators: [nightIn(currentWindow), this.notBeforeFirst] }),
      rooms: new FormControl<number | null>(null, [this.readable('rooms'), numberIn(0, MAX_TOTAL, { whole: true })]),
      price: new FormControl<number | null>(null, [
        this.readable('price'),
        numberIn(MIN_PRICE_MAD, MAX_PRICE_MAD),
        maxDecimals(PRICE_DECIMALS),
      ]),
      refundable: new FormControl(true, { nonNullable: true }),
    },
    { validators: this.somethingToSet },
  );

  constructor() {
    this.loadName();
    this.load();
    // Another range: the refused nights of the last one no longer apply, nor its message
    const { first, last } = this.form.controls;
    first.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      last.updateValueAndValidity({ emitEvent: false });
      this.rangeChanged();
    });
    last.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.rangeChanged());
  }

  /** The error to show under a field: after it was touched or the form submitted. */
  protected errorOf(field: EditField): EditError | undefined {
    const control = this.form.controls[field];
    if (!control.invalid || !(control.touched || this.submitted())) {
      return undefined;
    }
    const error = editErrorOf(control.errors, field === 'first' || field === 'last' ? 'date' : field);
    if (error?.key !== 'admin.calendar.edit.errors.window') {
      return error;
    }
    const lang = this.lang();
    const { first, last } = currentWindow();
    return { ...error, params: { first: formatNight(first, lang), last: formatNight(last, lang) } };
  }

  /** Rooms and price both left empty, once submitted. */
  protected readonly nothingToSet = () => this.submitted() && this.form.hasError('nothingToSet');

  protected describedBy(field: EditField, hint = false): string | null {
    const ids = [
      hint ? `calendar-edit-${field}-hint` : '',
      this.errorOf(field) ? `calendar-edit-${field}-error` : '',
      (field === 'rooms' || field === 'price') && this.nothingToSet() ? 'calendar-edit-nothing-error' : '',
    ].filter(Boolean);
    return ids.length > 0 ? ids.join(' ') : null;
  }

  /** On each input of a number field: notes whether the browser could read it, and checks the form again. */
  protected checkNumber(field: 'rooms' | 'price', event: Event): void {
    if ((event.target as HTMLInputElement).validity?.badInput === true) {
      this.badInput.add(field);
    } else {
      this.badInput.delete(field);
    }
    this.form.controls[field].updateValueAndValidity();
  }

  protected submit(): void {
    if (this.saving()) {
      return;
    }
    this.submitted.set(true);
    this.outcome.set(undefined);
    // The window may have moved since the dates were typed (a new day in Casablanca): checked against today's
    this.form.controls.first.updateValueAndValidity({ emitEvent: false });
    this.form.controls.last.updateValueAndValidity({ emitEvent: false });
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.focusFirstInvalid();
      return;
    }
    this.save();
  }

  private save(): void {
    const { first, last, rooms, price, refundable } = this.form.getRawValue();
    const nights = nightsOf(first, last);
    const totals: Observable<void> =
      rooms === null ? of(undefined) : this.api.setTotals(this.roomTypeId, nights.map((night) => ({ night, total: rooms })));
    // Asked for only once the rooms went through: a refused total stops the whole save
    const rates: Observable<void> =
      price === null
        ? of(undefined)
        : defer(() =>
            this.api.setRates(
              this.roomTypeId,
              nights.map((night) => ({ night, priceMad: price, refundable })),
            ),
          ).pipe(catchError((error: unknown) => throwError(() => (rooms === null ? error : new RatesFailed(error)))));
    this.saving.set(true);
    // Leaving the page mid-save cancels what is left (takeUntilDestroyed): rooms already sent stay, prices are not sent
    concat(totals.pipe(ignoreElements()), rates.pipe(ignoreElements()))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        complete: () => {
          this.saving.set(false);
          this.refused.set(new Set());
          this.outcome.set({ kind: 'saved', first, last });
          this.reload();
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.saveFailed(error);
        },
      });
  }

  private saveFailed(error: unknown): void {
    if (error instanceof RatesFailed) {
      // The rooms are saved: the grid shows them, the message says the prices are not
      this.refused.set(new Set());
      this.outcome.set({ kind: 'partial', reason: reasonOf(error.error) });
      this.reload();
      return;
    }
    if (error instanceof AdminConflictError && error.code === INVENTORY_BELOW_RESERVED) {
      this.refused.set(new Set(error.nights));
      this.outcome.set({ kind: 'belowReserved', nights: error.nights });
      // Guests most likely reserved since the page loaded: the counts listed and shown come from a fresh load (the
      // marks and the message stay through it)
      this.reload();
      return;
    }
    const reason = reasonOf(error);
    this.outcome.set({ kind: 'notSaved', reason });
    // Out of the window or a conflict: what the grid shows may be out of date too
    if (reason !== 'failed') {
      this.reload();
    }
  }

  private rangeChanged(): void {
    if (this.refused().size > 0 || this.outcome()?.kind === 'belowReserved') {
      this.refused.set(new Set());
      this.outcome.set(undefined);
    }
  }

  private focusFirstInvalid(): void {
    // No field of its own invalid: the form wants rooms or a price
    const field = EDIT_FIELDS.find((name) => this.form.controls[name].invalid) ?? 'rooms';
    afterNextRender(
      { write: () => this.host.nativeElement.ownerDocument.getElementById(`calendar-edit-${field}`)?.focus() },
      { injector: this.injector },
    );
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
