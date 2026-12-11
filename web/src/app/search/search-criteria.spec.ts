import { AMENITIES } from './amenities';
import {
  addDays,
  isIsoDate,
  nightsBetween,
  parseCriteria,
  parseStay,
  QueryParams,
  SearchCriteria,
  todayIn,
  toQueryParams,
  toStayParams,
} from './search-criteria';

const TODAY = '2026-12-01';
const stay = { city: 'Marrakech', checkIn: '2026-12-27', checkOut: '2026-12-30' };

function parse(params: QueryParams) {
  return parseCriteria(params, TODAY);
}

function ok(params: QueryParams): SearchCriteria {
  const result = parse(params);
  if (!result.ok) {
    throw new Error(`expected ok, got ${result.error}`);
  }
  return result.criteria;
}

describe('date helpers', () => {
  it('todayIn uses the booking time zone, not the browser', () => {
    // 23:30 UTC on Jul 1 is already Jul 2 in Casablanca (UTC+1 until Morocco's switch to permanent GMT on 2026-09-20) but still Jul 1 in New York.
    const now = new Date('2026-07-01T23:30:00Z');
    expect(todayIn('Africa/Casablanca', now)).toBe('2026-07-02');
    expect(todayIn('America/New_York', now)).toBe('2026-07-01');
    expect(todayIn()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it.each(['2026-12-01', '2028-02-29'])('accepts real date %s', (d) => expect(isIsoDate(d)).toBe(true));

  it.each(['2026-02-30', '2027-02-29', '2026-13-01', '26-12-01', '2026-12-1', '', 'x'])('rejects %s', (d) =>
    expect(isIsoDate(d)).toBe(false),
  );

  it('adds days across months and counts nights', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(nightsBetween('2026-12-27', '2026-12-30')).toBe(3);
    expect(nightsBetween('2027-03-27', '2027-03-30')).toBe(3);
  });
});

describe('parseCriteria', () => {
  it('parses a full query and defaults guests 2, rooms 1', () => {
    expect(ok(stay)).toEqual({ ...stay, guests: 2, rooms: 1, stars: [], amenities: [] });
  });

  it('keeps filters, cleaned and in a stable order', () => {
    const criteria = ok({
      ...stay,
      guests: '3',
      rooms: '2',
      minPrice: '300',
      maxPrice: '1250.50',
      stars: ['5', '3', '5', '9', 'x'],
      amenities: ['pool', 'wifi', 'pool', 'jacuzzi'],
    });
    expect(criteria).toEqual({
      ...stay,
      guests: 3,
      rooms: 2,
      minPrice: 300,
      maxPrice: 1250.5,
      stars: [3, 5],
      amenities: ['wifi', 'pool'],
    });
  });

  it('takes the first value of a repeated scalar and trims the city', () => {
    expect(ok({ ...stay, city: ['  Fès ', 'Rabat'] }).city).toBe('Fès');
  });

  it.each([
    [{ minPrice: '-1' }, {}],
    [{ minPrice: '1e3', maxPrice: '12.345' }, {}],
    [{ minPrice: '900', maxPrice: '100' }, {}],
    [{ maxPrice: '123456789' }, {}],
    [{ minPrice: '0' }, { minPrice: 0 }],
  ])('drops invalid prices %o', (prices, expected) => {
    const criteria = ok({ ...stay, ...prices });
    expect({ minPrice: criteria.minPrice, maxPrice: criteria.maxPrice }).toEqual({
      minPrice: undefined,
      maxPrice: undefined,
      ...expected,
    });
  });

  it('accepts check-in today and on the last day of the window', () => {
    expect(ok({ ...stay, checkIn: TODAY, checkOut: '2026-12-02' }).checkIn).toBe(TODAY);
    const last = addDays(TODAY, 179);
    expect(ok({ ...stay, checkIn: last, checkOut: addDays(last, 1) }).checkIn).toBe(last);
  });

  it('accepts exactly 30 nights', () => {
    expect(ok({ ...stay, checkOut: addDays(stay.checkIn, 30) }).checkOut).toBe('2027-01-26');
  });

  it('keeps at most ten amenities', () => {
    expect(ok({ ...stay, amenities: [...AMENITIES] }).amenities).toHaveLength(10);
  });

  it.each([
    [{ city: '' }, 'missingCity'],
    [{ city: '   ' }, 'missingCity'],
    [{ city: undefined }, 'missingCity'],
    [{ city: 'x'.repeat(101) }, 'missingCity'],
    [{ city: 'Fès\u0000' }, 'missingCity'],
    [{ checkIn: '2026-12-32' }, 'badDates'],
    [{ checkOut: undefined }, 'badDates'],
    [{ checkIn: '2026-11-30', checkOut: '2026-12-02' }, 'pastCheckIn'],
    [{ checkIn: addDays(TODAY, 180), checkOut: addDays(TODAY, 181) }, 'beyondWindow'],
    [{ checkOut: stay.checkIn }, 'checkOutNotAfterCheckIn'],
    [{ checkOut: '2026-12-20' }, 'checkOutNotAfterCheckIn'],
    [{ checkOut: addDays(stay.checkIn, 31) }, 'tooManyNights'],
    [{ guests: '0' }, 'badGuests'],
    [{ guests: '31' }, 'badGuests'],
    [{ guests: '2.5' }, 'badGuests'],
    [{ rooms: '0' }, 'badRooms'],
    [{ rooms: '10' }, 'badRooms'],
    [{ rooms: '-1' }, 'badRooms'],
  ])('rejects %o as %s', (override, error) => {
    expect(parse({ ...stay, ...override })).toEqual({ ok: false, error });
  });
});

describe('toQueryParams', () => {
  it('writes only set values and round-trips through parseCriteria', () => {
    const criteria = ok({ ...stay, minPrice: '300', stars: ['4', '5'], amenities: ['pool'] });
    const params = toQueryParams(criteria);
    expect(params).toEqual({
      ...stay,
      guests: '2',
      rooms: '1',
      minPrice: '300',
      stars: ['4', '5'],
      amenities: ['pool'],
    });
    expect(ok(params)).toEqual(criteria);
  });

  it('omits empty filters', () => {
    expect(Object.keys(toQueryParams(ok({ ...stay, maxPrice: '900' })))).toEqual([
      'city',
      'checkIn',
      'checkOut',
      'guests',
      'rooms',
      'maxPrice',
    ]);
  });
});

describe('parseStay (hotel page: the stay without a city or filters)', () => {
  it('parses the stay, ignores city and filters, defaults guests 2 and rooms 1', () => {
    expect(parseStay({ checkIn: '2026-12-27', checkOut: '2026-12-30', stars: '5' }, TODAY)).toEqual({
      ok: true,
      stay: { checkIn: '2026-12-27', checkOut: '2026-12-30', guests: 2, rooms: 1 },
    });
  });

  it.each([
    [{}, 'badDates'],
    [{ checkIn: '2026-11-30', checkOut: '2026-12-02' }, 'pastCheckIn'],
    [{ checkIn: '2026-12-27', checkOut: '2026-12-27' }, 'checkOutNotAfterCheckIn'],
    [{ checkIn: '2026-12-01', checkOut: '2027-01-01' }, 'tooManyNights'],
    [{ ...stay, guests: '31' }, 'badGuests'],
    [{ ...stay, rooms: '10' }, 'badRooms'],
  ] as [QueryParams, string][])('refuses %o with %s, the same rules as the search', (params, error) => {
    expect(parseStay(params, TODAY)).toEqual({ ok: false, error });
  });

  it('writes the stay as URL params that parse back', () => {
    const params = toStayParams({ checkIn: '2026-12-27', checkOut: '2026-12-30', guests: 3, rooms: 2 });
    expect(params).toEqual({ checkIn: '2026-12-27', checkOut: '2026-12-30', guests: '3', rooms: '2' });
    expect(parseStay(params, TODAY)).toEqual({
      ok: true,
      stay: { checkIn: '2026-12-27', checkOut: '2026-12-30', guests: 3, rooms: 2 },
    });
  });
});
