import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { SkeletonModule } from 'primeng/skeleton';
import { Subject, map, switchMap, tap } from 'rxjs';
import { ReservationApi, ReservationDetail, ReservationResult } from '../../core/api/reservation.api';
import { AuthService } from '../../core/auth/auth.service';
import { I18nTitleStrategy } from '../../core/i18n/i18n-title.strategy';
import { clockOffset } from '../../reservation/hold-clock';
import { ReservationSummary } from '../../reservation/reservation-summary/reservation-summary';
import { availabilityLink, isHoldOver, shortNumber } from '../../reservation/reservation-view';

export type ReservationState =
  | { readonly status: 'loading' | 'notFound' | 'error' }
  | {
      readonly status: 'confirmed' | 'held' | 'expired' | 'cancelled';
      readonly reservation: ReservationDetail;
    };

/** The h1 and the status message of each state. */
const HEADINGS: Record<ReservationState['status'], string> = {
  loading: 'reservation.heading',
  error: 'reservation.heading',
  notFound: 'reservation.notFoundHeading',
  confirmed: 'reservation.confirmedHeading',
  held: 'reservation.heldHeading',
  expired: 'reservation.expiredHeading',
  cancelled: 'reservation.cancelledHeading',
};
const MESSAGES: Record<ReservationState['status'], string> = {
  loading: 'reservation.loading',
  error: 'reservation.unavailable',
  notFound: 'reservation.notFoundHeading',
  confirmed: 'reservation.confirmedHeading',
  held: 'reservation.held',
  expired: 'reservation.expired',
  cancelled: 'reservation.cancelled',
};

/** EXPIRED is decided by isHoldOver first, with the server clock. */
const STATUSES: Record<ReservationDetail['status'], 'confirmed' | 'held' | 'expired' | 'cancelled'> = {
  CONFIRMED: 'confirmed',
  HELD: 'held',
  EXPIRED: 'expired',
  CANCELLED: 'cancelled',
};

/**
 * /reservations/:id: the confirmation page (number, summary, email note), loaded by id so it survives a reload. The
 * same URL also tells a guest who lands here early or late where things stand: a hold still to pay, one that expired,
 * or a cancelled reservation.
 */
@Component({
  selector: 'app-reservation-page',
  imports: [RouterLink, TranslocoPipe, ButtonModule, SkeletonModule, ReservationSummary],
  templateUrl: './reservation.page.html',
  styleUrl: './reservation.page.scss',
})
export class ReservationPage {
  private readonly api = inject(ReservationApi);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly titles = inject(I18nTitleStrategy);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  private readonly loads = new Subject<string>();
  private id = '';

  protected readonly state = signal<ReservationState>({ status: 'loading' });
  protected readonly heading = computed(() => HEADINGS[this.state().status]);
  protected readonly message = computed(() => MESSAGES[this.state().status]);
  protected readonly reservation = computed(() => {
    const state = this.state();
    return 'reservation' in state ? state.reservation : undefined;
  });
  protected readonly number = computed(() => {
    const reservation = this.reservation();
    return reservation ? shortNumber(reservation.id) : '';
  });
  protected readonly link = computed(() => {
    const reservation = this.reservation();
    return reservation ? availabilityLink(reservation) : undefined;
  });

  constructor() {
    this.loads
      .pipe(
        tap(() => this.state.set({ status: 'loading' })),
        switchMap((id) => this.api.get(id)),
        takeUntilDestroyed(),
      )
      .subscribe((result) => this.settle(result));

    this.route.paramMap
      .pipe(
        map((params) => params.get('id') ?? ''),
        takeUntilDestroyed(),
      )
      .subscribe((id) => {
        this.id = id;
        this.titles.clearRefinement();
        this.loads.next(id);
      });

    inject(DestroyRef).onDestroy(() => this.titles.clearRefinement());
  }

  protected retry(): void {
    this.loads.next(this.id);
    afterNextRender(
      { write: () => this.host.nativeElement.querySelector<HTMLElement>('#reservation-heading')?.focus() },
      { injector: this.injector },
    );
  }

  private settle(result: ReservationResult<ReservationDetail>): void {
    if (!result.ok) {
      if (result.failure === 'unauthorized') {
        this.auth.login(this.router.url);
        return;
      }
      // 'invalid': a malformed id, which no retry would fix
      const missing = ['not-found', 'forbidden', 'invalid'].includes(result.failure);
      this.state.set({ status: missing ? 'notFound' : 'error' });
      return;
    }
    const reservation = result.value;
    this.titles.refine('title.reservationNamed', { name: reservation.hotel.name });
    const now = Date.now();
    if (isHoldOver(reservation, clockOffset(result.serverDate, now), now)) {
      this.state.set({ status: 'expired', reservation });
      return;
    }
    const status = STATUSES[reservation.status];
    this.state.set({ status, reservation });
  }
}
