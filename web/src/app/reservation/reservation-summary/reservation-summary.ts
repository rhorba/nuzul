import { Component, computed, inject, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { ReservationDetail } from '../../core/api/reservation.api';
import { Lang, LanguageService } from '../../core/i18n/language.service';
import { formatDateRange, formatInstant, formatMad, nightsLabel } from '../../search/stay-format';

/**
 * What the guest is paying for, in full, before and after paying (the "no surprise" rule): hotel and city, room type,
 * nights and dates, rooms, the frozen total and the cancellation policy in words. The page gives it its heading.
 */
@Component({
  selector: 'app-reservation-summary',
  imports: [TranslocoPipe],
  template: `
    @let r = reservation();
    <dl class="reservation-summary">
      <div>
        <dt>{{ 'reservation.hotel' | transloco }}</dt>
        <dd>
          <span class="hotel-name">{{ r.hotel.name }}</span>
          <span class="city">· {{ r.hotel.city }}</span>
        </dd>
      </div>
      <div>
        <dt>{{ 'reservation.roomType' | transloco }}</dt>
        <dd>{{ r.roomType.name }}</dd>
      </div>
      <div>
        <dt>{{ 'reservation.dates' | transloco }}</dt>
        <dd>
          {{
            'reservation.nightsDates'
              | transloco: { nights: (nights().key | transloco: { count: nights().count }), dates: dates() }
          }}
        </dd>
      </div>
      <div>
        <dt>{{ 'reservation.rooms' | transloco }}</dt>
        <dd>{{ r.rooms }}</dd>
      </div>
      <div class="total">
        <dt>{{ 'reservation.total' | transloco }}</dt>
        <dd>{{ total() }}</dd>
      </div>
      <div class="policy">
        <dt>{{ 'reservation.policy' | transloco }}</dt>
        <dd>
          @if (freeUntil(); as date) {
            {{ 'reservation.freeUntil' | transloco: { date } }}
          } @else if (r.cancellation.refundable) {
            {{ 'reservation.free' | transloco }}
          } @else {
            {{ 'reservation.nonRefundable' | transloco }}
          }
        </dd>
      </div>
    </dl>
  `,
  styles: `
    .reservation-summary {
      display: grid;
      gap: 0.5rem;
      margin: 0;
      padding: 1rem;
      border-radius: 12px;
      background: var(--p-nuzul-surface);
      border: 1px solid var(--p-content-border-color);

      div {
        display: grid;
        grid-template-columns: 1fr;
        gap: 0.125rem;
      }
    }

    dt {
      color: var(--p-nuzul-muted);
      font-size: 0.875rem;
    }

    dd {
      margin: 0;
    }

    .hotel-name {
      font-family: var(--font-display);
      font-weight: 600;
    }

    .city {
      color: var(--p-nuzul-muted);
    }

    .total dd {
      font-size: 1.25rem;
      font-weight: 700;
    }

    /* Label and value side by side once there is room. */
    @media (min-width: 576px) {
      .reservation-summary div {
        grid-template-columns: 10rem 1fr;
        align-items: baseline;
      }
    }
  `,
})
export class ReservationSummary {
  private readonly language = inject(LanguageService);

  readonly reservation = input.required<ReservationDetail>();

  private readonly lang = computed(() => this.language.active() as Lang);

  protected readonly nights = computed(() => nightsLabel(this.reservation().checkIn, this.reservation().checkOut));
  protected readonly dates = computed(() =>
    formatDateRange(this.reservation().checkIn, this.reservation().checkOut, this.lang()),
  );
  protected readonly total = computed(() => formatMad(this.reservation().totalMad, this.lang()));
  protected readonly freeUntil = computed(() => {
    const { refundable, freeUntil } = this.reservation().cancellation;
    return refundable && freeUntil ? formatInstant(freeUntil, this.lang()) : undefined;
  });
}
