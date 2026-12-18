import { FormControl } from '@angular/forms';
import { amenityList, fieldErrorOf, maxDecimals, maxText, numberIn, requiredText } from './hotel-validators';

const check = (validator: Parameters<typeof FormControl.prototype.setValidators>[0], value: unknown) =>
  new FormControl(value, validator).errors;

describe('hotel validators', () => {
  it('requiredText refuses empty and blank text', () => {
    expect(check(requiredText, '')).toEqual({ required: true });
    expect(check(requiredText, '   ')).toEqual({ required: true });
    expect(check(requiredText, null)).toEqual({ required: true });
    expect(check(requiredText, ' a ')).toBeNull();
  });

  it('maxText counts the trimmed text', () => {
    expect(check(maxText(3), '  abc  ')).toBeNull();
    expect(check(maxText(3), 'abcd')).toEqual({ tooLong: { max: 3 } });
  });

  it('numberIn accepts empty, refuses out of range and, when whole, fractions', () => {
    const stars = numberIn(1, 5, { whole: true });
    expect(check(stars, null)).toBeNull();
    expect(check(stars, 1)).toBeNull();
    expect(check(stars, 5)).toBeNull();
    expect(check(stars, 0)).toEqual({ range: { min: 1, max: 5 } });
    expect(check(stars, 6)).toEqual({ range: { min: 1, max: 5 } });
    expect(check(stars, 2.5)).toEqual({ whole: true });
    expect(check(numberIn(-90, 90), -90)).toBeNull();
    expect(check(numberIn(-90, 90), 90.000001)).toEqual({ range: { min: -90, max: 90 } });
  });

  it('maxDecimals allows up to 6 decimal places', () => {
    const six = maxDecimals(6);
    expect(check(six, null)).toBeNull();
    expect(check(six, 34.123456)).toBeNull();
    expect(check(six, -179.999999)).toBeNull();
    expect(check(six, 34.1234567)).toEqual({ decimals: { places: 6 } });
    expect(check(six, 1e-7)).toEqual({ decimals: { places: 6 } });
  });

  it('amenityList caps the count and the length of each, ignoring blanks', () => {
    const list = amenityList(50, 50);
    expect(check(list, [])).toBeNull();
    expect(check(list, Array.from({ length: 50 }, (_, i) => `a${i}`))).toBeNull();
    expect(check(list, Array.from({ length: 51 }, (_, i) => `a${i}`))).toEqual({ tooMany: { max: 50 } });
    expect(check(list, [...Array.from({ length: 50 }, (_, i) => `a${i}`), '  '])).toBeNull();
    expect(check(list, ['x'.repeat(51)])).toEqual({ itemTooLong: { max: 50 } });
  });

  it('fieldErrorOf puts a server message first, then the client checks', () => {
    expect(fieldErrorOf(null)).toBeUndefined();
    expect(fieldErrorOf({ unknown: true })).toBeUndefined();
    expect(fieldErrorOf({ required: true, server: 'taken' })).toEqual({ server: 'taken' });
    expect(fieldErrorOf({ tooLong: { max: 200 } })).toEqual({
      key: 'admin.hotelForm.errors.tooLong',
      params: { max: 200 },
    });
    expect(fieldErrorOf({ whole: true })).toEqual({ key: 'admin.hotelForm.errors.whole', params: undefined });
    expect(fieldErrorOf({ notNumber: true, range: { min: 1, max: 5 } })).toEqual({
      key: 'admin.hotelForm.errors.notNumber',
      params: undefined,
    });
  });
});
