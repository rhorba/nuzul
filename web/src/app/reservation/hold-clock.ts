import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

/**
 * The `Date` header is truncated to the whole second: on average the server's real time is half a second later, so
 * without this the offset would read low and the countdown show a little extra time.
 */
export const DATE_HEADER_ROUNDING_MS = 500;

/**
 * Server time minus client time, from the HTTP `Date` header of an API answer (read when it arrived), plus
 * {@link DATE_HEADER_ROUNDING_MS}. A client clock that is wrong by minutes would otherwise show a hold that has ended
 * as live, or the reverse. Missing or unreadable: 0, trust the client clock.
 *
 * `Date` is not a CORS-safelisted response header: the browser exposes it only because the API is same-origin (/api
 * via the dev proxy and the nginx image). A cross-origin API would need `Access-Control-Expose-Headers: Date`,
 * otherwise the header reads as missing and the offset falls back to 0.
 */
export function clockOffset(dateHeader: string | null | undefined, clientNow: number): number {
  const server = dateHeader ? Date.parse(dateHeader) : NaN;
  return Number.isFinite(server) ? server + DATE_HEADER_ROUNDING_MS - clientNow : 0;
}

/** The hold's end (a server instant) on the client clock; an unreadable one counts as already over. */
export function clientDeadline(holdExpiresAt: string, offset: number): number {
  const end = Date.parse(holdExpiresAt);
  return Number.isFinite(end) ? end - offset : Number.NEGATIVE_INFINITY;
}

/** Whole seconds left, rounded up so 00:00 shows exactly when the hold ends. */
export function secondsLeft(deadline: number, now: number): number {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

export function formatCountdown(seconds: number): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}

/** Below this the countdown says "30 seconds left" once instead of counting minutes. */
export const LAST_CALL_SECONDS = 30;

export interface Announcement {
  readonly key: 'hold.minutesLeft' | 'hold.minuteLeft' | 'hold.secondsLeft';
  readonly count: number;
}

/**
 * What the screen-reader announcement says for this many seconds left: the minutes left, rounded up (so it changes
 * exactly at 9:00, 8:00, …), then "30 seconds left" for the last half minute. Nothing once over.
 */
export function announcementOf(seconds: number): Announcement | undefined {
  if (seconds <= 0) {
    return undefined;
  }
  if (seconds <= LAST_CALL_SECONDS) {
    return { key: 'hold.secondsLeft', count: LAST_CALL_SECONDS };
  }
  const minutes = Math.ceil(seconds / 60);
  return { key: minutes === 1 ? 'hold.minuteLeft' : 'hold.minutesLeft', count: minutes };
}

const sameStep = (a: Announcement | undefined, b: Announcement | undefined) =>
  a?.key === b?.key && a?.count === b?.count;

/**
 * One hold's countdown, ticking every second against the client clock (pass a deadline already corrected with
 * {@link clientDeadline}). Each tick recomputes from the clock, so a late or skipped tick never drifts. `announcement`
 * changes only at a new step, and not at the start (the page shows the time already); a page binds it to a polite
 * live region apart from the visible timer. Provide it per component: the timer stops with that component.
 */
@Injectable()
export class HoldCountdown {
  private timer: ReturnType<typeof setInterval> | undefined;
  private deadline = 0;

  readonly seconds = signal(0);
  readonly running = signal(false);
  private readonly over = signal(false);
  private readonly step = signal<Announcement | undefined>(undefined, { equal: sameStep });
  private readonly firstStep = signal<Announcement | undefined>(undefined);

  readonly time = computed(() => formatCountdown(this.seconds()));
  readonly expired = this.over.asReadonly();
  /** The latest step reached while running; undefined until the first one after the start. */
  readonly announcement = computed(() => {
    const step = this.step();
    return sameStep(step, this.firstStep()) ? undefined : step;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  start(deadline: number): void {
    this.stop();
    this.deadline = deadline;
    this.firstStep.set(announcementOf(secondsLeft(deadline, Date.now())));
    this.update();
    if (!this.over()) {
      this.running.set(true);
      this.timer = setInterval(() => this.update(), 1000);
    }
  }

  stop(): void {
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    this.running.set(false);
  }

  private update(): void {
    const seconds = secondsLeft(this.deadline, Date.now());
    this.seconds.set(seconds);
    this.step.set(announcementOf(seconds));
    this.over.set(seconds === 0);
    if (seconds === 0) {
      this.stop();
    }
  }
}
