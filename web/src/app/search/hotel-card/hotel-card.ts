import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { HotelResult } from '../../core/api/search.api';
import { Lang, LanguageService } from '../../core/i18n/language.service';
import { isAmenity } from '../amenities';
import { SearchCriteria, toStayParams } from '../search-criteria';
import { formatMad, nightsLabel } from '../stay-format';

/** Amenities shown on a card before "+N more": enough to compare hotels without turning the card into a list. */
export const CARD_AMENITIES = 4;

/** One hotel in the results: name, stars, city, a few amenities, the stay total and a link to its rooms. */
@Component({
  selector: 'app-hotel-card',
  imports: [RouterLink, TranslocoPipe],
  templateUrl: './hotel-card.html',
  styleUrl: './hotel-card.scss',
})
export class HotelCard {
  private readonly language = inject(LanguageService);

  readonly hotel = input.required<HotelResult>();
  /** The search the hotel was found for: its stay is shown on the card. */
  readonly criteria = input.required<SearchCriteria>();

  protected readonly isAmenity = isAmenity;

  private readonly lang = computed(() => this.language.active() as Lang);

  protected readonly headingId = computed(() => `hotel-${this.hotel().hotelId}`);
  protected readonly shownAmenities = computed(() =>
    this.hotel().amenities.slice(0, CARD_AMENITIES),
  );
  protected readonly hiddenAmenities = computed(() =>
    Math.max(0, this.hotel().amenities.length - CARD_AMENITIES),
  );
  protected readonly total = computed(() => formatMad(this.hotel().stayTotalMad, this.lang()));
  protected readonly nightly = computed(() => formatMad(this.hotel().nightlyFromMad, this.lang()));
  /** The hotel page prices the same stay; the search filters do not apply there. */
  protected readonly stayParams = computed(() => toStayParams(this.criteria()));
  protected readonly nights = computed(() =>
    nightsLabel(this.criteria().checkIn, this.criteria().checkOut),
  );
}
