// Pure: score inquiries (Nationals 2027, Julia's approved mockup 2026-12-07). Each printed inquiry form carries a number and two
// QR codes: the form's own (staff open the inquiry) and the athlete stub's (upload a video; anyone with the stub, no login).
//   form:  https://scorecards.unitedclubgymnastics.org/#/i/<meetId>/<number>
//   stub:  https://scorecards.unitedclubgymnastics.org/#/v/<meetId>/<number>-<key>
//   staff: https://scorecards.unitedclubgymnastics.org/#/staff/<meetId>/<code>   (unlocks a device as meet staff)
// Firestore (project ucg-lineups, rules in ucg-lineups firestore.rules):
//   meets/{m}/inquiryForms/{number} = { discipline, key, printedAt }        printed forms (admins write; staff read)
//   meets/{m}/inquiries/{number}    = Inquiry fields below                   checked-in inquiries (staff read/write)
//   meets/{m}/inquiryVideos/{id}    = { number, key, path, name, size, at } one per uploaded video (anyone with the key adds)
//   meets/{m}/inquiryContacts/{n}   = { number, key, email, at }            the result email typed on the stub (key holder; staff read)
//   meets/{m}/inquiryMail/{n}-{ms}  = the server's log of result emails     (functions/; admins read)
//   meets/{m}/private/staff         = { code }                               the Staff QR's code (admins)
//   meets/{m}/staffDevices/{uid}    = { code, name, at }                     a device unlocked as staff
// Storage: inquiries/<m>/<number>/form/<intake|final>-<time>-<6>.jpg and inquiries/<m>/<number>/videos/<key>/<time>-<6>.<ext>.
import type { Discipline } from './apparatus';

export const SITE = 'https://scorecards.unitedclubgymnastics.org';

// --- numbers and links -------------------------------------------------------------------------------------------------

/** `0142`: four digits, 0001–9999. */
export const formatNumber = (n: number): string => String(n).padStart(4, '0');
export const isNumber = (s: string): boolean => /^\d{4}$/.test(s) && s !== '0000';

/** Each discipline prints its own block of numbers, so the first digit says which form it is: MAG 1001–1999, WAG 2001–2999,
 *  T&T 3001–3999 (Julia, 2026-12-14). Forms printed before this keep their old numbers and still check in. */
export const NUMBER_BLOCK: Record<Discipline, { min: number; max: number }> = {
  MAG: { min: 1001, max: 1999 },
  WAG: { min: 2001, max: 2999 },
  TNT: { min: 3001, max: 3999 },
};
export const inBlock = (d: Discipline, n: number): boolean => n >= NUMBER_BLOCK[d].min && n <= NUMBER_BLOCK[d].max;

/** The next number to print for a discipline: one after the highest printed in its block, or the block's first number. */
export function nextNumber(d: Discipline, printed: string[]): number {
  const mine = printed.map(Number).filter((n) => inBlock(d, n));
  return mine.length ? Math.max(...mine) + 1 : NUMBER_BLOCK[d].min;
}

/** What someone typed ("142", "#0142", " 0142 ") as a form number, or null. */
export function readNumber(text: string): string | null {
  const m = /^\s*#?\s*(\d{1,4})\s*$/.exec(text);
  if (!m) return null;
  const n = formatNumber(Number(m[1]));
  return isNumber(n) ? n : null;
}

const enc = encodeURIComponent;
export const formUrl = (meetId: string, number: string): string => `${SITE}/#/i/${enc(meetId)}/${number}`;
export const stubUrl = (meetId: string, number: string, key: string): string => `${SITE}/#/v/${enc(meetId)}/${number}-${key}`;
export const staffUrl = (meetId: string, code: string): string => `${SITE}/#/staff/${enc(meetId)}/${code}`;

const tail = (text: string, route: string) => new RegExp(`(?:#/${route}/|^/?${route}/)([^/#?\\s]+)/([^/#?\\s]+)$`).exec(text.trim());
const dec = (s: string): string | null => { try { return decodeURIComponent(s); } catch { return null; } };

/** `/i/<meetId>/<number>` (or the full link) back to its parts. */
export function parseFormPath(text: string): { meetId: string; number: string } | null {
  const m = tail(text, 'i');
  const meetId = m && dec(m[1]);
  return m && meetId && isNumber(m[2]) ? { meetId, number: m[2] } : null;
}

export const KEY_RE = /^[a-z0-9]{6}$/;
export function parseStubPath(text: string): { meetId: string; number: string; key: string } | null {
  const m = tail(text, 'v');
  const meetId = m && dec(m[1]);
  const p = m ? /^(\d{4})-([a-z0-9]{6})$/.exec(m[2]) : null;
  return meetId && p && isNumber(p[1]) ? { meetId, number: p[1], key: p[2] } : null;
}

export const CODE_RE = /^[a-z0-9]{12}$/;
export function parseStaffPath(text: string): { meetId: string; code: string } | null {
  const m = tail(text, 'staff');
  const meetId = m && dec(m[1]);
  return meetId && m && CODE_RE.test(m[2]) ? { meetId, code: m[2] } : null;
}

const ALNUM = 'abcdefghijklmnopqrstuvwxyz0123456789';
export function randomToken(length: number, random: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < length; i++) s += ALNUM[Math.floor(random() * 36)];
  return s;
}
/** A stub's upload key (6 characters: the QR stays small; the rules also need the number). */
export const newKey = (random?: () => number) => randomToken(6, random);
/** The Staff QR's code (12 characters). */
export const newStaffCode = (random?: () => number) => randomToken(12, random);

// --- what the athlete circled ---------------------------------------------------------------------------------------

/** The categories on each discipline's paper form; the Rules Rep taps every one the athlete circled. MAG's form has no list,
 *  so its evaluation table's columns stand in. */
export const CATEGORIES: Record<Discipline, string[]> = {
  WAG: ['Start Value', 'Neutral Deductions', 'Score Range', 'Falls or Unusual Occurrences'],
  MAG: ['Skill Value', 'Neutral Deductions', 'Element Group', 'Bonus'],
  TNT: ['Element #', 'Routine DD', 'Penalties', 'Landing Deductions', 'Interruption'],
};

export const DISCIPLINE_NAME: Record<Discipline, string> = { WAG: 'WAG', MAG: 'MAG', TNT: 'T&T' };

// --- the inquiry ----------------------------------------------------------------------------------------------------

export type Status = 'judge' | 'scoring' | 'done';
export const STATUS_LABEL: Record<Status, string> = { judge: 'With judge', scoring: 'Needs scoring', done: 'Handled' };

export interface Inquiry {
  number: string;
  discipline: Discipline;
  status: Status;
  athlete: string;
  club: string;
  sessionId: string;
  sessionTitle: string;
  /** Scorecard event code (FX, UB, TR, SY…) and squad letter or synchro flight, as the scorecard QR spells them. */
  event: string;
  squad: string;
  categories: string[];
  /** Entered by hand (the athlete was not found on a published sheet). */
  byHand: boolean;
  checkedInAt: Date | null;
  checkedInBy: string;
  judgeDoneAt: Date | null;
  judgeDoneBy: string;
  outcome: '' | 'changed' | 'nochange';
  oldScore: string;
  newScore: string;
  closedAt: Date | null;
  closedBy: string;
  /** End-of-session paper check: score verification has the paper form and signed it (null = not yet). Only once handled. */
  paperSignedAt: Date | null;
  paperSignedBy: string;
  /** When staff last opened this inquiry's videos: a video added after it shows as new. */
  videosSeenAt: Date | null;
  /** The inquirer's email as the rules desk typed it from the paper ('' when none). The stub page can give one too
   *  (inquiryContacts/{number}); that one wins, since the athlete typed it themself. */
  email: string;
  /** Scoring's summary of the judge's decision, for the result email. */
  resultNote: string;
  /** Where the result email goes, fixed when it is requested ('' = no email). */
  emailTo: string;
  /** Set by scoring when closing (or "Send again"): the server emails the result once per value. */
  emailRequestedAt: Date | null;
  /** Written only by the server: how the email for `emailStatusFor` (= the emailRequestedAt it answered) went. */
  emailStatus: '' | 'sent' | 'failed';
  emailStatusFor: Date | null;
  emailError: string;
  updatedAt: Date | null;
}

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const time = (v: unknown): Date | null => {
  if (v instanceof Date) return v;
  const t = v as { toDate?: () => Date } | null;
  return t && typeof t.toDate === 'function' ? t.toDate() : null;
};
const disc = (v: unknown): Discipline => (v === 'WAG' || v === 'MAG' || v === 'TNT' ? v : 'WAG');

/** A stored inquiry, tolerating anything malformed. */
export function parseInquiry(number: string, raw: unknown): Inquiry {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const status: Status = d.status === 'scoring' || d.status === 'done' ? d.status : 'judge';
  return {
    number,
    discipline: disc(d.discipline),
    status,
    athlete: str(d.athlete),
    club: str(d.club),
    sessionId: str(d.sessionId),
    sessionTitle: str(d.sessionTitle),
    event: str(d.event),
    squad: str(d.squad),
    categories: Array.isArray(d.categories) ? d.categories.filter((c): c is string => typeof c === 'string') : [],
    byHand: d.byHand === true,
    checkedInAt: time(d.checkedInAt),
    checkedInBy: str(d.checkedInBy),
    judgeDoneAt: time(d.judgeDoneAt),
    judgeDoneBy: str(d.judgeDoneBy),
    outcome: d.outcome === 'changed' || d.outcome === 'nochange' ? d.outcome : '',
    oldScore: str(d.oldScore, 20),
    newScore: str(d.newScore, 20),
    closedAt: time(d.closedAt),
    closedBy: str(d.closedBy),
    paperSignedAt: time(d.paperSignedAt),
    paperSignedBy: str(d.paperSignedBy),
    videosSeenAt: time(d.videosSeenAt),
    email: str(d.email, MAX_EMAIL),
    resultNote: str(d.resultNote, MAX_NOTE),
    emailTo: str(d.emailTo, MAX_EMAIL),
    emailRequestedAt: time(d.emailRequestedAt),
    emailStatus: d.emailStatus === 'sent' || d.emailStatus === 'failed' ? d.emailStatus : '',
    emailStatusFor: time(d.emailStatusFor),
    emailError: str(d.emailError, 300),
    updatedAt: time(d.updatedAt),
  };
}

// --- the result email -----------------------------------------------------------------------------------------------

export const MAX_EMAIL = 254;
export const MAX_NOTE = 2000;

/** `name@example.com`, trimmed and lowercased, or null when it isn't one (one address; no spaces, commas or angle brackets). */
export function cleanEmail(text: string): string | null {
  const e = text.trim().toLowerCase();
  return e.length <= MAX_EMAIL && /^[^\s@,;<>()"]+@[^\s@,;<>()"]+\.[a-z]{2,}$/.test(e) ? e : null;
}

/** The address the result goes to: the one the athlete typed on the stub page, else the rules desk's from the paper. */
export const resultAddress = (inq: Pick<Inquiry, 'email'>, stubEmail: string): string => cleanEmail(stubEmail) ?? cleanEmail(inq.email) ?? '';

export type EmailState = 'none' | 'sending' | 'sent' | 'failed';

/** Where the latest requested email stands: the server's answer counts only if it answered this request. */
export function emailState(i: Pick<Inquiry, 'emailRequestedAt' | 'emailStatus' | 'emailStatusFor'>): EmailState {
  if (!i.emailRequestedAt) return 'none';
  if (!i.emailStatus || i.emailStatusFor?.getTime() !== i.emailRequestedAt.getTime()) return 'sending';
  return i.emailStatus;
}

export interface InquiryVideo {
  id: string;
  number: string;
  path: string;
  name: string;
  size: number;
  at: Date | null;
}

export function parseVideo(id: string, raw: unknown): InquiryVideo | null {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (!isNumber(str(d.number)) || !str(d.path, 400)) return null;
  return { id, number: str(d.number), path: str(d.path, 400), name: str(d.name), size: typeof d.size === 'number' ? d.size : 0, at: time(d.at) };
}

/** Whether any video came in after staff last opened the inquiry's videos (never opened: any video is new). */
export function hasNewVideo(inq: Pick<Inquiry, 'videosSeenAt'> | null, videos: InquiryVideo[]): boolean {
  if (videos.length === 0) return false;
  const seen = inq?.videosSeenAt?.getTime() ?? -Infinity;
  return videos.some((v) => (v.at?.getTime() ?? Infinity) > seen);
}

/** `Score changed 8.950 → 9.150` / `No change`. */
export function outcomeText(i: Pick<Inquiry, 'outcome' | 'oldScore' | 'newScore'>): string {
  if (i.outcome === 'nochange') return 'No change';
  if (i.outcome !== 'changed') return '';
  return i.oldScore || i.newScore ? `Score changed ${i.oldScore || '?'} → ${i.newScore || '?'}` : 'Score changed';
}

/** The queue: needing scoring first, oldest judge sign-off first; with judges by check-in; done newest first. */
export function queueOrder(list: Inquiry[], status: Status): Inquiry[] {
  const t = (d: Date | null) => d?.getTime() ?? 0;
  const rows = list.filter((i) => i.status === status);
  if (status === 'scoring') return rows.sort((a, b) => t(a.judgeDoneAt) - t(b.judgeDoneAt) || a.number.localeCompare(b.number));
  if (status === 'judge') return rows.sort((a, b) => t(a.checkedInAt) - t(b.checkedInAt) || a.number.localeCompare(b.number));
  return rows.sort((a, b) => t(b.closedAt) - t(a.closedAt) || b.number.localeCompare(a.number));
}

export interface PaperSession {
  sessionId: string;
  title: string;
  /** Handled inquiries, in form-number order (the order of a sorted stack of paper). */
  handled: Inquiry[];
  signed: number;
  /** Still with the judge or needing scoring: the session can't be finished yet. */
  open: Inquiry[];
}

/** The end-of-session paper check: each session's handled inquiries, and what is still open. */
export function paperCheck(list: Inquiry[]): PaperSession[] {
  const by = new Map<string, PaperSession>();
  for (const i of [...list].sort((a, b) => a.number.localeCompare(b.number))) {
    const s = by.get(i.sessionId) ?? { sessionId: i.sessionId, title: i.sessionTitle, handled: [], signed: 0, open: [] };
    by.set(i.sessionId, s);
    if (i.status !== 'done') { s.open.push(i); continue; }
    s.handled.push(i);
    if (i.paperSignedAt) s.signed++;
  }
  return [...by.values()].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
}

// --- files ----------------------------------------------------------------------------------------------------------

const stamp = (at: Date) => at.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

export type FormStage = 'intake' | 'final';
export const formPhotoFolder = (meetId: string, number: string) => `inquiries/${enc(meetId)}/${number}/form`;
export const formPhotoPath = (meetId: string, number: string, stage: FormStage, at: Date, random?: () => number) =>
  `${formPhotoFolder(meetId, number)}/${stage}-${stamp(at)}-${randomToken(6, random)}.jpg`;

/** `intake` / `final` and when, from a form photo's file name; null when it is not one. */
export function formPhotoInfo(fileName: string): { stage: FormStage; at: Date } | null {
  const m = /^(intake|final)-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z-[a-z0-9]{6}\.jpg$/.exec(fileName);
  return m ? { stage: m[1] as FormStage, at: new Date(Date.UTC(+m[2], +m[3] - 1, +m[4], +m[5], +m[6], +m[7])) } : null;
}

const VIDEO_EXT: Record<string, string> = { 'video/quicktime': 'mov', 'video/mp4': 'mp4', 'video/x-m4v': 'm4v', 'video/webm': 'webm', 'video/3gpp': '3gp' };
export const VIDEO_EXTS = ['mov', 'mp4', 'm4v', 'webm', '3gp'];

/** The stored extension and content type for a picked video (by its type, else its name's extension; else mp4). */
export function videoKind(file: { name: string; type: string }): { ext: string; contentType: string } {
  const byType = VIDEO_EXT[file.type];
  if (byType) return { ext: byType, contentType: file.type };
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? '';
  if (VIDEO_EXTS.includes(ext)) {
    const type = Object.entries(VIDEO_EXT).find(([, e]) => e === ext)?.[0] ?? 'video/mp4';
    return { ext, contentType: type };
  }
  return { ext: 'mp4', contentType: file.type.startsWith('video/') ? file.type : 'video/mp4' };
}

/** The most forms one print link makes. */
export const MAX_PRINT = 200;

export const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
export const videoPath = (meetId: string, number: string, key: string, ext: string, at: Date, random?: () => number) =>
  `inquiries/${enc(meetId)}/${number}/videos/${key}/${stamp(at)}-${randomToken(6, random)}.${ext}`;

/** `1.2 GB`, `340 MB`, `12 KB`. */
export function sizeText(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** `3:12 PM` in the viewer's time zone. */
export const clockTime = (d: Date | null): string => (d ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
