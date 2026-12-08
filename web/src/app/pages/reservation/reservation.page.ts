import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { SkeletonModule } from 'primeng/skeleton';
import { Subject, map, switchMap, tap } from 'rxjs';
import {
  CancelledReservation,
  ReservationApi,
  ReservationDetail,
  ReservationResult,
} from '../../core/api/reservation.api';
import { AuthService } from '../../core/auth/auth.service';
import { I18nTitleStrategy } from '../../core/i18n/i18n-title.strategy';
import { Lang, LanguageService } from '../../core/i18n/language.service';
import { clockOffset } from '../../reservation/hold-clock';
import { ReservationSummary } from '../../reservation/reservation-summary/reservation-summary';
import { availabilityLink, isHoldOver, shortNumber } from '../../reservation/reservation-view';
import { formatMad } from '../../search/stay-format';

/**
 * `refund`: the outcome of the guest's own cancel on this page (a reservation loaded already cancelled has none: the
 * GET does not say the refund).
 */
export type ReservationState =
  | { readonly status: 'loading' | 'notFound' | 'error' }
  | {
      readonly status: 'confirmed' | 'held' | 'expired' | 'cancelled';
      readonly reservation: ReservationDetail;
      readonly refund?: CancelledReservation;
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

const REFUND_MESSAGES: Record<CancelledReservation['refund'], string> = {
  COMPLETED: 'cancel.refunded',
  PENDING: 'cancel.refundPending',
  NONE: 'cancel.noRefund',
};

interface Message {
  readonly key: string;
  readonly params?: Record<string, string>;
}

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
  private readonly destroyRef = inject(DestroyRef);
  private readonly language = inject(LanguageService);

  private readonly loads = new Subject<string>();
  private id = '';
  /** Server time minus client time, from the last load: the dialog's refund preview uses the server's clock. */
  private offset = 0;
  /** The page is closing the dialog itself: its `close` event is then not the browser's own doing. */
  private closingDialog = false;

  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('cancelDialog');

  protected readonly state = signal<ReservationState>({ status: 'loading' });
  /** The refund the dialog announces (the formatted total), or undefined when nothing would be refunded. */
  protected readonly preview = signal<string | undefined>(undefined);
  /** A cancel (or a refund check) on its way: every other click is ignored until it answers. */
  protected readonly cancelling = signal(false);
  /** The last cancel or refund check failed: said by the live status, shown by its button. */
  protected readonly cancelFailed = signal(false);
  protected readonly heading = computed(() => HEADINGS[this.state().status]);
  /**
   * The live status. After the guest's own cancel, focus is on the heading (which says "cancelled"): the status adds
   * the refund. A failed cancel or check says so; a check on its way says it is checking.
   */
  protected readonly message = computed((): Message => {
    const state = this.state();
    if (state.status === 'confirmed' && this.cancelFailed()) {
      return { key: 'cancel.unavailable' };
    }
    const refund = this.refundMessage();
    if (refund) {
      if (this.cancelling()) {
        return { key: 'cancel.checking' };
      }
      return this.cancelFailed() ? { key: 'cancel.checkUnavailable' } : refund;
    }
    return { key: MESSAGES[state.status] };
  });
  /** What the guest's own cancel refunded, or undefined when the page has no such outcome. */
  protected readonly refund = computed(() => {
    const state = this.state();
    return 'refund' in state ? state.refund : undefined;
  });
  protected readonly refundMessage = computed((): Message | undefined => {
    const refund = this.refund();
    if (!refund) {
      return undefined;
    }
    return { key: REFUND_MESSAGES[refund.refund], params: { amount: this.mad(refund.refundMad) } };
  });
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
        tap(() => {
          this.closeDialog();
          this.state.set({ status: 'loading' });
          this.cancelling.set(false);
          this.cancelFailed.set(false);
        }),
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

    this.destroyRef.onDestroy(() => this.titles.clearRefinement());
  }

  protected retry(): void {
    this.loads.next(this.id);
    this.focus('#reservation-heading');
  }

  /**
   * Opens the cancel dialog, its refund preview read now on the server's clock (the server decides the refund). Shown
   * once the preview is rendered, so it is read out right; focus starts on keeping the reservation.
   */
  protected openCancel(): void {
    const reservation = this.reservation();
    if (!reservation) {
      return;
    }
    const { refundable, freeUntil } = reservation.cancellation;
    const serverNow = Date.now() + this.offset;
    const free = refundable && freeUntil !== null && serverNow < Date.parse(freeUntil);
    this.preview.set(free ? this.mad(reservation.totalMad) : undefined);
    this.cancelFailed.set(false);
    // A dialog removed by the page right after closing it may never have delivered its close event
    this.closingDialog = false;
    afterNextRender(
      {
        write: () => {
          this.dialog()?.nativeElement.showModal();
          this.host.nativeElement.querySelector<HTMLElement>('.cancel-dialog .keep')?.focus();
        },
      },
      { injector: this.injector },
    );
  }

  /** Keep (or Escape): closes the dialog, focus back on its opener. Ignored while the cancel is on its way. */
  protected keep(): void {
    if (this.cancelling()) {
      return;
    }
    this.closeDialog();
    this.focus('.cancel-open');
  }

  /**
   * Escape fires `cancel`: the page decides, so a cancel on its way normally keeps the dialog open. Not always: in
   * Chromium a repeated Escape with no user activation fires a `cancel` that cannot be prevented, see {@link closed}.
   */
  protected escape(event: Event): void {
    event.preventDefault();
    this.keep();
  }

  /**
   * The dialog closed. When the browser closed it on its own (see {@link escape}), focus goes back to its opener; a
   * cancel on its way still answers as usual (cancelled state, or the notice).
   */
  protected closed(): void {
    if (this.closingDialog) {
      this.closingDialog = false;
      return;
    }
    this.host.nativeElement.querySelector<HTMLElement>('.cancel-open')?.focus();
  }

  protected confirmCancel(): void {
    if (this.cancelling() || this.state().status !== 'confirmed') {
      return;
    }
    this.send();
  }

  /** A PENDING refund: cancelling again is safe and asks the payment provider again. */
  protected checkRefund(): void {
    if (this.cancelling()) {
      return;
    }
    this.send();
  }

  private send(): void {
    const id = this.id;
    this.cancelFailed.set(false);
    this.cancelling.set(true);
    this.api
      .cancel(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => this.cancelled(id, result));
  }

  private cancelled(id: string, result: ReservationResult<CancelledReservation>): void {
    if (id !== this.id) {
      // The guest moved to another reservation meanwhile: this answer is not about this page
      return;
    }
    this.cancelling.set(false);
    const state = this.state();
    if (!('reservation' in state)) {
      return;
    }
    if (result.ok) {
      const checking = state.status === 'cancelled';
      this.closeDialog();
      this.state.set({
        status: 'cancelled',
        reservation: { ...state.reservation, status: 'CANCELLED' },
        refund: result.value,
      });
      // The cancel button (or the check button, once the refund is settled) is gone: focus the heading
      if (!checking || result.value.refund !== 'PENDING') {
        this.focus('#reservation-heading');
      }
      return;
    }
    switch (result.failure) {
      case 'unauthorized':
        this.closeDialog();
        this.auth.login(this.router.url);
        return;
      case 'expired':
      case 'not-found':
        // The server holds something else than this page shows: read it again
        this.loads.next(id);
        this.focus('#reservation-heading');
        return;
      default:
        this.cancelFailed.set(true);
        if (state.status === 'confirmed') {
          this.closeDialog();
          this.focus('.cancel-open');
        }
    }
  }

  private closeDialog(): void {
    const dialog = this.dialog()?.nativeElement;
    if (dialog?.open) {
      this.closingDialog = true;
      dialog.close();
    }
  }

  private mad(amount: number): string {
    return formatMad(amount, this.language.active() as Lang);
  }

  private focus(selector: string): void {
    afterNextRender(
      { write: () => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus() },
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
    this.offset = clockOffset(result.serverDate, now);
    if (isHoldOver(reservation, this.offset, now)) {
      this.state.set({ status: 'expired', reservation });
      return;
    }
    const status = STATUSES[reservation.status];
    this.state.set({ status, reservation });
  }
}
