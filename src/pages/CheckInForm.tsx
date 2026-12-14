// The Rules Rep checks a paper inquiry form in (or corrects one): eligible, which athlete and scorecard, what the athlete
// circled, and a photo of the form. The athlete comes from Lineups' published sheets (search by name or club); "Enter by hand"
// covers anyone not on them, picking the scorecard from the session's sheet list.
// Video comes first (Julia, 2026-12-14): the athlete uploads it from the stub *before* handing the form in, and the rep
// confirms here that it has arrived, or that they don't want one, before the paper goes to the judge.
import { useEffect, useMemo, useRef, useState } from 'react';
import Select from '../components/Select';
import type { Discipline } from '../lib/apparatus';
import { shrinkPhoto } from '../lib/image';
import { CATEGORIES, cleanEmail, clockTime, DISCIPLINE_NAME, formPhotoPath, MAX_EMAIL, type Inquiry, type InquiryVideo } from '../lib/inquiry';
import { checkIn, editDetails, loadRoster, uploadFormPhoto } from '../lib/inquiry-store';
import { searchRoster, type RosterEntry } from '../lib/roster';
import { eventName, sessionTitle, squadLabel, type SheetList } from '../lib/sheet';
import { loadSheetLists } from '../lib/store';

interface Props {
  meetId: string;
  number: string;
  discipline: Discipline;
  by: string;
  /** Correcting an inquiry already checked in. */
  existing?: Inquiry;
  /** Videos uploaded from this form's stub so far, and a way to look again. */
  videos: InquiryVideo[];
  onRecheckVideos: () => Promise<void>;
  onDone: (routing: string) => void;
  onCancel?: () => void;
}

const sheetId = (s: { event: string; squad: string }) => `${s.event}\u0000${s.squad}`;

/** Where the paper goes next (2026 process): WAG to the Head Bars judge's folder; MAG and T&T to the event judge. */
function routing(discipline: Discipline, title: string, event: string): string {
  const gym = title.split(' – ')[1] ?? '';
  const where = gym ? ` in ${gym}` : '';
  if (discipline === 'WAG') return `Take the paper to the Head Bars judge${where} (folder at the bars table).`;
  return `Take the paper to the ${eventName(discipline, event)} judge${where}.`;
}

export default function CheckInForm({ meetId, number, discipline, by, existing, videos, onRecheckVideos, onDone, onCancel }: Props) {
  const editing = !!existing;
  const [video, setVideo] = useState<'' | 'uploaded' | 'none'>('');
  const [checking, setChecking] = useState(false);
  const [filled, setFilled] = useState(editing);
  const [notExecution, setNotExecution] = useState(editing);
  const [roster, setRoster] = useState<RosterEntry[] | null>(null);
  const [rosterFailed, setRosterFailed] = useState(false);
  const [lists, setLists] = useState<SheetList[] | null>(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<RosterEntry | null>(null);
  const [sheet, setSheet] = useState('');
  const [byHand, setByHand] = useState(existing?.byHand ?? false);
  const [hand, setHand] = useState({ name: existing?.byHand ? existing.athlete : '', club: existing?.byHand ? existing.club : '', session: existing?.byHand ? existing.sessionId : '', event: existing?.byHand ? existing.event : '', squad: existing?.byHand ? existing.squad : '' });
  const [cats, setCats] = useState<string[]>(existing?.categories ?? []);
  const [email, setEmail] = useState(existing?.email ?? '');
  const [emailLeft, setEmailLeft] = useState(false);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const camera = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    loadRoster(meetId).then((r) => {
      if (!live) return;
      const mine = r.filter((e) => e.discipline === discipline);
      setRoster(mine);
      if (existing && !existing.byHand) {
        const match = mine.find((e) => e.name === existing.athlete && e.club === existing.club && e.sessionId === existing.sessionId);
        if (match) { setPicked(match); setSheet(sheetId(existing)); } else setByHand(true);
      }
    }, () => { if (live) { setRosterFailed(true); setRoster([]); } });
    loadSheetLists(meetId).then((l) => live && setLists(l.filter((x) => x.discipline === discipline)), () => live && setLists([]));
    return () => { live = false; };
  }, [meetId, discipline, existing]);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  const results = useMemo(() => (roster && !picked ? searchRoster(roster, q, discipline) : []), [roster, q, picked, discipline]);
  const handList = lists?.find((l) => l.sessionId === hand.session);
  const handEvents = handList ? [...new Set(handList.sheets.map((s) => s.event))] : [];
  const handSquads = handList ? [...new Set(handList.sheets.filter((s) => s.event === hand.event).map((s) => s.squad))] : [];

  // What gets saved: the picked athlete's chosen scorecard, or what was entered by hand.
  const target = byHand
    ? (hand.name.trim() && handList && hand.event && hand.squad
      ? { athlete: hand.name.trim(), club: hand.club.trim(), sessionId: handList.sessionId, sessionTitle: sessionTitle(handList), event: hand.event, squad: hand.squad }
      : null)
    : (picked && sheet
      ? (() => { const s = picked.sheets.find((x) => sheetId(x) === sheet)!; return { athlete: picked.name, club: picked.club, sessionId: picked.sessionId, sessionTitle: picked.sessionTitle, event: s.event, squad: s.squad }; })()
      : null);
  const emailOk = !email.trim() || !!cleanEmail(email);
  const videoOk = editing || video === 'none' || (video === 'uploaded' && videos.length > 0);
  const ready = filled && notExecution && videoOk && !!target && cats.length > 0 && (editing || !!photo) && emailOk;

  async function takePhoto(file: File) {
    setError('');
    try {
      const blob = await shrinkPhoto(file);
      setPhoto((old) => { if (old) URL.revokeObjectURL(old.url); return { blob, url: URL.createObjectURL(blob) }; });
    } catch {
      setError('Could not read that photo. Take it again.');
    }
  }

  async function submit() {
    if (!ready || !target) return;
    setBusy(true);
    setError('');
    try {
      if (photo) await uploadFormPhoto(formPhotoPath(meetId, number, 'intake', new Date()), photo.blob);
      const e = cleanEmail(email) ?? '';
      if (editing) await editDetails(meetId, number, { ...target, categories: cats, byHand, email: e });
      else await checkIn(meetId, { number, discipline, ...target, categories: cats, byHand, email: e, by });
      onDone(routing(discipline, target.sessionTitle, target.event));
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      setError(code.includes('permission') || code.includes('unauthorized')
        ? 'The server refused this. This device may no longer be unlocked — scan the Staff QR again.'
        : 'Could not save. Check the signal and try again.');
      setBusy(false);
    }
  }

  const toggleCat = (c: string) => setCats((cs) => (cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]));

  return (
    <>
      {!editing && (
        <section className="inq-card">
          <h2>1. Is it eligible?</h2>
          <div className="inq-checks">
            <label><input type="checkbox" checked={filled} onChange={(e) => setFilled(e.target.checked)} />Athlete’s part of the form is filled out completely</label>
            <label><input type="checkbox" checked={notExecution} onChange={(e) => setNotExecution(e.target.checked)} />Not inquiring about execution</label>
          </div>
        </section>
      )}

      {!editing && (
        <section className="inq-card">
          <h2>2. Video</h2>
          <p className="inq-muted">If they want the judge to see a video, it must be uploaded from the form’s stub <b>before</b> you check the form in.</p>
          {videos.length > 0 && (
            <p className="inq-banner ok" role="status">
              ✓ {videos.length === 1 ? 'A video has' : `${videos.length} videos have`} arrived: {videos.map((v) => `${v.name || 'video'} (${clockTime(v.at)})`).join(', ')}.
            </p>
          )}
          <div className="inq-chips" role="radiogroup" aria-label="Video">
            <button type="button" className="inq-chip" role="radio" aria-checked={video === 'uploaded'} onClick={() => setVideo('uploaded')}>Video uploaded</button>
            <button type="button" className="inq-chip" role="radio" aria-checked={video === 'none'} onClick={() => setVideo('none')}>No video wanted</button>
          </div>
          {video === 'uploaded' && videos.length === 0 && (
            <div className="inq-banner warn" role="alert">
              <p style={{ margin: '0 0 8px' }}>No video has arrived for inquiry {number} yet. Hand the form back: they tear off the stub, scan it and upload the video, and wait for “Video uploaded”. Then check again.</p>
              <button type="button" className="btn ghost" disabled={checking} onClick={() => { setChecking(true); void onRecheckVideos().finally(() => setChecking(false)); }}>
                {checking ? 'Checking…' : 'Check again'}
              </button>
            </div>
          )}
        </section>
      )}

      <section className="inq-card">
        <h2>{editing ? 'Athlete' : '3. Athlete'}</h2>
        {!byHand && (
          <>
            {picked ? (
              <div className="inq-picked">
                <b>{picked.name}</b> · {picked.club}<br />{picked.sessionTitle}
                <div style={{ marginTop: 8 }}><button type="button" className="btn ghost small" onClick={() => { setPicked(null); setSheet(''); }}>Change athlete</button></div>
              </div>
            ) : (
              <>
                <label className="inq-field">
                  <span>Search by name or club</span>
                  <input className="inq-input" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" placeholder="e.g. Ellis" inputMode="search" />
                </label>
                {roster === null && <p role="status" className="inq-muted">Loading the published sheets…</p>}
                {roster && roster.length === 0 && (
                  <p className="inq-banner warn" role="status">{rosterFailed ? 'Could not load the published sheets.' : `No ${DISCIPLINE_NAME[discipline]} sheets have been published in Lineups yet.`} Enter the athlete by hand.</p>
                )}
                {q.trim().length >= 2 && roster && roster.length > 0 && results.length === 0 && <p className="inq-muted" role="status">No one matches “{q.trim()}”. Check the spelling, or enter by hand.</p>}
                {results.length > 0 && (
                  <ul className="inq-results" aria-label="Matching athletes">
                    {results.map((r) => (
                      <li key={`${r.sessionId}|${r.name}|${r.club}`}>
                        <button type="button" className="inq-result" onClick={() => { setPicked(r); setSheet(r.sheets.length === 1 ? sheetId(r.sheets[0]) : ''); }}>
                          <b>{r.name}</b> — {r.club}<br /><span className="inq-muted">{r.sessionTitle}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
            {picked && (
              <>
                <h2 style={{ marginTop: 14 }}>Event</h2>
                <div className="inq-chips" role="group" aria-label="Event">
                  {picked.sheets.map((s) => (
                    <button key={sheetId(s)} type="button" className="inq-chip" aria-pressed={sheet === sheetId(s)} onClick={() => setSheet(sheetId(s))}>
                      {eventName(discipline, s.event)} · {squadLabel(s.event, s.squad)}
                    </button>
                  ))}
                </div>
                {sheet && <p className="inq-muted" style={{ marginTop: 8 }}>Links this inquiry to that scorecard.</p>}
              </>
            )}
            <button type="button" className="btn ghost small" style={{ marginTop: 12 }} onClick={() => setByHand(true)}>Enter by hand</button>
          </>
        )}
        {byHand && (
          <>
            <label className="inq-field"><span>Athlete name</span><input className="inq-input" value={hand.name} maxLength={120} onChange={(e) => setHand({ ...hand, name: e.target.value })} /></label>
            <label className="inq-field"><span>Club</span><input className="inq-input" value={hand.club} maxLength={120} onChange={(e) => setHand({ ...hand, club: e.target.value })} /></label>
            <div className="inq-field"><span>Session</span>
              <Select aria-label="Session" value={hand.session} placeholder={lists ? (lists.length ? 'Choose…' : 'No sessions') : 'Loading…'} disabled={!lists?.length}
                onChange={(v) => setHand({ ...hand, session: v, event: '', squad: '' })}
                options={(lists ?? []).map((l) => ({ value: l.sessionId, label: sessionTitle(l) }))} />
            </div>
            <div className="inq-field"><span>Event</span>
              <Select aria-label="Event" value={hand.event} placeholder="Choose…" disabled={!handList}
                onChange={(v) => setHand({ ...hand, event: v, squad: '' })}
                options={handEvents.map((e) => ({ value: e, label: eventName(discipline, e) }))} />
            </div>
            <div className="inq-field"><span>{hand.event === 'SY' ? 'Flight' : 'Squad'}</span>
              <Select aria-label="Squad" value={hand.squad} placeholder="Choose…" disabled={!hand.event}
                onChange={(v) => setHand({ ...hand, squad: v })}
                options={handSquads.map((s) => ({ value: s, label: squadLabel(hand.event, s) }))} />
            </div>
            {roster && roster.length > 0 && <button type="button" className="btn ghost small" onClick={() => setByHand(false)}>Search the published sheets instead</button>}
          </>
        )}
      </section>

      <section className="inq-card">
        <h2>{editing ? 'Inquiring about' : '4. What are they inquiring about?'}</h2>
        <p className="inq-muted">Tap everything the athlete circled ({DISCIPLINE_NAME[discipline]} form).</p>
        <div className="inq-chips" role="group" aria-label="Inquiring about">
          {CATEGORIES[discipline].map((c) => <button key={c} type="button" className="inq-chip" aria-pressed={cats.includes(c)} onClick={() => toggleCat(c)}>{c}</button>)}
        </div>
      </section>

      <section className="inq-card">
        <h2>{editing ? 'Another photo of the form (optional)' : '5. Photo of the form'}</h2>
        <input ref={camera} className="inq-file" type="file" accept="image/*" capture="environment" tabIndex={-1} aria-hidden="true"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void takePhoto(f); }} />
        {photo && <img className="inq-thumb" src={photo.url} alt={`Photo of inquiry form ${number}`} style={{ marginBottom: 10 }} />}
        <button type="button" className={photo ? 'btn ghost' : 'btn primary inq-big'} onClick={() => camera.current?.click()}>{photo ? 'Retake' : 'Take photo'}</button>
      </section>

      <section className="inq-card">
        <h2>{editing ? 'Email for the result' : '6. Email for the result'} <span className="inq-muted" style={{ fontSize: 15, fontWeight: 400 }}>(optional)</span></h2>
        <label className="inq-field">
          <span>Type the email written on the form. The result is emailed there when scoring closes the inquiry.</span>
          <input className="inq-input" type="email" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={MAX_EMAIL}
            value={email} onChange={(e) => setEmail(e.target.value)} onBlur={() => setEmailLeft(true)} aria-invalid={!emailOk && emailLeft} aria-describedby={!emailOk && emailLeft ? `email-bad-${number}` : undefined} placeholder="name@example.com" />
        </label>
        {!emailOk && emailLeft && <p id={`email-bad-${number}`} className="inq-banner warn" role="alert">That doesn’t look like an email address. Check it, or leave it empty.</p>}
      </section>

      {error && <p className="inq-banner err" role="alert">{error}</p>}
      <div className="inq-row" style={{ marginBottom: 20 }}>
        <button type="button" className="btn primary inq-big" disabled={!ready || busy} onClick={() => void submit()}>
          {busy ? 'Saving…' : editing ? 'Save changes' : 'Check in · send to judge'}
        </button>
        {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>}
      </div>
    </>
  );
}
