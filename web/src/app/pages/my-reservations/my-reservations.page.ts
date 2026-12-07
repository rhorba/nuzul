import { Component, DestroyRef, ElementRef, Injector, Signal, afterNextRender, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { SkeletonModule } from 'primeng/skeleton';
import { Subject, map, switchMap, tap } from 'rxjs';
import {
  ReservationApi,
  ReservationListPage,
  ReservationResult,
  ReservationScope,
} from '../../core/api/reservation.api';
import { AuthService } from '../../core/auth/auth.service';
import { clockOffset } from '../../reservation/hold-clock';
import { ReservationCard } from '../../reservation/reservation-card/reservation-card';
import { ReservationCardView, cardOf, mergeCards } from '../../reservation/reservation-list';

/** Skeleton cards while a section loads its first page. */
export const SKELETON_CARDS = 2;

export interface SectionState {
  readonly status: 'loading' | 'ready' | 'error';
  readonly cards: readonly ReservationCardView[];
  /** Last page appended. */
  readonly page: number;
  readonly hasMore: boolean;
  /** The "load more" request, apart so a failure there keeps the cards already shown. */
  readonly more: 'idle' | 'loading' | 'error';
}

const LOADING: SectionState = { status: 'loading', cards: [], page: 0, hasMore: false, more: 'idle' };

/** A section's message keys: its heading, its states and its "load more" button. */
interface SectionText {
  readonly heading: string;
  readonly loading: string;
  readonly empty: string;
  readonly loadMore: string;
}

const TEXT: Record<ReservationScope, SectionText> = {
  upcoming: {
    heading: 'myReservations.upcoming',
    loading: 'myReservations.loadingUpcoming',
    empty: 'myReservations.emptyUpcoming',
    loadMore: 'myReservations.loadMoreUpcoming',
  },
  past: {
    heading: 'myReservations.past',
    loading: 'myReservations.loadingPast',
    empty: 'myReservations.emptyPast',
    loadMore: 'myReservations.loadMorePast',
  },
};

/** What a section's live status says: a message key and its parameters. */
export interface SectionStatus {
  readonly key: string;
  readonly params?: Record<string, number>;
}

export function statusOf(state: SectionState, text: SectionText): SectionStatus {
  switch (state.status) {
    case 'loading':
      return { key: text.loading };
    case 'error':
      return { key: 'myReservations.unavailable' };
  }
  if (state.more === 'loading') {
    return { key: 'myReservations.loadingMore' };
  }
  if (state.more === 'error') {
    return { key: 'myReservations.moreFailed' };
  }
  const count = state.cards.length;
  if (count === 0) {
    return { key: text.empty };
  }
  if (state.hasMore) {
    return count === 1
      ? { key: 'myReservations.countMoreOne' }
      : { key: 'myReservations.countMore', params: { count } };
  }
  return count === 1 ? { key: 'myReservations.countOne' } : { key: 'myReservations.countMany', params: { count } };
}

interface Section {
  readonly scope: ReservationScope;
  readonly text: SectionText;
  readonly state: Signal<SectionState>;
}

/**
 * /reservations: the guest's own reservations in two sections, upcoming and past & cancelled, each loaded, paged and
 * retried on its own. Each section has one request pipeline (switchMap): a retry of page 0 cancels whatever that
 * section had in flight, so an older answer is never appended to the list shown.
 */
@Component({
  selector: 'app-my-reservations-page',
  imports: [RouterLink, TranslocoPipe, ButtonModule, SkeletonModule, ReservationCard],
  templateUrl: './my-reservations.page.html',
  styleUrl: './my-reservations.page.scss',
})
export class MyReservationsPage {
  private readonly api = inject(ReservationApi);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  private readonly states: Record<ReservationScope, ReturnType<typeof signal<SectionState>>> = {
    upcoming: signal(LOADING),
    past: signal(LOADING),
  };
  private readonly requests: Record<ReservationScope, Subject<number>> = {
    upcoming: new Subject<number>(),
    past: new Subject<number>(),
  };
  /** Both sections can answer 401: the guest is sent to sign in once. */
  private signingIn = false;

  protected readonly skeletons = Array.from({ length: SKELETON_CARDS }, (_, i) => i);
  protected readonly sections: readonly Section[] = (['upcoming', 'past'] as const).map((scope) => ({
    scope,
    text: TEXT[scope],
    state: this.states[scope].asReadonly(),
  }));
  protected readonly statusOf = statusOf;

  constructor() {
    for (const scope of ['upcoming', 'past'] as const) {
      this.requests[scope]
        .pipe(
          tap((page) => this.states[scope].update((state) => (page === 0 ? LOADING : { ...state, more: 'loading' }))),
          switchMap((page) => this.api.list(scope, page).pipe(map((result) => ({ page, result })))),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe(({ page, result }) => this.settle(scope, page, result));
      this.requests[scope].next(0);
    }
  }

  /** The next page; after a "load more" failure, the same page again. Ignored while one is on its way. */
  protected loadMore(scope: ReservationScope): void {
    const state = this.states[scope]();
    if (state.status === 'ready' && state.more !== 'loading') {
      this.requests[scope].next(state.page + 1);
    }
  }

  /** Page 0 again after a section failed; its retry button goes, so focus moves to the section heading. */
  protected retry(scope: ReservationScope): void {
    this.requests[scope].next(0);
    this.focus(`#${scope}-heading`);
  }

  private settle(scope: ReservationScope, page: number, result: ReservationResult<ReservationListPage>): void {
    const first = page === 0;
    if (!result.ok) {
      if (result.failure === 'unauthorized') {
        // Off to sign in: a "load more" must not stay busy meanwhile
        if (!first) {
          this.states[scope].update((state) => ({ ...state, more: 'idle' }));
        }
        this.signIn();
        return;
      }
      this.states[scope].update((state) => (first ? { ...LOADING, status: 'error' } : { ...state, more: 'error' }));
      if (!first) {
        // The button was disabled while loading, which dropped its focus; it is now the retry
        this.focus(`#${scope}-more button`);
      }
      return;
    }
    const now = Date.now();
    const offset = clockOffset(result.serverDate, now);
    const incoming = result.value.items.map((item) => cardOf(item, scope, offset, now));
    const before = first ? [] : this.states[scope]().cards;
    const { cards, added } = mergeCards(before, incoming);
    const hasMore = result.value.hasMore;
    this.states[scope].set({ status: 'ready', cards, page, hasMore, more: 'idle' });
    if (first) {
      return;
    }
    // Reading continues at the first new card; with nothing new, at the button, or the heading once it has gone
    if (added > 0) {
      this.focus(`#${scope}-card-${before.length}`);
    } else {
      this.focus(hasMore ? `#${scope}-more button` : `#${scope}-heading`);
    }
  }

  private signIn(): void {
    if (!this.signingIn) {
      this.signingIn = true;
      this.auth.login(this.router.url);
    }
  }

  private focus(selector: string): void {
    afterNextRender(
      { write: () => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus() },
      { injector: this.injector },
    );
  }
}
