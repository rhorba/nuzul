import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { Lang, LanguageService } from '../../core/i18n/language.service';
import { formatDateRange, formatMad, nightsLabel } from '../../search/stay-format';
import { CardStatus, ReservationCardView } from '../reservation-list';

/** An icon per status beside its words, so the tag never relies on colour alone. */
const ICONS: Record<CardStatus, string> = {
  confirmed: 'pi pi-check-circle',
  held: 'pi pi-clock',
  expired: 'pi pi-hourglass',
  cancelled: 'pi pi-times-circle',
  completed: 'pi pi-flag',
};

/**
 * One reservation in the guest's list: hotel and city, room, dates, rooms, total, its status in words, a link to the
 * reservation and, for a hold still live, the way back to payment. The list item around it is the focus target.
 */
@Component({
  selector: 'app-reservation-card',
  imports: [RouterLink, TranslocoPipe, ButtonModule],
  template: `
    @let c = card();
    @let r = c.item;
    <article class="reservation-card" [attr.aria-labelledby]="headingId()">
      <div class="card-head">
        <h3 [id]="headingId()">
          <span class="hotel-name">{{ r.hotel.name }}</span><span class="city"> · {{ r.hotel.city }}</span>
        </h3>
        <span class="status-tag" [class]="'status-' + c.status">
          <i [class]="icon()" aria-hidden="true"></i> {{ 'myReservations.status.' + c.status | transloco }}
        </span>
      </div>
      <p class="room">
        {{ r.roomType.name }} ·
        {{ (r.rooms === 1 ? 'hotel.room' : 'hotel.rooms') | transloco: { count: r.rooms } }}
      </p>
      <p class="dates">
        {{
          'reservation.nightsDates'
            | transloco: { nights: (nights().key | transloco: { count: nights().count }), dates: dates() }
        }}
      </p>
      <p class="total">{{ total() }}</p>
      <div class="actions">
        @if (c.minutesLeft; as minutes) {
          <a
            pButton
            class="pay"
            [routerLink]="['/reservations', r.id, 'hold']"
            [attr.aria-describedby]="headingId()"
            >{{
            'myReservations.pay' | transloco
          }}</a>
          <span class="time-left">{{
            (minutes === 1 ? 'hold.minuteLeft' : 'hold.minutesLeft') | transloco: { count: minutes }
          }}</span>
        }
        <a class="details" [routerLink]="['/reservations', r.id]" [attr.aria-describedby]="headingId()">{{
          'myReservations.details' | transloco
        }}</a>
      </div>
    </article>
  `,
  styles: `
    .reservation-card {
      display: grid;
      gap: 0.375rem;
      padding: 1rem;
      border-radius: 12px;
      background: var(--p-nuzul-surface);
      border: 1px solid var(--p-content-border-color);

      p {
        margin: 0;
      }
    }

    .card-head {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 0.5rem;
    }

    h3 {
      margin: 0;
      font-size: 1.125rem;
    }

    .city,
    .dates,
    .time-left {
      color: var(--p-nuzul-muted);
    }

    .city {
      font-family: var(--font-ui);
      font-weight: 400;
    }

    .total {
      font-weight: 700;
    }

    /* Words in the body text colour (AA on the surface); the status colour is only the edge and the icon. */
    .status-tag {
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
      padding: 0.125rem 0.5rem;
      border: 1px solid var(--p-nuzul-muted);
      border-left-width: 4px;
      border-radius: 6px;
      color: var(--p-nuzul-text);
      font-size: 0.875rem;
      font-weight: 600;
    }

    .status-confirmed {
      border-left-color: var(--p-nuzul-accent);

      i {
        color: var(--p-nuzul-accent);
      }
    }

    .status-held {
      border-left-color: var(--p-nuzul-primary);

      i {
        color: var(--p-nuzul-primary);
      }
    }

    .status-cancelled {
      border-left-color: var(--p-nuzul-danger);

      i {
        color: var(--p-nuzul-danger);
      }
    }

    .status-expired,
    .status-completed {
      i {
        color: var(--p-nuzul-muted);
      }
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.75rem;
      margin-top: 0.25rem;
    }
  `,
})
export class ReservationCard {
  private readonly language = inject(LanguageService);

  readonly card = input.required<ReservationCardView>();
  /** The h3's id: names the article and describes its "View reservation" link (one per card). */
  readonly headingId = input.required<string>();

  private readonly lang = computed(() => this.language.active() as Lang);

  protected readonly icon = computed(() => ICONS[this.card().status]);
  protected readonly nights = computed(() => nightsLabel(this.card().item.checkIn, this.card().item.checkOut));
  protected readonly dates = computed(() =>
    formatDateRange(this.card().item.checkIn, this.card().item.checkOut, this.lang()),
  );
  protected readonly total = computed(() => formatMad(this.card().item.totalMad, this.lang()));
}
