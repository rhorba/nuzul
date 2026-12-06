import { TestBed } from '@angular/core/testing';
import { HoldRequest } from '../core/api/reservation.api';
import { HOLD_KEY_PREFIX, HOLD_KEY_TTL_MS, HoldKeyStore } from './hold-key-store';

const request: HoldRequest = { roomTypeId: 'rt-1', checkIn: '2026-12-27', checkOut: '2026-12-29', rooms: 2 };
const ATTEMPT = `${HOLD_KEY_PREFIX}rt-1|2026-12-27|2026-12-29|2`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function create(): HoldKeyStore {
  return TestBed.inject(HoldKeyStore);
}

describe('HoldKeyStore', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    vi.useRealTimers();
  });

  it('gives one random UUID per attempt and the same one on every retry', () => {
    const store = create();
    const key = store.keyFor(request);
    expect(key).toMatch(UUID);
    expect(store.keyFor({ ...request })).toBe(key);
    expect(JSON.parse(sessionStorage.getItem(ATTEMPT)!)).toEqual({ key, createdAt: expect.any(Number) });
  });

  it('gives another attempt (room type, dates or rooms) its own key', () => {
    const store = create();
    const key = store.keyFor(request);
    const others = [
      store.keyFor({ ...request, roomTypeId: 'rt-2' }),
      store.keyFor({ ...request, checkIn: '2026-12-26' }),
      store.keyFor({ ...request, checkOut: '2026-12-30' }),
      store.keyFor({ ...request, rooms: 1 }),
    ];
    expect(new Set([key, ...others]).size).toBe(5);
  });

  it('survives a reload: a new store in the same tab reads the stored key', () => {
    const key = create().keyFor(request);
    TestBed.resetTestingModule();
    expect(create().keyFor(request)).toBe(key);
  });

  it('starts a new key once the attempt is cleared, leaving other attempts alone', () => {
    const store = create();
    const key = store.keyFor(request);
    const other = store.keyFor({ ...request, rooms: 1 });
    store.clear(request);
    expect(sessionStorage.length).toBe(1);
    const next = store.keyFor(request);
    expect(next).not.toBe(key);
    expect(store.keyFor({ ...request, rooms: 1 })).toBe(other);
  });

  it('treats a key as gone once a hold made with it would have expired', () => {
    vi.useFakeTimers({ now: new Date('2026-12-06T10:00:00Z') });
    const store = create();
    const key = store.keyFor(request);
    vi.advanceTimersByTime(HOLD_KEY_TTL_MS - 1);
    expect(store.keyFor(request)).toBe(key);
    vi.advanceTimersByTime(1);
    const next = store.keyFor(request);
    expect(next).not.toBe(key);
    expect(JSON.parse(sessionStorage.getItem(ATTEMPT)!)).toEqual({ key: next, createdAt: Date.now() });
  });

  it('expires a memory-only key the same way when storage is blocked', () => {
    vi.useFakeTimers({ now: new Date('2026-12-06T10:00:00Z') });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked');
    });
    const store = create();
    const key = store.keyFor(request);
    vi.advanceTimersByTime(HOLD_KEY_TTL_MS);
    expect(store.keyFor(request)).not.toBe(key);
  });

  it.each([
    ['plain text', 'not json'],
    ['an old bare key', '"0b7c1e1a-3f2b-4c55-9d1e-3a5b2c1d4e5f"'],
    ['no key', JSON.stringify({ createdAt: 1 })],
    ['an empty key', JSON.stringify({ key: '', createdAt: Date.now() })],
    ['no time', JSON.stringify({ key: 'k' })],
    ['a time in the future', JSON.stringify({ key: 'k', createdAt: Date.now() + 60_000 })],
  ])('ignores an unreadable stored value (%s) and makes a new key', (_, value) => {
    sessionStorage.setItem(ATTEMPT, value);
    const key = create().keyFor(request);
    expect(key).toMatch(UUID);
    expect(JSON.parse(sessionStorage.getItem(ATTEMPT)!).key).toBe(key);
  });

  it('sweeps expired and unreadable keys of this tab when built, leaving fresh keys and other entries', () => {
    const now = Date.now();
    sessionStorage.setItem(`${HOLD_KEY_PREFIX}old`, JSON.stringify({ key: 'a', createdAt: now - HOLD_KEY_TTL_MS }));
    sessionStorage.setItem(`${HOLD_KEY_PREFIX}junk`, 'junk');
    sessionStorage.setItem(`${HOLD_KEY_PREFIX}fresh`, JSON.stringify({ key: 'b', createdAt: now - 1000 }));
    sessionStorage.setItem('nuzul.auth.returnPath', '/hotels/h-1');
    create();
    expect(Object.keys(sessionStorage).sort()).toEqual(['nuzul.auth.returnPath', `${HOLD_KEY_PREFIX}fresh`]);
  });

  it('survives storage that throws while sweeping', () => {
    vi.spyOn(Storage.prototype, 'key').mockImplementation(() => {
      throw new DOMException('blocked');
    });
    sessionStorage.setItem(`${HOLD_KEY_PREFIX}junk`, 'junk');
    expect(() => create()).not.toThrow();
  });

  it('keeps keys in memory when storage is blocked', () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('blocked');
      });
    }
    const store = create();
    const key = store.keyFor(request);
    expect(key).toMatch(UUID);
    expect(store.keyFor(request)).toBe(key);
    store.clear(request);
    expect(store.keyFor(request)).not.toBe(key);
  });
});
