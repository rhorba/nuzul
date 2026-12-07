import { ReservationDetail } from '../core/api/reservation.api';
import { availabilityLink, isHoldOver, shortNumber } from './reservation-view';

const NOW = Date.parse('2026-12-06T10:00:00Z');

const DETAIL: ReservationDetail = {
  id: '3f2a9c1e-7b4d-4e8a-9f00-1234567890ab',
  status: 'HELD',
  holdExpiresAt: '2026-12-06T10:05:00Z',
  totalMad: 3200,
  checkIn: '2026-12-27',
  checkOut: '2026-12-29',
  rooms: 1,
  cancellation: { refundable: true, freeUntil: '2026-12-25T23:00:00Z' },
  roomType: { id: 'rt-1', name: 'Double' },
  hotel: { id: 'h-1', name: 'Riad Yasmine', city: 'Fès' },
};

describe('isHoldOver', () => {
  it('is false for a HELD reservation before its end on the server clock', () => {
    expect(isHoldOver(DETAIL, 0, NOW)).toBe(false);
  });

  it('is true for a HELD reservation past its end (the expiry job has not run yet)', () => {
    expect(isHoldOver({ ...DETAIL, holdExpiresAt: '2026-12-06T09:59:59Z' }, 0, NOW)).toBe(true);
  });

  it('uses the server clock: a client 6 minutes behind sees the hold over', () => {
    expect(isHoldOver(DETAIL, 6 * 60_000, NOW)).toBe(true);
    expect(isHoldOver({ ...DETAIL, holdExpiresAt: '2026-12-06T09:58:00Z' }, -3 * 60_000, NOW)).toBe(false);
  });

  it('is true for EXPIRED, false for the other stored states', () => {
    expect(isHoldOver({ ...DETAIL, status: 'EXPIRED' }, 0, NOW)).toBe(true);
    expect(isHoldOver({ ...DETAIL, status: 'CONFIRMED', holdExpiresAt: '2026-01-01T00:00:00Z' }, 0, NOW)).toBe(false);
    expect(isHoldOver({ ...DETAIL, status: 'CANCELLED', holdExpiresAt: '2026-01-01T00:00:00Z' }, 0, NOW)).toBe(false);
  });
});

describe('availabilityLink', () => {
  it('points at the hotel page for the same stay, guests at least the default and the rooms', () => {
    expect(availabilityLink(DETAIL)).toEqual({
      commands: ['/hotels', 'h-1'],
      queryParams: { checkIn: '2026-12-27', checkOut: '2026-12-29', guests: '2', rooms: '1' },
    });
    expect(availabilityLink({ ...DETAIL, rooms: 3 }).queryParams['guests']).toBe('3');
  });
});

describe('shortNumber', () => {
  it('is the first 8 characters of the id, upper case', () => {
    expect(shortNumber(DETAIL.id)).toBe('3F2A9C1E');
  });
});
