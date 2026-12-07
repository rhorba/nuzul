import { DOCUMENT } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SkeletonModule } from 'primeng/skeleton';
import { Subject, map, switchMap, tap } from 'rxjs';
import {
  ConfirmedReservation,
  ReservationApi,
  ReservationDetail,
  ReservationResult,
} from '../../core/api/reservation.api';
import { AuthService } from '../../core/auth/auth.service';
import { I18nTitleStrategy } from '../../core/i18n/i18n-title.strategy';
import { Lang, LanguageService } from '../../core/i18n/language.service';
import { TEST_CARDS, TestCard, paymentTokenFor } from '../../reservation/demo-card';
import { HoldCountdown, clientDeadline, clockOffset } from '../../reservation/hold-clock';
import { ReservationSummary } from '../../reservation/reservation-summary/reservation-summary';
import { availabilityLink, isHoldOver } from '../../reservation/reservation-view';
import { formatMad } from '../../search/stay-format';

/**
 * `quiet`: the state is the answer to the guest's own confirm, so focus moves to its heading, which says it; the live
 * status stays empty so it is not said twice. Otherwise (a load, the countdown ending) the status announces it.
 * `checking`: a confirm with an unknown outcome (no answer) after the hold's end; the reservation is read again and
 * the server's state decides, since the payment may have gone through.
 */
export type HoldState =
  | { readonly status: 'loading' | 'checking' | 'error' }
  | { readonly status: 'notFound'; readonly quiet?: true }
  | {
      readonly status: 'held' | 'expired' | 'cancelled';
      readonly reservation: ReservationDetail;
      readonly quiet?: true;
    };

/** Status messages for the states that the live status announces. */
const STATE_MESSAGES: Partial<Record<HoldState['status'], string>> = {
  loading: 'reservation.loading',
  checking: 'hold.checking',
  error: 'reservation.unavailable',
  notFound: 'reservation.notFound',
  expired: 'reservation.expired',
  cancelled: 'reservation.cancelled',
};

/**
 * /reservations/:id/hold: the held reservation in full, a countdown to the end of the hold (on the server's clock),
 * and a demo card form that confirms it. Loaded from the API by id, so a reload or the sign-in round trip lands back
 * here. A reservation already confirmed goes on to its confirmation page.
 */
@Component({
  selector: 'app-reservation-hold-page',
  imports: [RouterLink, TranslocoPipe, ButtonModule, InputTextModule, SkeletonModule, ReservationSummary],
  providers: [HoldCountdown],
  templateUrl: './reservation-hold.page.html',
  styleUrl: './reservation-hold.page.scss',
})
export class ReservationHoldPage {
  private readonly api = inject(ReservationApi);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly language = inject(LanguageService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly doc = inject(DOCUMENT);
  private readonly titles = inject(I18nTitleStrategy);
  protected readonly countdown = inject(HoldCountdown);

  /** Each GET of the reservation; `checking` when it settles a confirm whose outcome is unknown. */
  private readonly loads = new Subject<{ readonly id: string; readonly checking?: true }>();
  private id = '';
  /** Whether the last `shown` was the held form, to spot the countdown ending it. */
  private wasHeld = false;

  protected readonly testCards = TEST_CARDS;
  protected readonly state = signal<HoldState>({ status: 'loading' });
  /** The confirm on its way: every other submit is ignored until it answers (or its navigation ends). */
  protected readonly confirming = signal(false);
  /** The last confirm's failure, said by the live status and shown under the button. */
  protected readonly notice = signal<string | undefined>(undefined);
  /**
   * The last confirm got no answer (timeout, network, 5xx): the server may have confirmed it anyway. Once the hold
   * has ended, that is settled by reading the reservation again, never by showing "expired".
   */
  private readonly uncertain = signal(false);
  protected readonly card = signal('');
  protected readonly cardError = signal(false);

  /**
   * What the page shows: the countdown reaching 0 turns a held reservation into an expired one, unless a confirm sent
   * in time is still on its way (its answer decides) or the last one got no answer (the check below decides).
   */
  protected readonly shown = computed((): HoldState => {
    const state = this.state();
    if (state.status === 'held' && this.countdown.expired() && !this.confirming()) {
      return this.uncertain() ? { status: 'checking' } : { status: 'expired', reservation: state.reservation };
    }
    return state;
  });
  protected readonly reservation = computed(() => {
    const shown = this.shown();
    return 'reservation' in shown ? shown.reservation : undefined;
  });
  protected readonly statusKey = computed(() => {
    const shown = this.shown();
    if ('quiet' in shown && shown.quiet) {
      return undefined;
    }
    return shown.status === 'held' ? this.notice() : STATE_MESSAGES[shown.status];
  });
  protected readonly link = computed(() => {
    const reservation = this.reservation();
    return reservation ? availabilityLink(reservation) : undefined;
  });
  protected readonly total = computed(() => {
    const reservation = this.reservation();
    return reservation ? formatMad(reservation.totalMad, this.language.active() as Lang) : '';
  });

  constructor() {
    this.loads
      .pipe(
        tap(({ checking }) => this.reset(checking ? 'checking' : 'loading')),
        switchMap(({ id }) => this.api.get(id)),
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
        this.loads.next({ id });
      });

    // The countdown ending the hold removes the form: if focus was in it, it goes to the heading that says why (the
    // status still announces it). Effects run before the view updates, so the old form is still in the DOM here.
    effect(() => {
      const shown = this.shown();
      if (this.wasHeld && shown.status === 'expired' && !shown.quiet) {
        const form = this.host.nativeElement.querySelector('.hold-layout');
        if (form?.contains(this.doc.activeElement)) {
          this.focus('#state-heading');
        }
      }
      this.wasHeld = shown.status === 'held';
    });

    // A confirm with no answer and a hold that has ended (in either order): read the reservation again.
    effect(() => {
      if (this.countdown.expired() && this.uncertain() && !this.confirming()) {
        untracked(() => this.check());
      }
    });

    this.destroyRef.onDestroy(() => this.titles.clearRefinement());
  }

  protected retry(): void {
    this.loads.next({ id: this.id });
    this.focus('#hold-heading');
  }

  protected useCard(card: TestCard): void {
    this.card.set(card.number);
    this.cardError.set(false);
  }

  protected typed(event: Event): void {
    this.card.set((event.target as HTMLInputElement).value);
    this.cardError.set(false);
  }

  /** Only a listed test card is accepted; the token is made here from its last four digits, never the number. */
  protected confirm(event: Event): void {
    event.preventDefault();
    if (this.confirming() || this.shown().status !== 'held') {
      return;
    }
    const token = paymentTokenFor(this.card());
    if (!token) {
      this.notice.set(undefined);
      this.cardError.set(true);
      this.focus('#card-number');
      return;
    }
    const id = this.id;
    this.notice.set(undefined);
    this.confirming.set(true);
    this.api
      .confirm(id, token)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => this.confirmed(id, result));
  }

  private confirmed(id: string, result: ReservationResult<ConfirmedReservation>): void {
    if (id !== this.id) {
      // The guest moved to another hold while this one was confirming: its answer is not about this page
      return;
    }
    if (result.ok) {
      // Back must not return to a form for a paid hold; stay busy until the page is left
      const done = () => this.confirming.set(false);
      void this.router.navigate(['/reservations', id], { replaceUrl: true }).then(done, done);
      return;
    }
    this.confirming.set(false);
    this.uncertain.set(false);
    const state = this.state();
    switch (result.failure) {
      case 'payment-failed':
        this.notice.set('hold.cardDeclined');
        return;
      case 'unauthorized':
        // The session ended: sign in again and come back here (confirming again is safe)
        this.auth.login(this.router.url);
        return;
      case 'not-found':
        this.end({ status: 'notFound', quiet: true });
        return;
      case 'expired':
      case 'cancelled':
        if (state.status === 'held') {
          const status = result.failure === 'expired' ? 'expired' : 'cancelled';
          this.end({ status, reservation: state.reservation, quiet: true });
        }
        return;
      case 'unavailable':
        // No answer: if the hold has ended (now or later), the effect above reads the reservation again
        this.uncertain.set(true);
        this.notice.set('hold.confirmUnavailable');
        return;
      default:
        this.notice.set('hold.confirmUnavailable');
    }
  }

  /**
   * Reads the reservation again under a neutral "checking" status: CONFIRMED goes on to the confirmation page, a hold
   * past its end shows expired, a failed read offers a retry. Focus in the form (about to go) moves to the h1.
   */
  private check(): void {
    if (this.host.nativeElement.querySelector('.hold-layout')?.contains(this.doc.activeElement)) {
      this.focus('#hold-heading');
    }
    this.loads.next({ id: this.id, checking: true });
  }

  /** The guest's confirm ended the hold: the form goes, focus moves to the heading that says why. */
  private end(state: HoldState): void {
    this.countdown.stop();
    this.state.set(state);
    this.focus('#state-heading');
  }

  private reset(status: 'loading' | 'checking'): void {
    this.countdown.stop();
    this.state.set({ status });
    this.confirming.set(false);
    this.uncertain.set(false);
    this.notice.set(undefined);
    this.cardError.set(false);
  }

  private settle(result: ReservationResult<ReservationDetail>): void {
    if (!result.ok) {
      switch (result.failure) {
        case 'unauthorized':
          this.auth.login(this.router.url);
          return;
        case 'not-found':
        case 'forbidden':
        case 'invalid': // a malformed id: retrying would never help
          this.state.set({ status: 'notFound' });
          return;
        default:
          this.state.set({ status: 'error' });
          return;
      }
    }
    const reservation = result.value;
    const now = Date.now();
    const offset = clockOffset(result.serverDate, now);
    this.titles.refine('title.holdNamed', { name: reservation.hotel.name });
    switch (reservation.status) {
      case 'CONFIRMED':
        void this.router.navigate(['/reservations', reservation.id], { replaceUrl: true });
        return;
      case 'CANCELLED':
        this.state.set({ status: 'cancelled', reservation });
        return;
      default:
        if (isHoldOver(reservation, offset, now)) {
          this.state.set({ status: 'expired', reservation });
          return;
        }
        this.state.set({ status: 'held', reservation });
        this.countdown.start(clientDeadline(reservation.holdExpiresAt, offset));
    }
  }

  private focus(selector: string): void {
    afterNextRender(
      { write: () => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus() },
      { injector: this.injector },
    );
  }
}
