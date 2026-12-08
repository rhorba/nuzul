import { request } from '@playwright/test';
import { E2E_MAILPIT_URL } from './env';

/** One address of a Mailpit message. */
export interface MailAddress {
  readonly Name: string;
  readonly Address: string;
}

/** A message as listed by Mailpit (GET /api/v1/messages, /api/v1/search). */
export interface MailSummary {
  readonly ID: string;
  readonly Subject: string;
  readonly To: readonly MailAddress[];
  /** ISO timestamp Mailpit received it. */
  readonly Created: string;
}

/** A whole message (GET /api/v1/message/{ID}). */
export interface Mail {
  readonly ID: string;
  readonly Subject: string;
  readonly To: readonly MailAddress[];
  readonly Text: string;
  readonly HTML: string;
}

interface MessagesPage {
  readonly total: number;
  readonly messages: readonly MailSummary[];
}

async function getJson<T>(path: string): Promise<T> {
  const api = await request.newContext({ baseURL: E2E_MAILPIT_URL });
  try {
    const res = await api.get(path);
    if (!res.ok()) {
      throw new Error(`Mailpit ${path}: HTTP ${res.status()}`);
    }
    return (await res.json()) as T;
  } finally {
    await api.dispose();
  }
}

/** The latest messages, newest first. */
export async function listEmails(limit = 50): Promise<MessagesPage> {
  return getJson<MessagesPage>(`/api/v1/messages?limit=${limit}`);
}

/** One whole message, with its text and HTML bodies. */
export async function getEmail(id: string): Promise<Mail> {
  return getJson<Mail>(`/api/v1/message/${encodeURIComponent(id)}`);
}

/** Mailpit and the test runner may disagree on the time by this much (container clock). */
const CLOCK_SKEW_MS = 30_000;

/**
 * What to wait for. Match on something unique to the test, such as its hotel name (`stay.hotelName`, unique per
 * run) in the subject or body: the mailbox is shared by every run and test, and time alone cannot tell two of them
 * apart.
 */
export interface WaitForEmailOptions {
  /** Part of the subject (case-insensitive). */
  readonly subjectIncludes: string;
  /** Part of the text or HTML body (case-insensitive), e.g. the hotel name. */
  readonly bodyIncludes?: string;
  /** Only mail to this address. */
  readonly to?: string;
  /**
   * Coarse filter only: ignores mail received well before this moment (earlier runs). Widened by 30 s for clock
   * skew, so never rely on it to tell apart two messages of the same run.
   */
  readonly since?: Date;
  /** Default 30 s; the API's notification sender runs every APP_NOTIFICATION_INTERVAL (5 s). */
  readonly timeoutMs?: number;
}

/**
 * Polls Mailpit's search until a matching message arrives and returns it whole (newest match first). Throws when
 * none arrives in time.
 */
export async function waitForEmail(options: WaitForEmailOptions): Promise<Mail> {
  const { subjectIncludes, bodyIncludes, to, since, timeoutMs = 30_000 } = options;
  const terms = [`subject:"${subjectIncludes.replace(/"/g, '')}"`];
  if (to) {
    terms.push(`to:"${to}"`);
  }
  const path = `/api/v1/search?limit=50&query=${encodeURIComponent(terms.join(' '))}`;
  const notBefore = since ? since.getTime() - CLOCK_SKEW_MS : Number.NEGATIVE_INFINITY;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const page = await getJson<MessagesPage>(path);
    const candidates = page.messages.filter(
      (m) =>
        m.Subject.toLowerCase().includes(subjectIncludes.toLowerCase()) &&
        (!to || m.To.some((a) => a.Address.toLowerCase() === to.toLowerCase())) &&
        new Date(m.Created).getTime() >= notBefore,
    );
    for (const candidate of candidates) {
      const mail = await getEmail(candidate.ID);
      if (!bodyIncludes || `${mail.Text} ${mail.HTML}`.toLowerCase().includes(bodyIncludes.toLowerCase())) {
        return mail;
      }
    }
    if (Date.now() > deadline) {
      throw new Error(`waitForEmail: no message matching subject "${subjectIncludes}"${bodyIncludes ? ` and body "${bodyIncludes}"` : ''} in ${timeoutMs} ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}
