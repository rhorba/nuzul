import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

/**
 * Client checks that mirror the API's HotelRequest / UpdateHotelRequest, so the admin hears about a mistake before
 * the round trip. Text is checked as it will be sent: trimmed.
 */

const text = (control: AbstractControl): string => (typeof control.value === 'string' ? control.value.trim() : '');
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Not blank once trimmed. */
export const requiredText: ValidatorFn = (control) => (text(control) === '' ? { required: true } : null);

/** At most `max` characters once trimmed. */
export function maxText(max: number): ValidatorFn {
  return (control) => (text(control).length > max ? { tooLong: { max } } : null);
}

/** Empty, or a number from `min` to `max` (with `whole`: an integer). */
export function numberIn(min: number, max: number, options: { whole?: boolean } = {}): ValidatorFn {
  return (control) => {
    const value: unknown = control.value;
    if (value === null || value === undefined || value === '') {
      return null;
    }
    if (!isNumber(value) || value < min || value > max) {
      return { range: { min, max } };
    }
    if (options.whole && !Number.isInteger(value)) {
      return { whole: true };
    }
    return null;
  };
}

/** Empty, or a number with at most `places` decimal places (the API's NUMERIC(9,6) coordinates). */
export function maxDecimals(places: number): ValidatorFn {
  const scale = 10 ** places;
  return (control) => {
    const value: unknown = control.value;
    if (!isNumber(value)) {
      return null;
    }
    const scaled = value * scale;
    return Math.abs(scaled - Math.round(scaled)) > 1e-6 ? { decimals: { places } } : null;
  };
}

/** At most `maxItems` amenities, each at most `maxLength` characters (blank ones are dropped on submit). */
export function amenityList(maxItems: number, maxLength: number): ValidatorFn {
  return (control): ValidationErrors | null => {
    const items = Array.isArray(control.value) ? (control.value as unknown[]) : [];
    const kept = items.filter((item) => typeof item === 'string' && item.trim() !== '') as string[];
    if (kept.length > maxItems) {
      return { tooMany: { max: maxItems } };
    }
    if (kept.some((item) => item.trim().length > maxLength)) {
      return { itemTooLong: { max: maxLength } };
    }
    return null;
  };
}

/** The message key and parameters of a control's first error; a server message is shown as it came. */
export interface FieldError {
  readonly key?: string;
  readonly params?: Record<string, number>;
  readonly server?: string;
}

const ORDER = ['server', 'required', 'notNumber', 'tooLong', 'range', 'whole', 'decimals', 'tooMany', 'itemTooLong'] as const;

export function fieldErrorOf(errors: ValidationErrors | null): FieldError | undefined {
  if (!errors) {
    return undefined;
  }
  const code = ORDER.find((c) => Object.hasOwn(errors, c));
  if (!code) {
    return undefined;
  }
  if (code === 'server') {
    return { server: String(errors['server']) };
  }
  const detail: unknown = errors[code];
  const params = detail && typeof detail === 'object' ? (detail as Record<string, number>) : undefined;
  return { key: `admin.hotelForm.errors.${code}`, params };
}
