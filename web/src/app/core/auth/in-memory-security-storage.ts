import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { AbstractSecurityStorage } from 'angular-auth-oidc-client';

/**
 * The only library entries that must survive the redirect to Keycloak and back: state, nonce and PKCE verifier.
 * Tokens (authnResult, authzData), user data, signing keys and endpoints never leave memory.
 */
export const REDIRECT_FLOW_KEYS = ['authStateControl', 'authNonce', 'codeVerifier'] as const;

/** sessionStorage prefix for the flow entries; one entry per OIDC config id. */
export const FLOW_STORAGE_PREFIX = 'nuzul.oidc.flow.';

/**
 * Security storage for angular-auth-oidc-client that keeps everything in memory (docs/security-nuzul.md §3).
 *
 * The library stores one JSON blob per config id ({ authnResult, authzData, codeVerifier, ... }) through this class.
 * Right before the authorize redirect, {@link persistFlowData} copies only {@link REDIRECT_FLOW_KEYS} to
 * sessionStorage; on the next page load they are read back into memory and removed from sessionStorage at once.
 * A reload therefore loses the tokens on purpose: the silent prompt=none check signs the user back in.
 */
@Injectable({ providedIn: 'root' })
export class InMemorySecurityStorage implements AbstractSecurityStorage {
  private readonly doc = inject(DOCUMENT);
  private readonly blobs = new Map<string, string>();

  constructor() {
    this.restoreFlowData();
  }

  read(key: string): string | null {
    return this.blobs.get(key) ?? null;
  }

  write(key: string, value: string): void {
    this.blobs.set(key, value);
  }

  remove(key: string): void {
    this.blobs.delete(key);
  }

  clear(): void {
    this.blobs.clear();
  }

  /** Called just before leaving for Keycloak's authorize endpoint. */
  persistFlowData(): void {
    const session = this.sessionStorage();
    if (!session) {
      return;
    }
    for (const [configId, blob] of this.blobs) {
      const flow = pickFlowKeys(parseBlob(blob));
      if (Object.keys(flow).length > 0) {
        try {
          session.setItem(FLOW_STORAGE_PREFIX + configId, JSON.stringify(flow));
        } catch {
          // storage full or blocked: the callback will fail state validation and the user stays signed out
        }
      }
    }
  }

  private restoreFlowData(): void {
    const session = this.sessionStorage();
    if (!session) {
      return;
    }
    const keys = Array.from({ length: session.length }, (_, i) => session.key(i)).filter(
      (k): k is string => !!k && k.startsWith(FLOW_STORAGE_PREFIX),
    );
    for (const storageKey of keys) {
      const flow = pickFlowKeys(parseBlob(session.getItem(storageKey)));
      session.removeItem(storageKey);
      if (Object.keys(flow).length > 0) {
        this.blobs.set(storageKey.slice(FLOW_STORAGE_PREFIX.length), JSON.stringify(flow));
      }
    }
  }

  private sessionStorage(): Storage | null {
    try {
      return this.doc.defaultView?.sessionStorage ?? null;
    } catch {
      return null;
    }
  }
}

function parseBlob(blob: string | null): Record<string, unknown> {
  if (!blob) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(blob);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function pickFlowKeys(blob: Record<string, unknown>): Record<string, string> {
  const flow: Record<string, string> = {};
  for (const key of REDIRECT_FLOW_KEYS) {
    const value = blob[key];
    if (typeof value === 'string' && value !== '') {
      flow[key] = value;
    }
  }
  return flow;
}
