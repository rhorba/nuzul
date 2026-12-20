import { ValidationErrors, ValidatorFn } from '@angular/forms';
import { addDays, isIsoDate, nightsBetween } from '../../search/search-criteria';

/**
 * The calendar's bulk edit (story 5.2): client checks that mirror the API's InventoryNightRequest / RateNightRequest
 * and BookingWindow, so the admin hears about a mistake before the round trip.
 */

/** The API's InventoryChange.MAX_TOTAL: rooms for sale on one night at most. */
export const MAX_TOTAL = 1000;
/** The API's RateNightRequest: @Digits(integer = 8, fraction = 2), @DecimalMin("0.01"). */
export const MIN_PRICE_MAD = 0.01;
export const MAX_PRICE_MAD = 99_999_999.99;
export const PRICE_DECIMALS = 2;

/** Every night from `first` to `last`, both included (ISO dates, ascending); empty when last is before first. */
export function nightsOf(first: string, last: string): string[] {
  const count = nightsBetween(first, last) + 1;
  return Array.from({ length: Math.max(count, 0) }, (_, i) => addDays(first, i));
}

/**
 * A night of the booking window [first, last] (both included): required, a real date, inside. `window` is read on
 * every check, as the window moves when Casablanca's day turns.
 */
export function nightIn(window: () => { readonly first: string; readonly last: string }): ValidatorFn {
  return (control): ValidationErrors | null => {
    const value: unknown = control.value;
    if (value === null || value === undefined || value === '') {
      return { required: true };
    }
    if (typeof value !== 'string' || !isIsoDate(value)) {
      return { date: true };
    }
    const { first, last } = window();
    return value < first || value > last ? { window: true } : null;
  };
}

/** The message key and parameters of a bulk-edit field's first error. */
export interface EditError {
  readonly key: string;
  readonly params?: Record<string, string | number>;
}

const ORDER = ['required', 'notNumber', 'date', 'window', 'beforeFirst', 'range', 'whole', 'decimals'] as const;

/** `field` picks the message of a range error: rooms and price say their own bounds. */
export function editErrorOf(errors: ValidationErrors | null, field: 'rooms' | 'price' | 'date'): EditError | undefined {
  if (!errors) {
    return undefined;
  }
  const code = ORDER.find((c) => Object.hasOwn(errors, c));
  switch (code) {
    case undefined:
      return undefined;
    case 'range':
    case 'whole':
      return field === 'price'
        ? { key: 'admin.calendar.edit.errors.price' }
        : { key: 'admin.calendar.edit.errors.rooms', params: { max: MAX_TOTAL } };
    case 'decimals':
      return { key: 'admin.calendar.edit.errors.decimals', params: { places: PRICE_DECIMALS } };
    default:
      return { key: `admin.calendar.edit.errors.${code}` };
  }
}
