import { ReservationDetail } from '../core/api/reservation.api';
import { toStayParams } from '../search/search-criteria';
import { clientDeadline, secondsLeft } from './hold-clock';

/**
 * The hotel page's default party (parseStay). Guests are not stored with a reservation, so the "check again" link
 * asks for this many, or one per room when there are more rooms.
 */
const DEFAULT_GUESTS = 2;

/**
 * The hold can no longer be paid: EXPIRED, or still stored as HELD but past holdExpiresAt on the server clock (the
 * expiry job has not run yet). `offset` is server minus client time (clockOffset).
 */
export function isHoldOver(reservation: ReservationDetail, offset: number, now: number): boolean {
  if (reservation.status === 'EXPIRED') {
    return true;
  }
  return reservation.status === 'HELD' && secondsLeft(clientDeadline(reservation.holdExpiresAt, offset), now) === 0;
}

/** The hotel page for the same stay, to check availability again (routerLink commands and query params). */
export function availabilityLink(reservation: ReservationDetail): {
  commands: readonly string[];
  queryParams: Record<string, string>;
} {
  const { checkIn, checkOut, rooms } = reservation;
  return {
    commands: ['/hotels', reservation.hotel.id],
    queryParams: toStayParams({ checkIn, checkOut, rooms, guests: Math.max(DEFAULT_GUESTS, rooms) }),
  };
}

/** "3F2A9C1E": the reservation number as shown; the full id stays available beside it. */
export function shortNumber(id: string): string {
  return id.slice(0, 8).toUpperCase();
}
