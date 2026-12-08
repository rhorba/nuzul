import { ReservationListItem } from '../core/api/reservation.api';
import { cardOf, mergeCards } from './reservation-list';

const NOW = Date.parse('2026-12-06T10:00:00Z');

function item(overrides: Partial<ReservationListItem> = {}): ReservationListItem {
  return {
    id: 'r-1',
    status: 'CONFIRMED',
    checkIn: '2026-12-27',
    checkOut: '2026-12-29',
    rooms: 1,
    totalMad: 3200,
    holdExpiresAt: '2026-12-06T09:50:00Z',
    hotel: { id: 'h-1', name: 'Riad Yasmine', city: 'Fès' },
    roomType: { id: 'rt-1', name: 'Double' },
    ...overrides,
  };
}

describe('cardOf', () => {
  it('shows a confirmed upcoming stay as confirmed, and a confirmed past one as completed', () => {
    expect(cardOf(item(), 'upcoming', 0, NOW)).toEqual({ item: item(), status: 'confirmed' });
    expect(cardOf(item(), 'past', 0, NOW)).toEqual({ item: item(), status: 'completed' });
  });

  it('shows cancelled and expired reservations as they are stored', () => {
    expect(cardOf(item({ status: 'CANCELLED' }), 'past', 0, NOW).status).toBe('cancelled');
    expect(cardOf(item({ status: 'EXPIRED', holdExpiresAt: null }), 'past', 0, NOW).status).toBe('expired');
  });

  it('offers payment for a hold still live, with the minutes left rounded up', () => {
    const held = item({ status: 'HELD', holdExpiresAt: '2026-12-06T10:08:30Z' });
    expect(cardOf(held, 'upcoming', 0, NOW)).toEqual({ item: held, status: 'held', minutesLeft: 9 });
  });

  it('reads the hold end on the server clock', () => {
    const held = item({ status: 'HELD', holdExpiresAt: '2026-12-06T10:05:00Z' });
    // The server is 6 minutes ahead of the client: the hold ended a minute ago
    expect(cardOf(held, 'upcoming', 360_000, NOW).status).toBe('expired');
    // The server is 2 minutes behind: 7 minutes left
    expect(cardOf(held, 'upcoming', -120_000, NOW)).toMatchObject({ status: 'held', minutesLeft: 7 });
  });

  it('shows a hold past its end as expired, never offering payment', () => {
    const ended = cardOf(item({ status: 'HELD', holdExpiresAt: '2026-12-06T10:00:00Z' }), 'upcoming', 0, NOW);
    expect(ended.status).toBe('expired');
    expect(ended.minutesLeft).toBeUndefined();
  });
});

describe('mergeCards', () => {
  const card = (id: string) => cardOf(item({ id }), 'upcoming', 0, NOW);

  it('appends the new cards, leaving out any already shown', () => {
    const merged = mergeCards([card('a'), card('b')], [card('b'), card('c')]);
    expect(merged.cards.map((c) => c.item.id)).toEqual(['a', 'b', 'c']);
    expect(merged.added).toBe(1);
  });

  it('drops a repeat within the page too', () => {
    expect(mergeCards([], [card('a'), card('a')]).cards.map((c) => c.item.id)).toEqual(['a']);
  });
});
