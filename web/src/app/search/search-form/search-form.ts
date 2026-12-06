import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DatePickerModule } from 'primeng/datepicker';
import { InputNumberModule } from 'primeng/inputnumber';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { SearchApi } from '../../core/api/search.api';
import {
  BOOKING_WINDOW_DAYS,
  CriteriaError,
  MAX_GUESTS,
  MAX_NIGHTS,
  MAX_ROOMS,
  SearchCriteria,
  StayCriteria,
  addDays,
  parseCriteria,
  parseStay,
  toQueryParams,
  todayIn,
} from '../search-criteria';

/** A local-midnight Date for an ISO calendar day (what the date picker works with). */
export function dateFromIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** The ISO calendar day of a date picker value (local fields, never toISOString: that would shift by the offset). */
export function isoFromDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

type CitiesState = { status: 'loading' } | { status: 'ready'; cities: string[] } | { status: 'error' };

/**
 * City, stay dates, guests and rooms; submitting navigates to /search with the criteria in the URL. Validation is
 * the same parseCriteria the results page uses, so the form never sends what the results page would refuse.
 * With `stayOnly` (hotel page) it edits the stay alone: no city, validated by parseStay, emitted as `stayChange`.
 */
@Component({
  selector: 'app-search-form',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DatePickerModule,
    InputNumberModule,
    MessageModule,
    SelectModule,
  ],
  templateUrl: './search-form.html',
  styleUrl: './search-form.scss',
})
export class SearchForm implements OnInit {
  private readonly api = inject(SearchApi);
  private readonly router = inject(Router);

  /** Prefill (the results page passes the current search); filters in it are kept on submit. */
  readonly initial = input<SearchCriteria | undefined>(undefined);
  /** Hotel page mode: dates, guests and rooms only; submitting emits the stay instead of navigating. */
  readonly stayOnly = input(false);
  /** Prefill in stay-only mode. */
  readonly stay = input<StayCriteria | undefined>(undefined);
  readonly stayChange = output<StayCriteria>();

  protected readonly maxGuests = MAX_GUESTS;
  protected readonly maxRooms = MAX_ROOMS;
  protected readonly today = todayIn();
  protected readonly minDate = dateFromIso(this.today);

  protected readonly cities = signal<CitiesState>({ status: 'loading' });
  protected readonly error = signal<CriteriaError | undefined>(undefined);

  protected readonly form = new FormGroup({
    city: new FormControl<string | null>(null),
    dates: new FormControl<(Date | null)[] | null>(null),
    guests: new FormControl<number | null>(2),
    rooms: new FormControl<number | null>(1),
  });

  private readonly dates = toSignal(this.form.controls.dates.valueChanges, { initialValue: null });

  /** While only the arrival is picked, the departure is limited to MAX_NIGHTS later; else to the window's end. */
  protected readonly maxDate = computed(() => {
    const [start, end] = this.dates() ?? [];
    if (start && !end) {
      return dateFromIso(addDays(isoFromDate(start), MAX_NIGHTS));
    }
    return dateFromIso(addDays(this.today, BOOKING_WINDOW_DAYS - 1 + MAX_NIGHTS));
  });

  ngOnInit(): void {
    if (this.stayOnly()) {
      this.prefill(this.stay());
      return;
    }
    this.prefill(this.initial());
    this.loadCities();
  }

  protected loadCities(): void {
    this.cities.set({ status: 'loading' });
    this.api.cities().subscribe({
      next: (cities) => this.cities.set({ status: 'ready', cities }),
      error: () => this.cities.set({ status: 'error' }),
    });
  }

  protected submit(): void {
    const { city, dates, guests, rooms } = this.form.getRawValue();
    const [start, end] = dates ?? [];
    const kept = this.initial();
    const params = {
      ...(kept && toQueryParams(kept)),
      city: city ?? '',
      checkIn: start ? isoFromDate(start) : '',
      checkOut: end ? isoFromDate(end) : '',
      guests: String(guests ?? ''),
      rooms: String(rooms ?? ''),
    };
    if (this.stayOnly()) {
      this.submitStay(params);
      return;
    }
    const result = parseCriteria(params, todayIn());
    if (!result.ok) {
      this.error.set(result.error);
      return;
    }
    this.error.set(undefined);
    void this.router.navigate(['/search'], { queryParams: toQueryParams(result.criteria) });
  }

  private submitStay(params: Record<string, string>): void {
    const result = parseStay(params, todayIn());
    if (!result.ok) {
      this.error.set(result.error);
      return;
    }
    this.error.set(undefined);
    this.stayChange.emit(result.stay);
  }

  private prefill(criteria: (StayCriteria & { readonly city?: string }) | undefined): void {
    if (!criteria) {
      return;
    }
    this.form.setValue({
      city: criteria.city ?? null,
      dates: [dateFromIso(criteria.checkIn), dateFromIso(criteria.checkOut)],
      guests: criteria.guests,
      rooms: criteria.rooms,
    });
  }
}
