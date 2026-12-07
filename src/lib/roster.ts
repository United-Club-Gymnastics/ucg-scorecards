// Pure: who competes where, read from UCG Lineups' published sheets (meets/{meetId}/publicSheets/{sessionId}: what the session's
// rotation sheet and scorecards print — names, full club names, squads; no emails, birth dates or contacts). The Rules Rep
// searches it to tie an inquiry to the athlete's scorecard sheet. The document shape is Lineups' src/lib/public-sheets.ts
// (`{ v: 1, title, input: <JSON of SessionExportInput> }`) and src/lib/pdf/session-input.ts; only the fields used here are read,
// and anything unexpected is skipped.
import type { Discipline } from './apparatus';

export interface RosterSheet {
  /** Scorecard event code (FX, UB, TR, SY…). */
  event: string;
  /** Squad letter, or the synchro flight's name. */
  squad: string;
}

export interface RosterEntry {
  /** The athlete's name (a synchro pair: both names as the sheet prints them). */
  name: string;
  club: string;
  sessionId: string;
  sessionTitle: string;
  discipline: Discipline;
  /** Every scorecard this athlete is on in the session, in the discipline's event order. */
  sheets: RosterSheet[];
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const s = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

const ARTISTIC_ORDER: Record<'MAG' | 'WAG', string[]> = { MAG: ['FX', 'PH', 'SR', 'VT', 'PB', 'HB'], WAG: ['VT', 'UB', 'BB', 'FX'] };
const TNT_ORDER = ['TR', 'DM', 'TU', 'SY'];

/** One session's published sheet as roster entries; [] when it is missing or not readable. */
export function rosterFromPublicSheet(sessionId: string, raw: unknown): RosterEntry[] {
  const d = obj(raw);
  if (d.v !== 1 || typeof d.input !== 'string') return [];
  let input: Obj;
  try { input = obj(JSON.parse(d.input)); } catch { return []; }
  const body = obj(input.input);
  const title = s(d.title) || [s(input.name), s(input.location)].filter(Boolean).join(' – ');
  const people = new Map<string, RosterEntry>();
  const add = (name: string, club: string, discipline: Discipline, sheet: RosterSheet) => {
    if (!name) return;
    const k = `${name.toLowerCase()}\u0000${club.toLowerCase()}`;
    let e = people.get(k);
    if (!e) { e = { name, club, sessionId, sessionTitle: title, discipline, sheets: [] }; people.set(k, e); }
    if (!e.sheets.some((x) => x.event === sheet.event && x.squad === sheet.squad)) e.sheets.push(sheet);
  };

  if (input.type === 'artistic') {
    const discipline = s(obj(body.session).discipline) === 'MAG' ? 'MAG' : 'WAG';
    for (const squad of arr(body.squads).map(obj)) {
      const letter = s(squad.letter);
      if (!letter) continue;
      for (const group of arr(squad.groups).map(obj)) {
        const club = s(group.clubName);
        for (const [event, list] of Object.entries(obj(group.order))) {
          for (const a of arr(list).map(obj)) add(s(a.name), club, discipline, { event, squad: letter });
        }
      }
    }
    const order = ARTISTIC_ORDER[discipline];
    for (const e of people.values()) e.sheets.sort((a, b) => order.indexOf(a.event) - order.indexOf(b.event));
  } else if (input.type === 'tnt') {
    for (const squad of arr(body.squads).map(obj)) {
      const letter = s(squad.letter);
      if (!letter) continue;
      for (const [event, list] of Object.entries(obj(squad.order))) {
        for (const a of arr(list).map(obj)) add(s(a.name), s(a.clubName), 'TNT', { event, squad: letter });
      }
    }
    for (const flight of arr(body.flights).map(obj)) {
      const name = s(flight.name);
      if (!name) continue;
      for (const p of arr(flight.pairs).map(obj)) add(s(p.names), s(p.clubs), 'TNT', { event: 'SY', squad: name });
    }
    for (const e of people.values()) e.sheets.sort((a, b) => TNT_ORDER.indexOf(a.event) - TNT_ORDER.indexOf(b.event));
  }
  return [...people.values()].filter((e) => e.sheets.length > 0);
}

const fold = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Entries matching what the Rep typed (at least 2 letters): every word must start a word of the name or the club. Names whose
 * first or last name starts with the first word come first; then A–Z. At most `limit`.
 */
export function searchRoster(entries: RosterEntry[], query: string, discipline?: Discipline, limit = 12): RosterEntry[] {
  const words = fold(query).split(/[\s,]+/).filter(Boolean);
  if (words.join('').length < 2) return [];
  const wordsOf = (t: string) => fold(t).split(/[^a-z0-9#]+/).filter(Boolean);
  const scored = entries.flatMap((e) => {
    if (discipline && e.discipline !== discipline) return [];
    const nameWords = wordsOf(e.name);
    const all = [...nameWords, ...wordsOf(e.club)];
    if (!words.every((w) => all.some((x) => x.startsWith(w)))) return [];
    return [{ e, rank: nameWords.some((x) => x.startsWith(words[0])) ? 0 : 1 }];
  });
  return scored
    .sort((a, b) => a.rank - b.rank || a.e.name.localeCompare(b.e.name) || a.e.sessionTitle.localeCompare(b.e.sessionTitle, undefined, { numeric: true }))
    .slice(0, limit)
    .map((x) => x.e);
}
