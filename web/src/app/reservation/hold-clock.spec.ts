import { TestBed } from '@angular/core/testing';
import {
  HoldCountdown,
  announcementOf,
  clientDeadline,
  clockOffset,
  formatCountdown,
  secondsLeft,
} from './hold-clock';

const CLIENT_NOW = Date.parse('2026-12-06T10:00:00Z');

describe('clockOffset', () => {
  it('is server time minus client time, from the Date header, plus half a second for its truncation', () => {
    expect(clockOffset('Sun, 06 Dec 2026 10:00:00 GMT', CLIENT_NOW)).toBe(500);
  });

  it('is positive when the client clock is behind the server', () => {
    expect(clockOffset('Sun, 06 Dec 2026 10:02:00 GMT', CLIENT_NOW)).toBe(120_500);
  });

  it('is negative when the client clock is ahead of the server', () => {
    expect(clockOffset('Sun, 06 Dec 2026 09:55:30 GMT', CLIENT_NOW)).toBe(-269_500);
  });

  it('is 0 when the header is missing or unparseable', () => {
    expect(clockOffset(undefined, CLIENT_NOW)).toBe(0);
    expect(clockOffset(null, CLIENT_NOW)).toBe(0);
    expect(clockOffset('', CLIENT_NOW)).toBe(0);
    expect(clockOffset('yesterday-ish', CLIENT_NOW)).toBe(0);
  });
});

describe('countdown arithmetic', () => {
  it('moves the server deadline onto the client clock', () => {
    // The server says it is 10:02 when the client says 10:00: a hold ending at 10:12 server time ends at 10:10 here
    expect(clientDeadline('2026-12-06T10:12:00Z', 120_000)).toBe(Date.parse('2026-12-06T10:10:00Z'));
    expect(clientDeadline('2026-12-06T10:10:00Z', -60_000)).toBe(Date.parse('2026-12-06T10:11:00Z'));
  });

  it('treats an unreadable deadline as already over', () => {
    expect(clientDeadline('soon', 0)).toBe(Number.NEGATIVE_INFINITY);
    expect(secondsLeft(Number.NEGATIVE_INFINITY, CLIENT_NOW)).toBe(0);
  });

  it('counts whole seconds left, rounded up, never below 0', () => {
    expect(secondsLeft(CLIENT_NOW + 600_000, CLIENT_NOW)).toBe(600);
    expect(secondsLeft(CLIENT_NOW + 599_001, CLIENT_NOW)).toBe(600);
    expect(secondsLeft(CLIENT_NOW + 1, CLIENT_NOW)).toBe(1);
    expect(secondsLeft(CLIENT_NOW, CLIENT_NOW)).toBe(0);
    expect(secondsLeft(CLIENT_NOW - 5000, CLIENT_NOW)).toBe(0);
  });

  it('formats mm:ss', () => {
    expect(formatCountdown(600)).toBe('10:00');
    expect(formatCountdown(541)).toBe('09:01');
    expect(formatCountdown(59)).toBe('00:59');
    expect(formatCountdown(0)).toBe('00:00');
  });

  it('steps the announcement at each whole minute and once at 30 seconds', () => {
    expect(announcementOf(600)).toEqual({ key: 'hold.minutesLeft', count: 10 });
    expect(announcementOf(541)).toEqual({ key: 'hold.minutesLeft', count: 10 });
    expect(announcementOf(540)).toEqual({ key: 'hold.minutesLeft', count: 9 });
    expect(announcementOf(61)).toEqual({ key: 'hold.minutesLeft', count: 2 });
    expect(announcementOf(60)).toEqual({ key: 'hold.minuteLeft', count: 1 });
    expect(announcementOf(31)).toEqual({ key: 'hold.minuteLeft', count: 1 });
    expect(announcementOf(30)).toEqual({ key: 'hold.secondsLeft', count: 30 });
    expect(announcementOf(1)).toEqual({ key: 'hold.secondsLeft', count: 30 });
    expect(announcementOf(0)).toBeUndefined();
  });
});

describe('HoldCountdown', () => {
  let countdown: HoldCountdown;

  beforeEach(() => {
    vi.useFakeTimers({ now: CLIENT_NOW });
    TestBed.configureTestingModule({ providers: [HoldCountdown] });
    countdown = TestBed.inject(HoldCountdown);
  });

  afterEach(() => vi.useRealTimers());

  it('ticks every second towards the deadline', () => {
    countdown.start(CLIENT_NOW + 600_000);
    expect(countdown.seconds()).toBe(600);
    expect(countdown.time()).toBe('10:00');
    expect(countdown.running()).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(countdown.time()).toBe('09:59');
    vi.advanceTimersByTime(59_000);
    expect(countdown.time()).toBe('09:00');
  });

  it('announces nothing at the start, then each whole-minute step once', () => {
    countdown.start(CLIENT_NOW + 600_000);
    expect(countdown.announcement()).toBeUndefined();
    vi.advanceTimersByTime(59_000);
    expect(countdown.announcement()).toBeUndefined();
    vi.advanceTimersByTime(1000);
    expect(countdown.announcement()).toEqual({ key: 'hold.minutesLeft', count: 9 });
    vi.advanceTimersByTime(60_000);
    expect(countdown.announcement()).toEqual({ key: 'hold.minutesLeft', count: 8 });
    vi.advanceTimersByTime(7 * 60_000);
    expect(countdown.announcement()).toEqual({ key: 'hold.minuteLeft', count: 1 });
    vi.advanceTimersByTime(30_000);
    expect(countdown.announcement()).toEqual({ key: 'hold.secondsLeft', count: 30 });
  });

  it('keeps the same announcement object between steps, so the live region is not rewritten', () => {
    countdown.start(CLIENT_NOW + 600_000);
    vi.advanceTimersByTime(60_000);
    const nine = countdown.announcement();
    vi.advanceTimersByTime(30_000);
    expect(countdown.announcement()).toBe(nine);
  });

  it('after a gap (a throttled background tab), announces only the current step', () => {
    countdown.start(CLIENT_NOW + 600_000);
    vi.setSystemTime(CLIENT_NOW + 250_000);
    vi.advanceTimersByTime(1000);
    expect(countdown.time()).toBe('05:49');
    expect(countdown.announcement()).toEqual({ key: 'hold.minutesLeft', count: 6 });
  });

  it('expires at 0 and stops ticking', () => {
    countdown.start(CLIENT_NOW + 2000);
    expect(countdown.expired()).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(countdown.time()).toBe('00:00');
    expect(countdown.expired()).toBe(true);
    expect(countdown.running()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is expired at once for a deadline already passed, without a timer', () => {
    countdown.start(CLIENT_NOW - 1);
    expect(countdown.expired()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('restarts cleanly, and stop() clears the timer', () => {
    countdown.start(CLIENT_NOW + 600_000);
    countdown.start(CLIENT_NOW + 120_000);
    expect(vi.getTimerCount()).toBe(1);
    expect(countdown.time()).toBe('02:00');
    countdown.stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(countdown.running()).toBe(false);
    expect(countdown.expired()).toBe(false);
  });

  it('clears its timer when its injector is destroyed', () => {
    countdown.start(CLIENT_NOW + 600_000);
    expect(vi.getTimerCount()).toBe(1);
    TestBed.resetTestingModule();
    expect(vi.getTimerCount()).toBe(0);
  });
});
