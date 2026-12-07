import { ReservationListItem, ReservationScope } from '../core/api/reservation.api';
import { clientDeadline, secondsLeft } from './hold-clock';

/** What a card in the guest's list says about a reservation; `completed`: a confirmed stay that is over. */
export type CardStatus = 'confirmed' | 'held' | 'expired' | 'cancelled' | 'completed';

export interface ReservationCardView {
  readonly item: ReservationListItem;
  readonly status: CardStatus;
  /** For a hold still live when the page was loaded: minutes left, rounded up (shown once, not ticking). */
  readonly minutesLeft?: number;
}

/**
 * How a listed reservation reads. A HELD one past holdExpiresAt on the server clock (`offset`: server minus client
 * time, from clockOffset) is expired even before the expiry job runs, so it is never offered payment. A CONFIRMED one
 * in the past list is a finished stay.
 */
export function cardOf(
  item: ReservationListItem,
  scope: ReservationScope,
  offset: number,
  now: number,
): ReservationCardView {
  switch (item.status) {
    case 'CANCELLED':
      return { item, status: 'cancelled' };
    case 'EXPIRED':
      return { item, status: 'expired' };
    case 'HELD': {
      const seconds = secondsLeft(clientDeadline(item.holdExpiresAt ?? '', offset), now);
      return seconds > 0 ? { item, status: 'held', minutesLeft: Math.ceil(seconds / 60) } : { item, status: 'expired' };
    }
    default:
      return { item, status: scope === 'past' ? 'completed' : 'confirmed' };
  }
}

/**
 * Appends a page to the cards shown. Offset pages can overlap (a reservation made or ended between two pages shifts
 * the rest), so one already shown is not shown twice. `added`: how many cards are new.
 */
export function mergeCards(
  shown: readonly ReservationCardView[],
  page: readonly ReservationCardView[],
): { readonly cards: readonly ReservationCardView[]; readonly added: number } {
  const ids = new Set(shown.map((card) => card.item.id));
  const fresh = page.filter((card) => !ids.has(card.item.id) && ids.add(card.item.id));
  return { cards: [...shown, ...fresh], added: fresh.length };
}
