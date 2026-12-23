// `#/i/<meetId>/<number>`: the QR at the top of a paper inquiry form. Staff only. A form not yet checked in opens the Rules
// Rep's check-in; after that the same page serves the judge (videos with slow motion and frame stepping, the form photo, the
// scorecard photo), the Rules Rep again (photographs the judged form, which sends it to scoring) and score verification (reads
// that photo, updates ScoreFlippers, records the outcome and a summary; marking it handled emails the result to the inquirer
// when there is an address — the server sends it, see functions/). The paper is signed at the end of the session (the queue's
// Paper check, or here); it is never photographed again. The page asks the server again every 15 seconds, so a video the athlete adds (or the email's status) shows up on its own.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import VideoPlayer from '../components/VideoPlayer';
import type { Discipline } from '../lib/apparatus';
import { shrinkPhoto } from '../lib/image';
import {
  clockTime, DISCIPLINE_NAME, emailState, formPhotoPath, hasNewVideo, MAX_NOTE, outcomeText, parseFormPath, resultAddress, STATUS_LABEL,
  type Inquiry, type InquiryVideo,
} from '../lib/inquiry';
import { buildResultEmail, FROM_NAME } from '../lib/inquiry-email';
import {
  backToJudge, closeInquiry, fileUrl, judgeDone, listFormPhotos, loadForm, loadInquiry, loadStubEmail, loadVideos, markVideosSeen,
  reopenInquiry, scorecardPhotos, sendResultAgain, signPaper, uploadFormPhoto, type FormPhoto, type FormRecord,
} from '../lib/inquiry-store';
import { loadMeetSettings } from '../lib/store';
import { eventName, squadLabel } from '../lib/sheet';
import CheckInForm from './CheckInForm';
import { useStaff } from './use-staff';
import './inquiry.css';

export default function InquiryPage() {
  const link = parseFormPath(useLocation().pathname);
  const staff = useStaff(link?.meetId ?? '');
  if (!link) return <main className="inq"><p className="inq-banner err" role="alert">This isn’t an inquiry link. Scan the QR at the top of the form again.</p></main>;
  if (staff.state === 'loading') return <main className="inq"><p role="status">Checking this device…</p></main>;
  if (staff.state === 'error') return <main className="inq"><p className="inq-banner err" role="alert">Could not reach the server. Check the signal and reload.</p></main>;
  if (staff.state === 'not') {
    return (
      <main className="inq">
        <section className="inq-card">
          <h1 className="display" style={{ fontSize: 30, margin: '0 0 10px' }}>Inquiry {link.number}</h1>
          <p><b>Staff only.</b> To use this phone for inquiries, scan the Staff QR at the rules desk or judges’ table first, then scan this form again.</p>
          <p><b>Athlete?</b> To add a video, scan the code on the tear-off stub you kept.</p>
        </section>
      </main>
    );
  }
  return <InquiryScreen key={`${link.meetId}/${link.number}`} meetId={link.meetId} number={link.number} by={staff.name} />;
}

type Load<T> = { ok: true; value: T } | { ok: false } | null;

function InquiryScreen({ meetId, number, by }: { meetId: string; number: string; by: string }) {
  // Opened from the Inquiries tab on the admin page: go back there rather than to the staff queue page.
  const came = useLocation().state as { from?: string; tab?: string } | null;
  const back = came?.from === 'admin' ? `/?tab=${came.tab === 'photos' ? 'photos' : 'inquiries'}` : `/q/${encodeURIComponent(meetId)}`;
  const [form, setForm] = useState<Load<FormRecord | null>>(null);
  const [inq, setInq] = useState<Load<Inquiry | null>>(null);
  const [videos, setVideos] = useState<InquiryVideo[]>([]);
  const [photos, setPhotos] = useState<FormPhoto[]>([]);
  const [editing, setEditing] = useState<Inquiry | null>(null);
  const [routingNote, setRoutingNote] = useState('');
  const [stubEmail, setStubEmail] = useState('');
  const [meetName, setMeetName] = useState('');
  useEffect(() => { loadMeetSettings(meetId).then((m) => setMeetName(m.meetName), () => {}); }, [meetId]);

  const refresh = useCallback(async () => {
    const [f, i] = await Promise.allSettled([loadForm(meetId, number), loadInquiry(meetId, number)]);
    setForm(f.status === 'fulfilled' ? { ok: true, value: f.value } : { ok: false });
    setInq(i.status === 'fulfilled' ? { ok: true, value: i.value } : { ok: false });
    loadVideos(meetId, { number }).then(setVideos, () => {});
    listFormPhotos(meetId, number).then(setPhotos, () => {});
    loadStubEmail(meetId, number).then(setStubEmail, () => {});
  }, [meetId, number]);

  useEffect(() => {
    void Promise.resolve().then(refresh);
    const t = setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 15_000);
    return () => clearInterval(t);
  }, [refresh]);

  const top = (status?: Inquiry['status'], discipline?: Discipline, fresh?: boolean) => (
    <header className="inq-top">
      <span className="inq-eyebrow">{discipline ? `${DISCIPLINE_NAME[discipline]} · ` : ''}Score inquiry</span>
      <h1 className="display inq-h">Inquiry {number}</h1>
      {status && <span className={`st ${status}`}>{STATUS_LABEL[status]}</span>}
      {fresh && <span className="st new">New video</span>}
      <span className="inq-links"><Link to={back}>{came?.tab === 'photos' ? 'Scorecard photos' : 'Inquiry queue'}</Link></span>
    </header>
  );

  if (!form || !inq) return <main className="inq">{top()}<p role="status">Loading inquiry {number}…</p></main>;
  if (!form.ok || !inq.ok) return <main className="inq">{top()}<p className="inq-banner err" role="alert">Could not load this inquiry. Check the signal and reload.</p></main>;
  if (!form.value) {
    return <main className="inq">{top()}<p className="inq-banner warn" role="alert">Inquiry {number} isn’t one of this meet’s printed forms. Check the number, or ask the rules desk.</p></main>;
  }
  const discipline = form.value.discipline;
  const current = inq.value;

  if (!current || editing) {
    return (
      <main className="inq">
        {top(current?.status, discipline)}
        {!current && <p className="inq-muted">Blank form — not checked in yet. Checking in as {by}.</p>}
        <CheckInForm
          meetId={meetId} number={number} discipline={discipline} by={by} existing={editing ?? undefined}
          videos={videos} onRecheckVideos={() => loadVideos(meetId, { number }).then(setVideos, () => {})}
          onDone={(r) => { if (!editing) setRoutingNote(r); setEditing(null); void refresh(); }}
          onCancel={editing ? () => setEditing(null) : undefined}
        />
      </main>
    );
  }

  const fresh = hasNewVideo(current, videos);
  return (
    <main className="inq wide">
      {top(current.status, discipline, fresh)}
      {routingNote && current.status === 'judge' && (
        <p className="inq-banner info" role="status"><b>Checked in.</b> {routingNote} Remind the judge not to hold up the meet — changes are applied by the end of rotation 1 next session.</p>
      )}
      {current.status === 'judge' && (
        <button type="button" className="btn ghost inq-big inq-jump" onClick={() => document.getElementById('inq-action')?.scrollIntoView({ behavior: 'smooth' })}>Judge finished? Photograph the form ↓</button>
      )}
      <div className="inq-judge">
        <div>
          {current.status === 'scoring' && <PhotosCard photos={photos} big />}
          <VideosCard number={number} videos={videos} fresh={fresh} onSeen={() => { void markVideosSeen(meetId, number).then(refresh, () => {}); }} />
          {current.status !== 'scoring' && <PhotosCard photos={photos} />}
          <ScorecardCard meetId={meetId} inq={current} />
        </div>
        <div>
          <DetailsCard inq={current} stubEmail={stubEmail} onEdit={() => setEditing(current)} />
          <ActionCard meetId={meetId} meetName={meetName} inq={current} by={by} address={resultAddress(current, stubEmail)} fromStub={!!stubEmail}
            judged={photos.find((p) => p.stage === 'final')?.at ?? null} onChanged={refresh} />
        </div>
      </div>
    </main>
  );
}

function DetailsCard({ inq, stubEmail, onEdit }: { inq: Inquiry; stubEmail: string; onEdit: () => void }) {
  return (
    <section className="inq-card">
      <h2 style={{ fontSize: 22 }}>{inq.athlete}</h2>
      <p>{inq.club}<br />{inq.sessionTitle} · <b>{eventName(inq.discipline, inq.event)}</b> · {squadLabel(inq.event, inq.squad)}</p>
      {inq.categories.length > 0 && (
        <>
          <p className="inq-muted" style={{ margin: '0 0 6px' }}>Inquiring about</p>
          <div className="inq-chips" style={{ marginBottom: 10 }}>{inq.categories.map((c) => <span key={c} className="st done" style={{ textTransform: 'none', letterSpacing: 0, fontSize: 13 }}>{c}</span>)}</div>
        </>
      )}
      <p className="inq-muted">Checked in {clockTime(inq.checkedInAt)}{inq.checkedInBy ? ` by ${inq.checkedInBy}` : ''}{inq.byHand ? ' · entered by hand' : ''}</p>
      <p className="inq-muted inq-email">
        Email: {stubEmail || inq.email || 'none'}
        {stubEmail ? ' (from the stub page)' : inq.email ? ' (from the paper form)' : ''}
        {stubEmail && inq.email && inq.email !== stubEmail ? ` · paper form: ${inq.email}` : ''}
      </p>
      <button type="button" className="btn ghost small" onClick={onEdit}>Correct details</button>
    </section>
  );
}

function VideosCard({ number, videos, fresh, onSeen }: { number: string; videos: InquiryVideo[]; fresh: boolean; onSeen: () => void }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  useEffect(() => {
    for (const v of videos) {
      if (urls[v.id] || failed[v.id]) continue;
      fileUrl(v.path).then((u) => setUrls((m) => ({ ...m, [v.id]: u })), () => setFailed((m) => ({ ...m, [v.id]: true })));
    }
  }, [videos, urls, failed]);
  return (
    <section className="inq-card" aria-labelledby={`vid-${number}`}>
      <h2 id={`vid-${number}`}>Video{videos.length === 1 ? '' : 's'}{fresh && <span className="st new" style={{ marginLeft: 8 }}>New</span>}</h2>
      {videos.length === 0 && <p className="inq-muted">No video yet. If the athlete adds one from their stub, it shows up here on its own.</p>}
      <div className="inq-videos">
        {videos.map((v, i) => (
          <div key={v.id}>
            <p className="inq-vtitle">Video {i + 1} of {videos.length} · <span className="inq-muted">{v.name || 'video'} · uploaded {clockTime(v.at)}</span></p>
            {failed[v.id] && <p className="inq-banner err" role="alert">Could not open this video. Check the signal and reload.</p>}
            {!failed[v.id] && !urls[v.id] && <p role="status" className="inq-muted">Loading the video…</p>}
            {urls[v.id] && <VideoPlayer src={urls[v.id]} title={`video ${i + 1} of inquiry ${number}`} onPlay={fresh ? onSeen : undefined} />}
          </div>
        ))}
      </div>
    </section>
  );
}

/** `big`: score verification works from the newest photo of the judged form, so it fills the card. */
function PhotosCard({ photos, big = false }: { photos: FormPhoto[]; big?: boolean }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    for (const p of photos) if (!urls[p.path]) fileUrl(p.path).then((u) => setUrls((m) => ({ ...m, [p.path]: u })), () => {});
  }, [photos, urls]);
  if (photos.length === 0) return null;
  return (
    <section className="inq-card">
      <h2>Photos of the form</h2>
      <div className="inq-photos">
        {photos.map((p, n) => (
          <a key={p.path} href={urls[p.path]} target="_blank" rel="noreferrer" aria-label={`${p.stage === 'final' ? 'Judged form' : 'Form at check-in'}, ${clockTime(p.at)} (opens full size)`}
            className={big && n === 0 && p.stage === 'final' ? 'inq-photo-big' : undefined}>
            {urls[p.path] ? <img src={urls[p.path]} alt="" /> : <span className="inq-muted">Loading…</span>}
            {p.stage === 'final' ? 'Judged form' : 'At check-in'} · {clockTime(p.at)}
          </a>
        ))}
      </div>
    </section>
  );
}

function ScorecardCard({ meetId, inq }: { meetId: string; inq: Inquiry }) {
  const [shots, setShots] = useState<Load<{ page: number; url: string }[]>>(null);
  const [open, setOpen] = useState(false);
  async function show() {
    setOpen(true);
    try {
      const pages = await scorecardPhotos(meetId, inq.sessionId, inq.event, inq.squad);
      setShots({ ok: true, value: await Promise.all(pages.map(async (p) => ({ page: p.page, url: await fileUrl(p.path) }))) });
    } catch {
      setShots({ ok: false });
    }
  }
  return (
    <section className="inq-card">
      <h2>Scorecard · {eventName(inq.discipline, inq.event)} · {squadLabel(inq.event, inq.squad)}</h2>
      {!open && <button type="button" className="btn ghost" onClick={() => void show()}>Show the scorecard photo</button>}
      {open && !shots && <p role="status" className="inq-muted">Loading…</p>}
      {shots && !shots.ok && <p className="inq-banner err" role="alert">Could not load the scorecard photo.</p>}
      {shots?.ok && shots.value.length === 0 && <p className="inq-muted">No photo of this scorecard yet.</p>}
      {shots?.ok && (
        <div className="inq-photos">
          {shots.value.map((s) => (
            <a key={s.page} href={s.url} target="_blank" rel="noreferrer" aria-label={`Scorecard page ${s.page} (opens full size)`}>
              <img src={s.url} alt="" style={{ width: 260, height: 'auto' }} />Page {s.page}
            </a>
          ))}
        </div>
      )}
    </section>
  );
}

function ActionCard({ meetId, meetName, inq, by, address, fromStub, judged, onChanged }: {
  meetId: string; meetName: string; inq: Inquiry; by: string; address: string; fromStub: boolean; judged: Date | null; onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [took, setTook] = useState<Date | null>(null);
  const judgedAt = took ?? judged;
  const [outcome, setOutcome] = useState<'changed' | 'nochange' | ''>('');
  const [oldScore, setOld] = useState('');
  const [newScore, setNew] = useState('');
  const [note, setNote] = useState(inq.resultNote);
  const [send, setSend] = useState(true);
  const camera = useRef<HTMLInputElement>(null);

  async function run(f: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try { await f(); await onChanged(); } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      setError(code.includes('permission') || code.includes('unauthorized') ? 'The server refused this. Scan the Staff QR again to unlock this device.' : 'Could not save. Check the signal and try again.');
    } finally { setBusy(false); }
  }

  const finalPhoto = (file: File) => run(async () => {
    const jpeg = await shrinkPhoto(file);
    const at = new Date();
    await uploadFormPhoto(formPhotoPath(meetId, inq.number, 'final', at), jpeg);
    setTook(at);
  });

  const emailing = send && !!address;
  const preview = outcome ? buildResultEmail(meetName, { ...inq, outcome, oldScore: oldScore.trim(), newScore: newScore.trim(), resultNote: note }) : null;
  const ready = !!outcome && !!judgedAt && !!note.trim();
  const missing = !judgedAt ? 'Photograph the judged form first.' : !outcome ? 'Choose what the judge decided.' : !note.trim() ? 'Write the summary first.' : '';

  const photograph = (label: string, primary: boolean) => (
    <button type="button" className={`btn ${primary ? 'primary' : 'ghost'} inq-big`} disabled={busy} onClick={() => camera.current?.click()} style={{ marginBottom: 12 }}>{label}</button>
  );

  return (
    <section className="inq-card" id="inq-action">
      <input ref={camera} className="inq-file" type="file" accept="image/*" capture="environment" tabIndex={-1} aria-hidden="true"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void finalPhoto(f); }} />
      {inq.status === 'judge' && (
        <>
          <h2>Judge</h2>
          <p>Write your decision on the paper form, then hand it back to the Rules Rep. There’s nothing to enter here.</p>
          <h2 style={{ marginTop: 18 }}>Rules Rep: when the judge has finished</h2>
          <p className="inq-muted">{inq.discipline === 'MAG' ? 'Sign off as MAG Rep first. ' : ''}Leave the scoring box on the form blank: score verification signs it at the end of the session.</p>
          {judgedAt && <p className="inq-banner ok" role="status">✓ Judged form photographed at {clockTime(judgedAt)}. Check it’s readable. If the judge has written anything since, photograph it again.</p>}
          {photograph(judgedAt ? 'Photograph again' : '1. Photograph the judged form', !judgedAt)}
          <button type="button" className={`btn ${judgedAt ? 'primary' : 'ghost'} inq-big`} disabled={busy || !judgedAt} onClick={() => void run(() => judgeDone(meetId, inq.number, by))}>2. Send to score verification</button>
        </>
      )}
      {inq.status === 'scoring' && (
        <>
          <h2>Score verification</h2>
          <p className="inq-muted">Sent {clockTime(inq.judgeDoneAt)}{inq.judgeDoneBy ? ` by ${inq.judgeDoneBy}` : ''}. Work from the photo of the judged form; you’ll sign the paper at the end of the session.</p>
          {!judgedAt && (
            <>
              <p className="inq-banner warn" role="alert">There’s no photo of the judged form yet.</p>
              {photograph('Photograph the judged form', false)}
            </>
          )}
          <p style={{ fontWeight: 700, margin: '10px 0 6px' }}>1. What did the judge decide?</p>
          <div className="inq-chips" role="group" aria-label="Outcome" style={{ marginBottom: 10 }}>
            <button type="button" className="inq-chip" aria-pressed={outcome === 'changed'} onClick={() => setOutcome('changed')}>Score changed</button>
            <button type="button" className="inq-chip" aria-pressed={outcome === 'nochange'} onClick={() => setOutcome('nochange')}>No change</button>
          </div>
          {outcome === 'changed' && (
            <div className="inq-scores" style={{ marginBottom: 10 }}>
              <label className="inq-field"><span>Old score</span><input className="inq-input" inputMode="decimal" value={oldScore} maxLength={20} onChange={(e) => setOld(e.target.value)} /></label>
              <label className="inq-field"><span>New score</span><input className="inq-input" inputMode="decimal" value={newScore} maxLength={20} onChange={(e) => setNew(e.target.value)} /></label>
            </div>
          )}
          <label className="inq-field" style={{ marginTop: 6 }}>
            <span style={{ fontSize: 16, color: 'inherit' }}>2. Summary of the judge’s decision</span>
            <span className="inq-hint">From the judge’s notes on the form. It goes in the result email.</span>
            <textarea className="inq-input inq-note" rows={4} maxLength={MAX_NOTE} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Start value confirmed at 4.4; the bars connection was not credited." />
          </label>
          <p style={{ fontWeight: 700, margin: '10px 0 6px' }}>3. Email the result</p>
          {address ? (
            <label className="inq-check">
              <input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} />
              <span>Email the result to <b>{address}</b> <span className="inq-muted">({fromStub ? 'from the stub page' : 'from the paper form'})</span>, with the photo of the judged form</span>
            </label>
          ) : (
            <p className="inq-muted">No email address on this inquiry, so no email will be sent. Add one with <b>Correct details</b>.</p>
          )}
          {emailing && preview && (
            <details className="inq-preview">
              <summary>Preview the email</summary>
              <p className="inq-muted" style={{ margin: '8px 0 4px' }}>From {FROM_NAME} · To {address}</p>
              <p style={{ margin: '0 0 6px' }}><b>{preview.subject}</b></p>
              <pre>{preview.text}</pre>
            </details>
          )}
          <button type="button" className="btn primary inq-big" style={{ marginTop: 12 }} disabled={busy || !ready}
            onClick={() => void run(() => closeInquiry(meetId, inq.number, { outcome: outcome as 'changed' | 'nochange', oldScore, newScore, note, emailTo: emailing ? address : '', by }))}>
            {outcome === 'changed' ? 'Updated in ScoreFlippers · mark handled' : 'Mark handled'}{emailing ? ' · email result' : ''}
          </button>
          {missing && <p className="inq-muted" style={{ marginTop: 6 }}>{missing}</p>}
          <button type="button" className="btn ghost small" style={{ marginTop: 12 }} disabled={busy} onClick={() => void run(() => backToJudge(meetId, inq.number))}>Back to the judge</button>
        </>
      )}
      {inq.status === 'done' && (
        <>
          <h2>Handled</h2>
          <p><b>{outcomeText(inq)}</b></p>
          {inq.resultNote && <p className="inq-summary">{inq.resultNote}</p>}
          <p className="inq-muted">Handled {clockTime(inq.closedAt)}{inq.closedBy ? ` by ${inq.closedBy}` : ''}.</p>
          <EmailStatus inq={inq} address={address} busy={busy} onSend={() => void run(() => sendResultAgain(meetId, inq.number, address))} />
          <h2 style={{ marginTop: 14 }}>Paper check (end of session)</h2>
          {inq.paperSignedAt ? (
            <>
              <p className="inq-banner ok" role="status">✓ Paper here and signed, {clockTime(inq.paperSignedAt)}{inq.paperSignedBy ? ` (${inq.paperSignedBy})` : ''}.</p>
              <button type="button" className="btn ghost small" disabled={busy} onClick={() => void run(() => signPaper(meetId, inq.number, false, by))}>Undo paper check</button>
            </>
          ) : (
            <>
              <p>Sign the scoring box on the paper form, then tap:</p>
              <button type="button" className="btn primary inq-big" disabled={busy} onClick={() => void run(() => signPaper(meetId, inq.number, true, by))}>Paper is here and signed</button>
            </>
          )}
          <p style={{ margin: '14px 0 0' }}><button type="button" className="btn ghost small" disabled={busy} onClick={() => void run(() => reopenInquiry(meetId, inq.number))}>Mark not handled</button></p>
        </>
      )}
      {error && <p className="inq-banner err" role="alert">{error}</p>}
    </section>
  );
}

/** How the result email went, and "Send again" (it failed, it never got there, or an address came in after closing). */
function EmailStatus({ inq, address, busy, onSend }: { inq: Inquiry; address: string; busy: boolean; onSend: () => void }) {
  const state = emailState(inq);
  const again = address && state !== 'sending' && (
    <button type="button" className="btn ghost small" disabled={busy} onClick={onSend} style={{ marginBottom: 10 }}>
      {state === 'none' ? `Email the result to ${address}` : address !== inq.emailTo ? `Send to ${address} instead` : 'Send again'}
    </button>
  );
  return (
    <div aria-live="polite">
      {state === 'none' && <p className="inq-muted">{address ? 'The result wasn’t emailed.' : 'No email address, so the result wasn’t emailed.'}</p>}
      {state === 'sending' && <p className="inq-banner info" role="status">Emailing the result to {inq.emailTo}…</p>}
      {state === 'sent' && <p className="inq-banner ok" role="status">✓ Result emailed to {inq.emailTo}.</p>}
      {state === 'failed' && <p className="inq-banner err" role="alert"><b>Couldn’t email the result to {inq.emailTo}.</b>{inq.emailError ? ` ${inq.emailError}` : ''}</p>}
      {again}
    </div>
  );
}
