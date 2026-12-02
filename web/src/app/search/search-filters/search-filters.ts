import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, FormRecord, ReactiveFormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { InputNumberModule } from 'primeng/inputnumber';
import { MessageModule } from 'primeng/message';
import { debounceTime, merge } from 'rxjs';
import { LanguageService } from '../../core/i18n/language.service';
import { AMENITIES } from '../amenities';
import { SearchCriteria } from '../search-criteria';

/** The optional part of a search: what the filters panel edits. */
export type Filters = Pick<SearchCriteria, 'minPrice' | 'maxPrice' | 'stars' | 'amenities'>;

export const NO_FILTERS: Filters = { stars: [], amenities: [] };

export const STAR_OPTIONS = [1, 2, 3, 4, 5] as const;

/** Typing a price waits this long for the next keystroke, so one search runs per price, not per digit. */
export const PRICE_DEBOUNCE_MS = 400;

/** Largest price the URL parser accepts (8 integer digits). */
const MAX_PRICE = 99_999_999;

export function hasFilters(filters: Filters): boolean {
  return (
    filters.minPrice !== undefined ||
    filters.maxPrice !== undefined ||
    filters.stars.length > 0 ||
    filters.amenities.length > 0
  );
}

function sameFilters(a: Filters, b: Filters): boolean {
  return (
    a.minPrice === b.minPrice &&
    a.maxPrice === b.maxPrice &&
    a.stars.join() === b.stars.join() &&
    a.amenities.join() === b.amenities.join()
  );
}

function checkboxes(keys: readonly (string | number)[]): FormRecord<FormControl<boolean>> {
  return new FormRecord(
    Object.fromEntries(keys.map((k) => [String(k), new FormControl(false, { nonNullable: true })])),
  );
}

/**
 * Price, stars and amenities. The URL is the state: the panel shows `criteria` and emits the filters the guest picks;
 * the page puts them in the URL, which comes back here as the new `criteria`. Checkboxes apply at once, prices after
 * a short pause in typing.
 */
@Component({
  selector: 'app-search-filters',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    CheckboxModule,
    InputNumberModule,
    MessageModule,
  ],
  templateUrl: './search-filters.html',
  styleUrl: './search-filters.scss',
})
export class SearchFilters {
  private readonly language = inject(LanguageService);

  readonly criteria = input.required<SearchCriteria>();
  readonly filtersChange = output<Filters>();

  protected readonly starOptions = STAR_OPTIONS;
  protected readonly amenityOptions = AMENITIES;
  protected readonly maxPrice = MAX_PRICE;

  /** Mobile only: the panel starts collapsed so the results come first; on desktop it is always shown (CSS). */
  protected readonly open = signal(false);
  protected readonly priceOrderError = signal(false);
  protected readonly locale = computed(() => (this.language.active() === 'en' ? 'en-GB' : 'fr-FR'));
  protected readonly anySet = computed(() => hasFilters(this.criteria()));

  protected readonly price = new FormGroup({
    min: new FormControl<number | null>(null),
    max: new FormControl<number | null>(null),
  });
  protected readonly stars = checkboxes(STAR_OPTIONS);
  protected readonly amenities = checkboxes(AMENITIES);

  constructor() {
    // Show what the URL says; emitEvent false so reflecting the URL never navigates again.
    effect(() => {
      const criteria = this.criteria();
      untracked(() => this.show(criteria));
    });
    merge(
      this.stars.valueChanges,
      this.amenities.valueChanges,
      this.price.valueChanges.pipe(debounceTime(PRICE_DEBOUNCE_MS)),
    )
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.apply());
  }

  protected toggle(): void {
    this.open.update((open) => !open);
  }

  protected clear(): void {
    this.priceOrderError.set(false);
    this.filtersChange.emit(NO_FILTERS);
  }

  private apply(): void {
    const { min, max } = this.price.getRawValue();
    if (min !== null && max !== null && min > max) {
      // The API refuses it; say so here rather than silently dropping both bounds.
      this.priceOrderError.set(true);
      return;
    }
    this.priceOrderError.set(false);
    const filters: Filters = {
      ...(min !== null && { minPrice: min }),
      ...(max !== null && { maxPrice: max }),
      stars: STAR_OPTIONS.filter((s) => this.stars.controls[String(s)].value),
      amenities: AMENITIES.filter((a) => this.amenities.controls[a].value),
    };
    // A debounced price firing after a checkbox already applied the same values must not navigate twice.
    if (!sameFilters(filters, this.criteria())) {
      this.filtersChange.emit(filters);
    }
  }

  private show(criteria: SearchCriteria): void {
    this.price.setValue(
      { min: criteria.minPrice ?? null, max: criteria.maxPrice ?? null },
      { emitEvent: false },
    );
    for (const s of STAR_OPTIONS) {
      this.stars.controls[String(s)].setValue(criteria.stars.includes(s), { emitEvent: false });
    }
    for (const a of AMENITIES) {
      this.amenities.controls[a].setValue(criteria.amenities.includes(a), { emitEvent: false });
    }
    this.priceOrderError.set(false);
  }
}
