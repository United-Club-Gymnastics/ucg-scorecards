// Firestore and Storage for score inquiries (paths in src/lib/inquiry.ts; who may do what: ucg-lineups firestore.rules and
// storage.rules here). Staff are admins (Google) and devices unlocked by the meet's Staff QR (anonymous sign-in plus
// meets/{m}/staffDevices/{uid}). The athlete's stub uploads with only the anonymous sign-in and the stub's key.
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore/lite';
import { getDownloadURL, list, listAll, ref, uploadBytes, uploadBytesResumable, type UploadTask } from 'firebase/storage';
import type { Discipline } from './apparatus';
import { auth, db, storage } from './firebase';
import {
  cleanEmail, formPhotoFolder, formPhotoInfo, MAX_NOTE, newKey, newStaffCode, parseInquiry, parseVideo, type FormStage, type Inquiry, type InquiryVideo,
} from './inquiry';
import { rosterFromPublicSheet, type RosterEntry } from './roster';
import { photoTime } from './sheet';

const meetDoc = (meetId: string, ...path: string[]) => doc(db, 'meets', meetId, ...path);

// --- staff devices --------------------------------------------------------------------------------------------------

const NAME_KEY = 'ucg-scorecards:staff-name';
export const rememberedName = (): string => { try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; } };
const rememberName = (n: string) => { try { localStorage.setItem(NAME_KEY, n); } catch { /* private window */ } };

/** This device's staff record for the meet ({ name }), or null when it is not unlocked. */
export async function staffDevice(meetId: string): Promise<{ name: string } | null> {
  const uid = auth.currentUser?.uid;
  if (!uid) return null;
  try {
    const snap = await getDoc(meetDoc(meetId, 'staffDevices', uid));
    return snap.exists() ? { name: String(snap.data().name ?? '') } : null;
  } catch {
    return null;
  }
}

/** Unlocks this (anonymously signed-in) device as staff with the Staff QR's code; the rules check the code. */
export async function enrollStaff(meetId: string, code: string, name: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('not signed in');
  await setDoc(meetDoc(meetId, 'staffDevices', uid), { code, name: name.trim().slice(0, 60), at: serverTimestamp() });
  rememberName(name.trim());
}

/** Admins: the meet's Staff QR code ('' when none has been made). */
export async function loadStaffCode(meetId: string): Promise<string> {
  const snap = await getDoc(meetDoc(meetId, 'private', 'staff'));
  return snap.exists() && typeof snap.data().code === 'string' ? snap.data().code : '';
}

/** Admins: how many devices are unlocked as staff. */
export async function countStaffDevices(meetId: string): Promise<number> {
  return (await getDocs(collection(db, 'meets', meetId, 'staffDevices'))).size;
}

/** Admins: a new Staff QR code; every device unlocked with the old one is locked again. */
export async function resetStaffCode(meetId: string): Promise<string> {
  const code = newStaffCode();
  await setDoc(meetDoc(meetId, 'private', 'staff'), { code, at: serverTimestamp() });
  const devices = await getDocs(collection(db, 'meets', meetId, 'staffDevices'));
  await Promise.all(devices.docs.map((d) => deleteDoc(d.ref)));
  return code;
}

// --- printed forms --------------------------------------------------------------------------------------------------

export interface FormRecord { discipline: Discipline; key: string }

const toForm = (d: Record<string, unknown>): FormRecord | null =>
  (d.discipline === 'WAG' || d.discipline === 'MAG' || d.discipline === 'TNT') && typeof d.key === 'string' ? { discipline: d.discipline, key: d.key } : null;

/** Staff and admins: a printed form's discipline and stub key; null when that number was never printed. */
export async function loadForm(meetId: string, number: string): Promise<FormRecord | null> {
  const snap = await getDoc(meetDoc(meetId, 'inquiryForms', number));
  return snap.exists() ? toForm(snap.data()) : null;
}

/**
 * Admins, before printing: each number's stub key. A number printed before keeps its key (a reprint works with the first
 * copy's stub). A number printed before for another discipline is refused, naming the numbers.
 */
/** Saves the numbers about to be printed (a reprint keeps its key). `fresh` lists the numbers this call created. */
export async function prepareForms(meetId: string, discipline: Discipline, numbers: string[]): Promise<{ keys: Map<string, string>; fresh: string[] }> {
  const existing = await getDocs(collection(db, 'meets', meetId, 'inquiryForms'));
  const have = new Map(existing.docs.map((d) => [d.id, toForm(d.data())]));
  const clash = numbers.filter((n) => { const f = have.get(n); return f && f.discipline !== discipline; });
  if (clash.length) throw new Error(`Already printed for another discipline: ${clash.slice(0, 8).join(', ')}${clash.length > 8 ? '…' : ''}`);
  const keys = new Map<string, string>();
  const fresh: string[] = [];
  for (const n of numbers) {
    const f = have.get(n);
    if (f) keys.set(n, f.key);
    else { keys.set(n, newKey()); fresh.push(n); }
  }
  for (let i = 0; i < fresh.length; i += 400) {
    const batch = writeBatch(db);
    for (const n of fresh.slice(i, i + 400)) batch.set(meetDoc(meetId, 'inquiryForms', n), { discipline, key: keys.get(n), printedAt: serverTimestamp() });
    await batch.commit();
  }
  return { keys, fresh };
}

/** "Viewed, not printed" (Julia, 2026-12-14): gives back numbers that were just saved for printing but never printed, so the
 *  next print starts at them again. Skips any number that has since been checked in. Returns the numbers released. */
export async function releaseForms(meetId: string, numbers: string[]): Promise<string[]> {
  const released: string[] = [];
  for (const n of numbers) {
    if ((await getDoc(meetDoc(meetId, 'inquiries', n))).exists()) continue;
    await deleteDoc(meetDoc(meetId, 'inquiryForms', n));
    released.push(n);
  }
  return released;
}

/** Admins: the printed numbers per discipline, for "Print forms" (the next free number). */
export async function printedNumbers(meetId: string): Promise<Record<Discipline, string[]>> {
  const out: Record<Discipline, string[]> = { WAG: [], MAG: [], TNT: [] };
  for (const d of (await getDocs(collection(db, 'meets', meetId, 'inquiryForms'))).docs) {
    const f = toForm(d.data());
    if (f) out[f.discipline].push(d.id);
  }
  for (const k of Object.keys(out) as Discipline[]) out[k].sort();
  return out;
}

// --- inquiries ------------------------------------------------------------------------------------------------------

export async function loadInquiry(meetId: string, number: string): Promise<Inquiry | null> {
  const snap = await getDoc(meetDoc(meetId, 'inquiries', number));
  return snap.exists() ? parseInquiry(number, snap.data()) : null;
}

export interface CheckIn {
  number: string;
  discipline: Discipline;
  athlete: string;
  club: string;
  sessionId: string;
  sessionTitle: string;
  event: string;
  squad: string;
  categories: string[];
  byHand: boolean;
  /** The inquirer's email from the paper ('' when none). */
  email: string;
  by: string;
}

/** The Rules Rep checks a form in: it goes to the judge. */
export async function checkIn(meetId: string, c: CheckIn): Promise<void> {
  await setDoc(meetDoc(meetId, 'inquiries', c.number), {
    number: c.number, discipline: c.discipline, status: 'judge',
    athlete: c.athlete, club: c.club, sessionId: c.sessionId, sessionTitle: c.sessionTitle, event: c.event, squad: c.squad,
    categories: c.categories, byHand: c.byHand, email: c.email,
    checkedInAt: serverTimestamp(), checkedInBy: c.by,
    judgeDoneAt: null, judgeDoneBy: '', outcome: '', oldScore: '', newScore: '', closedAt: null, closedBy: '',
    videosSeenAt: null, updatedAt: serverTimestamp(),
  });
}

/** Corrects the athlete, sheet or categories after check-in. */
export const editDetails = (meetId: string, number: string, c: Omit<CheckIn, 'number' | 'discipline' | 'by'>) =>
  updateDoc(meetDoc(meetId, 'inquiries', number), {
    athlete: c.athlete, club: c.club, sessionId: c.sessionId, sessionTitle: c.sessionTitle, event: c.event, squad: c.squad,
    categories: c.categories, byHand: c.byHand, email: c.email, updatedAt: serverTimestamp(),
  });

/** The Rules Rep has photographed the judged form: scoring is flagged. */
export const judgeDone = (meetId: string, number: string, by: string) =>
  updateDoc(meetDoc(meetId, 'inquiries', number), { status: 'scoring', judgeDoneAt: serverTimestamp(), judgeDoneBy: by, updatedAt: serverTimestamp() });

/** Back to the judge (sent on by mistake, or the decision isn't clear). */
export const backToJudge = (meetId: string, number: string) =>
  updateDoc(meetDoc(meetId, 'inquiries', number), { status: 'judge', judgeDoneAt: null, judgeDoneBy: '', updatedAt: serverTimestamp() });

/** Score verification records the outcome and the summary: handled. With an address, the server emails the result (once per request). */
export const closeInquiry = (meetId: string, number: string, o: { outcome: 'changed' | 'nochange'; oldScore: string; newScore: string; note: string; emailTo: string; by: string }) =>
  updateDoc(meetDoc(meetId, 'inquiries', number), {
    status: 'done', outcome: o.outcome, oldScore: o.outcome === 'changed' ? o.oldScore.trim().slice(0, 20) : '',
    newScore: o.outcome === 'changed' ? o.newScore.trim().slice(0, 20) : '', resultNote: o.note.trim().slice(0, MAX_NOTE),
    emailTo: o.emailTo, emailRequestedAt: o.emailTo ? serverTimestamp() : null,
    closedAt: serverTimestamp(), closedBy: o.by, updatedAt: serverTimestamp(),
  });

/** Emails the result again (it failed, or the address was corrected). */
export const sendResultAgain = (meetId: string, number: string, emailTo: string) =>
  updateDoc(meetDoc(meetId, 'inquiries', number), { emailTo, emailRequestedAt: serverTimestamp(), updatedAt: serverTimestamp() });

/** Marks a handled inquiry not handled (a mistake in the outcome); its paper must be signed again. The summary stays, to edit; closing again re-sends. */
export const reopenInquiry = (meetId: string, number: string) =>
  updateDoc(meetDoc(meetId, 'inquiries', number), { status: 'scoring', outcome: '', oldScore: '', newScore: '', closedAt: null, closedBy: '', emailRequestedAt: null, paperSignedAt: null, paperSignedBy: '', updatedAt: serverTimestamp() });

/** The end-of-session paper check: the paper form is here and signed (or not, undoing it). */
export const signPaper = (meetId: string, number: string, signed: boolean, by: string) =>
  updateDoc(meetDoc(meetId, 'inquiries', number), { paperSignedAt: signed ? serverTimestamp() : null, paperSignedBy: signed ? by : '', updatedAt: serverTimestamp() });

/** Staff opened the videos: a later video shows as new again. */
export const markVideosSeen = (meetId: string, number: string) =>
  updateDoc(meetDoc(meetId, 'inquiries', number), { videosSeenAt: serverTimestamp(), updatedAt: serverTimestamp() });

const toMillis = (d: Date) => d.getTime();

/** Every inquiry of the meet, or only those changed after `since` (the queue asks again every few seconds). */
export async function loadInquiries(meetId: string, since?: Date): Promise<Inquiry[]> {
  const c = collection(db, 'meets', meetId, 'inquiries');
  const snap = await getDocs(since ? query(c, where('updatedAt', '>', since)) : c);
  return snap.docs.map((d) => parseInquiry(d.id, d.data()));
}

/** Admins: the inquiries on one scorecard (session, event, squad). */
export async function inquiriesForSheet(meetId: string, sessionId: string, event: string, squad: string): Promise<Inquiry[]> {
  const snap = await getDocs(query(collection(db, 'meets', meetId, 'inquiries'), where('sessionId', '==', sessionId), where('event', '==', event), where('squad', '==', squad)));
  return snap.docs.map((d) => parseInquiry(d.id, d.data())).sort((a, b) => a.number.localeCompare(b.number));
}

// --- videos ---------------------------------------------------------------------------------------------------------

export async function loadVideos(meetId: string, opts: { number?: string; since?: Date } = {}): Promise<InquiryVideo[]> {
  const c = collection(db, 'meets', meetId, 'inquiryVideos');
  const q = opts.number ? query(c, where('number', '==', opts.number)) : opts.since ? query(c, where('at', '>', opts.since)) : c;
  const snap = await getDocs(q);
  return snap.docs.flatMap((d) => { const v = parseVideo(d.id, d.data()); return v ? [v] : []; })
    .sort((a, b) => (a.at ? toMillis(a.at) : Infinity) - (b.at ? toMillis(b.at) : Infinity));
}

export function startVideoUpload(path: string, file: Blob, contentType: string, fileName: string): UploadTask {
  return uploadBytesResumable(ref(storage, path), file, {
    contentType,
    contentDisposition: `attachment; filename="${fileName.replace(/["\\]/g, '').slice(0, 120)}"`,
  });
}

/** After the upload: the record staff see. The key is checked by the rules against the printed form's. */
export const recordVideo = (meetId: string, v: { number: string; key: string; path: string; name: string; size: number }) =>
  addDoc(collection(db, 'meets', meetId, 'inquiryVideos'), { ...v, name: v.name.slice(0, 120), at: serverTimestamp() });

export const fileUrl = (path: string): Promise<string> => getDownloadURL(ref(storage, path));

// --- the inquirer's email from the stub ---------------------------------------------------------------------------------

/** The athlete stub: where to email the result. Anyone holding the stub may set it (the rules check the key); only staff read it. */
export async function saveStubEmail(meetId: string, number: string, key: string, email: string): Promise<void> {
  const e = cleanEmail(email);
  if (!e) throw new Error('not an email');
  await setDoc(meetDoc(meetId, 'inquiryContacts', number), { number, key, email: e, at: serverTimestamp() });
}

/** Staff: the email the athlete gave on the stub page ('' when none). */
export async function loadStubEmail(meetId: string, number: string): Promise<string> {
  const snap = await getDoc(meetDoc(meetId, 'inquiryContacts', number));
  return snap.exists() && typeof snap.data().email === 'string' ? snap.data().email : '';
}

// --- form photos ----------------------------------------------------------------------------------------------------

export interface FormPhoto { path: string; stage: FormStage; at: Date }

export async function listFormPhotos(meetId: string, number: string): Promise<FormPhoto[]> {
  const res = await list(ref(storage, formPhotoFolder(meetId, number)), { maxResults: 50 });
  return res.items.flatMap((it) => { const i = formPhotoInfo(it.name); return i ? [{ path: it.fullPath, ...i }] : []; })
    .sort((a, b) => b.at.getTime() - a.at.getTime());
}

export const uploadFormPhoto = (path: string, jpeg: Blob) => uploadBytes(ref(storage, path), jpeg, { contentType: 'image/jpeg' });

// --- the athlete's scorecard ----------------------------------------------------------------------------------------

/** The newest scorecard photo of each page of one squad's sheet for an event (staff may view scorecards since inquiries). */
export async function scorecardPhotos(meetId: string, sessionId: string, event: string, squad: string): Promise<{ page: number; path: string; at: Date | null }[]> {
  const e = encodeURIComponent;
  const folder = await listAll(ref(storage, `scorecards/${e(meetId)}/${e(sessionId)}/${e(event)}/${e(squad)}`));
  const pages = await Promise.all(folder.prefixes.map(async (p) => {
    const items = (await list(p, { maxResults: 100 })).items.sort((a, b) => b.name.localeCompare(a.name));
    return items[0] ? { page: Number(p.name) || 1, path: items[0].fullPath, at: photoTime(items[0].name) } : null;
  }));
  return pages.filter((p): p is NonNullable<typeof p> => !!p).sort((a, b) => a.page - b.page);
}

// --- roster ---------------------------------------------------------------------------------------------------------

/** Every athlete on the meet's published sheets (staff may list them since inquiries). */
export async function loadRoster(meetId: string): Promise<RosterEntry[]> {
  const snap = await getDocs(collection(db, 'meets', meetId, 'publicSheets'));
  return snap.docs.flatMap((d) => rosterFromPublicSheet(d.id, d.data()));
}
