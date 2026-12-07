import { isAmenity } from './amenities';
import { formatDateRange, formatInstant, formatMad, formatNight, nightsLabel } from './stay-format';

/** Intl output uses narrow no-break and thin spaces; compare on plain spaces. */
const plain = (s: string) => s.replace(/\s/g, ' ');

describe('stay formatting', () => {
  it('formats a date range in each language without shifting days', () => {
    expect(plain(formatDateRange('2026-12-27', '2026-12-30', 'fr'))).toBe('27–30 déc.');
    expect(plain(formatDateRange('2026-12-27', '2026-12-30', 'en'))).toBe('27 – 30 Dec');
    expect(plain(formatDateRange('2026-12-30', '2027-01-02', 'en'))).toContain('Jan');
  });

  it('formats one night as weekday, day and month without shifting the day', () => {
    expect(plain(formatNight('2026-12-27', 'en'))).toBe('Sun 27 Dec');
    expect(plain(formatNight('2026-12-27', 'fr'))).toBe('dim. 27 déc.');
  });

  it('picks singular or plural nights', () => {
    expect(nightsLabel('2026-12-27', '2026-12-28')).toEqual({ key: 'stay.night', count: 1 });
    expect(nightsLabel('2026-12-27', '2026-12-30')).toEqual({ key: 'stay.nights', count: 3 });
  });

  it('formats an instant as date and time in Morocco, in each language', () => {
    expect(plain(formatInstant('2026-12-25T22:30:00Z', 'fr'))).toBe('25 décembre 2026 à 22:30');
    expect(plain(formatInstant('2026-12-25T22:30:00Z', 'en'))).toBe('25 December 2026 at 22:30');
  });

  it('formats dirhams: whole amounts without decimals, others with two', () => {
    expect(plain(formatMad(1250, 'fr'))).toBe('1 250 MAD');
    expect(plain(formatMad(1250, 'en'))).toBe('MAD 1,250');
    expect(plain(formatMad(1250.5, 'fr'))).toBe('1 250,50 MAD');
    expect(plain(formatMad(99.99, 'en'))).toBe('MAD 99.99');
  });

  it('knows the filterable amenities only', () => {
    expect(isAmenity('pool')).toBe(true);
    expect(isAmenity('jacuzzi')).toBe(false);
  });
});
