import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { HoldRequest } from '../core/api/reservation.api';

/** sessionStorage prefix; the rest of the key names the attempt (room type, stay, rooms). */
export const HOLD_KEY_PREFIX = 'nuzul.holdKey.';

/**
 * A hold lasts 10 minutes. A key reused near that age would replay a hold with seconds left, and an older one a hold
 * that has ended, so after 9 minutes it counts as gone and the attempt starts again with a new key.
 */
export const HOLD_KEY_TTL_MS = 9 * 60 * 1000;

interface StoredKey {
  readonly key: string;
  readonly createdAt: number;
}

function attemptOf(request: HoldRequest): string {
  return HOLD_KEY_PREFIX + [request.roomTypeId, request.checkIn, request.checkOut, request.rooms].join('|');
}

/** The stored value, or null when it is unreadable (not ours, or from an older format). */
function parse(value: string | null | undefined): StoredKey | null {
  if (!value) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      parsed &&
      typeof parsed === 'object' &&
      'key' in parsed &&
      'createdAt' in parsed &&
      typeof parsed.key === 'string' &&
      parsed.key !== '' &&
      typeof parsed.createdAt === 'number' &&
      Number.isFinite(parsed.createdAt)
    ) {
      return { key: parsed.key, createdAt: parsed.createdAt };
    }
  } catch {
    // not JSON
  }
  return null;
}

function isFresh(stored: StoredKey | null | undefined, now: number): stored is StoredKey {
  return !!stored && now - stored.createdAt < HOLD_KEY_TTL_MS && stored.createdAt <= now;
}

/**
 * One Idempotency-Key per hold attempt, kept until the attempt ends or the hold it could replay has expired. A double
 * click, a retry after a network error or a reload mid-request re-sends the same key, so the API replays the first
 * hold instead of making a second one. sessionStorage (this tab only) holds just the random key and when it was
 * made, never a token; when storage is blocked the keys last for this page only.
 */
@Injectable({ providedIn: 'root' })
export class HoldKeyStore {
  private readonly doc = inject(DOCUMENT);
  private readonly memory = new Map<string, StoredKey>();

  constructor() {
    this.sweep();
  }

  /** The attempt's key: the stored one while fresh, else a new random UUID, stored. */
  keyFor(request: HoldRequest): string {
    const attempt = attemptOf(request);
    const now = Date.now();
    const known = this.read(attempt);
    if (isFresh(known, now)) {
      return known.key;
    }
    const stored: StoredKey = { key: crypto.randomUUID(), createdAt: now };
    this.memory.set(attempt, stored);
    try {
      this.doc.defaultView?.sessionStorage.setItem(attempt, JSON.stringify(stored));
    } catch {
      // storage blocked: the memory copy still covers double clicks and retries on this page
    }
    return stored.key;
  }

  /** The attempt ended (a hold, or an answer a retry would not change): the next attempt gets a new key. */
  clear(request: HoldRequest): void {
    const attempt = attemptOf(request);
    this.memory.delete(attempt);
    try {
      this.doc.defaultView?.sessionStorage.removeItem(attempt);
    } catch {
      // storage blocked: nothing was stored there
    }
  }

  private read(attempt: string): StoredKey | null {
    try {
      const stored = parse(this.doc.defaultView?.sessionStorage.getItem(attempt));
      if (stored) {
        return stored;
      }
    } catch {
      // storage blocked: fall back to memory
    }
    return this.memory.get(attempt) ?? null;
  }

  /** Drops this tab's expired or unreadable keys, so abandoned attempts do not pile up. */
  private sweep(): void {
    try {
      const storage = this.doc.defaultView?.sessionStorage;
      const now = Date.now();
      const stale: string[] = [];
      for (let i = 0; storage && i < storage.length; i++) {
        const name = storage.key(i);
        if (name?.startsWith(HOLD_KEY_PREFIX) && !isFresh(parse(storage.getItem(name)), now)) {
          stale.push(name);
        }
      }
      stale.forEach((name) => storage?.removeItem(name));
    } catch {
      // storage blocked: nothing to sweep
    }
  }
}
