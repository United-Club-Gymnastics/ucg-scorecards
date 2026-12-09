// Pure: whether a change to meets/{m}/inquiries/{number} asks for the result email. Scoring asks by setting emailRequestedAt
// (closing with an address, or "Send again"); each value is answered once. The server's own status write leaves
// emailRequestedAt alone, so it never asks again.
import { cleanEmail } from '../../src/lib/inquiry';

type Doc = Record<string, unknown> | undefined;

const millis = (v: unknown): number | null => {
  const t = v as { toMillis?: () => number } | null | undefined;
  return t && typeof t.toMillis === 'function' ? t.toMillis() : null;
};

export interface SendRequest { to: string; requestedAt: number }

export function emailRequest(before: Doc, after: Doc): SendRequest | null {
  if (!after || after.status !== 'done') return null;
  const at = millis(after.emailRequestedAt);
  if (at === null || at === millis(before?.emailRequestedAt)) return null;
  const to = cleanEmail(typeof after.emailTo === 'string' ? after.emailTo : '');
  return to ? { to, requestedAt: at } : null;
}

/** A short reason staff can act on (shown on the inquiry next to "Send again"). */
export function failureText(err: unknown): string {
  const e = err as { code?: string; responseCode?: number; message?: string } | null;
  if (e?.code === 'EAUTH') return 'The sending account’s password was refused. Tell Julia.';
  if (e?.code === 'EENVELOPE' || (e?.responseCode && e.responseCode >= 550 && e.responseCode < 560)) return 'The address was refused. Check it, then send again.';
  if (e?.code === 'ETIMEDOUT' || e?.code === 'ECONNECTION' || e?.code === 'ESOCKET') return 'The email server didn’t answer. Try Send again in a minute.';
  return 'Something went wrong sending it. Try Send again in a minute.';
}
