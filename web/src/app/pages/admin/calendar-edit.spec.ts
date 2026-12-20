import { FormControl } from '@angular/forms';
import { MAX_TOTAL, editErrorOf, nightIn, nightsOf } from './calendar-edit';

describe('calendar bulk edit helpers', () => {
  it('nightsOf lists every night, both ends included, across months and years', () => {
    expect(nightsOf('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(nightsOf('2028-02-28', '2028-03-01')).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
    expect(nightsOf('2026-12-30', '2026-12-30')).toEqual(['2026-12-30']);
    expect(nightsOf('2026-12-30', '2026-12-29')).toEqual([]);
  });

  it('nightIn wants a real date inside the window, both ends included', () => {
    const validator = nightIn(() => ({ first: '2026-12-18', last: '2027-06-15' }));
    const check = (value: unknown) => new FormControl(value, validator).errors;
    expect(check('')).toEqual({ required: true });
    expect(check(null)).toEqual({ required: true });
    expect(check('2026-02-30')).toEqual({ date: true });
    expect(check(20261218)).toEqual({ date: true });
    expect(check('2026-12-17')).toEqual({ window: true });
    expect(check('2027-06-16')).toEqual({ window: true });
    expect(check('2026-12-18')).toBeNull();
    expect(check('2027-06-15')).toBeNull();
  });

  it('editErrorOf picks the first error and says the bounds of its field', () => {
    expect(editErrorOf(null, 'rooms')).toBeUndefined();
    expect(editErrorOf({ server: 'x' }, 'rooms')).toBeUndefined();
    expect(editErrorOf({ required: true, window: true }, 'date')).toEqual({ key: 'admin.calendar.edit.errors.required' });
    expect(editErrorOf({ range: { min: 0, max: MAX_TOTAL } }, 'rooms')).toEqual({
      key: 'admin.calendar.edit.errors.rooms',
      params: { max: MAX_TOTAL },
    });
    expect(editErrorOf({ whole: true }, 'rooms')).toEqual({
      key: 'admin.calendar.edit.errors.rooms',
      params: { max: MAX_TOTAL },
    });
    expect(editErrorOf({ range: {} }, 'price')).toEqual({ key: 'admin.calendar.edit.errors.price' });
    expect(editErrorOf({ decimals: { places: 2 } }, 'price')).toEqual({
      key: 'admin.calendar.edit.errors.decimals',
      params: { places: 2 },
    });
  });
});
