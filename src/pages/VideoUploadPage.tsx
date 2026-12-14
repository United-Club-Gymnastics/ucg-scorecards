// `#/v/<meetId>/<number>-<key>`: the athlete's tear-off stub. Anyone holding it adds a video to that inquiry. The process is
// video first: upload, then hand the form in, and the rules desk confirms the video arrived at check-in (late uploads still work). Upload only: nothing here shows the inquiry or other videos. The rules check the key against
// the printed form's. A weak signal keeps trying (2 s → 30 s, and at once when the phone is back online) while the page is open.
// The athlete can also leave an email for the result (only staff can read it back; this phone remembers what it saved).
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ensureUploader } from '../lib/firebase';
import { cleanEmail, clockTime, MAX_EMAIL, MAX_VIDEO_BYTES, parseStubPath, sizeText, videoKind, videoPath } from '../lib/inquiry';
import { recordVideo, saveStubEmail, startVideoUpload } from '../lib/inquiry-store';
import { isRetryable, retryDelay } from '../lib/retry';
import { loadMeetSettings } from '../lib/store';
import './inquiry.css';

type Step =
  | { kind: 'idle' }
  | { kind: 'busy'; name: string; pct: number; weak: boolean }
  | { kind: 'refused' }
  | { kind: 'failed'; name: string };

export default function VideoUploadPage() {
  const link = parseStubPath(useLocation().pathname);
  const [meetName, setMeetName] = useState('');
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [done, setDone] = useState<{ name: string; at: Date }[]>([]);
  const [tooBig, setTooBig] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);

  const linkMeet = link?.meetId ?? '';
  useEffect(() => { if (linkMeet) loadMeetSettings(linkMeet).then((s) => setMeetName(s.meetName), () => {}); }, [linkMeet]);
  useEffect(() => { cancelled.current = false; return () => { cancelled.current = true; }; }, []);
  useEffect(() => {
    if (step.kind !== 'busy') return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [step.kind]);

  if (!link) {
    return <main className="inq"><section className="inq-card" role="alert"><p><b>This link doesn’t look right.</b> Scan the code on your inquiry stub again.</p></section></main>;
  }
  const { meetId, number, key } = link;

  async function upload(file: File) {
    setTooBig('');
    if (file.size > MAX_VIDEO_BYTES) { setTooBig(`That video is ${sizeText(file.size)}; the limit is ${sizeText(MAX_VIDEO_BYTES)}. Trim it to the routine and try again.`); return; }
    const { ext, contentType } = videoKind(file);
    setStep({ kind: 'busy', name: file.name, pct: 0, weak: false });
    for (let attempt = 1; !cancelled.current; attempt++) {
      try {
        await ensureUploader();
        const path = videoPath(meetId, number, key, ext, new Date());
        const task = startVideoUpload(path, file, contentType, `Inquiry ${number} - ${file.name}`);
        task.on('state_changed', (s) => setStep({ kind: 'busy', name: file.name, pct: s.totalBytes ? Math.round((s.bytesTransferred / s.totalBytes) * 100) : 0, weak: false }));
        await task;
        await recordVideo(meetId, { number, key, path, name: file.name, size: file.size });
        setDone((d) => [...d, { name: file.name, at: new Date() }]);
        setStep({ kind: 'idle' });
        return;
      } catch (e) {
        const code = (e as { code?: string }).code;
        if (code === 'permission-denied' || code === 'storage/unauthorized') { setStep({ kind: 'refused' }); return; }
        if (!isRetryable(code)) { setStep({ kind: 'failed', name: file.name }); return; }
        setStep((s) => (s.kind === 'busy' ? { ...s, weak: true } : s));
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, retryDelay(attempt));
          window.addEventListener('online', () => { clearTimeout(t); resolve(); }, { once: true });
        });
      }
    }
  }

  return (
    <main className="inq">
      <header className="inq-top">
        <span className="inq-eyebrow">{meetName || 'UCG Nationals'}</span>
        <h1 className="display inq-h">Add a video to inquiry {number}</h1>
      </header>

      <section className="inq-card">
        <p><b>Upload it before you hand in your form</b>: the rules desk checks it has arrived. The judge sees it as soon as they open your form.</p>
        <ul className="inq-muted" style={{ margin: '0 0 12px', paddingLeft: 18 }}>
          <li>The whole routine is fine — the judge can skip to the moment.</li>
          <li>Up to {sizeText(MAX_VIDEO_BYTES)} per video. Add more than one if you need to.</li>
          <li>Only judges and meet staff see your video.</li>
        </ul>
        <input ref={input} className="inq-file" type="file" accept="video/*" tabIndex={-1} aria-hidden="true"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
        {step.kind !== 'busy' && step.kind !== 'refused' && (
          <button type="button" className="btn primary inq-big" onClick={() => input.current?.click()}>{done.length ? 'Add another video' : 'Choose video'}</button>
        )}
        {tooBig && <p className="inq-banner warn" role="alert">{tooBig}</p>}
        {step.kind === 'busy' && (
          <div role="status">
            <p style={{ margin: 0 }}><b>Uploading {step.name}</b> · {step.pct}%</p>
            <div className="inq-meter"><span style={{ width: `${step.pct}%` }} /></div>
            <p className="inq-muted">{step.weak ? 'Weak signal — still trying. Keep this page open.' : 'Keep this page open until it says uploaded.'}</p>
          </div>
        )}
        {step.kind === 'refused' && <p className="inq-banner err" role="alert"><b>This stub’s code isn’t working.</b> Ask at the athlete head table — they can check your inquiry number.</p>}
        {step.kind === 'failed' && <p className="inq-banner err" role="alert"><b>{step.name} didn’t upload.</b> Try again, or try a different video.</p>}
      </section>

      {done.length > 0 && (
        <section className="inq-card" aria-label="Uploaded">
          {done.map((d, i) => <p key={i} className="inq-banner ok" role="status"><b>✓ Video uploaded · {clockTime(d.at)}</b><br />{d.name} is attached to inquiry {number}. The judge and scoring team have been flagged.</p>)}
        </section>
      )}

      <EmailCard meetId={meetId} number={number} stubKey={key} />
    </main>
  );
}

const savedKey = (meetId: string, number: string) => `ucg-scorecards:result-email:${meetId}/${number}`;
const readSaved = (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } };

function EmailCard({ meetId, number, stubKey }: { meetId: string; number: string; stubKey: string }) {
  const k = savedKey(meetId, number);
  const [saved, setSaved] = useState(() => readSaved(k));
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(!saved);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'warn' | 'err'; text: string } | null>(null);

  async function save() {
    const e = cleanEmail(text);
    if (!e) { setMsg({ kind: 'warn', text: 'That doesn’t look like an email address. Check it and try again.' }); return; }
    setBusy(true);
    setMsg(null);
    try {
      await ensureUploader();
      await saveStubEmail(meetId, number, stubKey, e);
      try { localStorage.setItem(k, e); } catch { /* private window */ }
      setSaved(e);
      setEditing(false);
    } catch (err) {
      const code = (err as { code?: string }).code;
      setMsg(code === 'permission-denied'
        ? { kind: 'err', text: 'This stub’s code isn’t working. Ask at the athlete head table — they can check your inquiry number.' }
        : { kind: 'err', text: 'Could not save. Check the signal and try again.' });
    } finally { setBusy(false); }
  }

  return (
    <section className="inq-card" aria-labelledby={`email-h-${number}`}>
      <h2 id={`email-h-${number}`}>Get the result by email</h2>
      {!editing && (
        <>
          <p className="inq-banner ok" role="status"><b>✓ We’ll email the result to {saved}</b><br />when the scoring team closes your inquiry, with a photo of the completed form.</p>
          <button type="button" className="btn ghost small" onClick={() => { setText(saved); setEditing(true); }}>Change email</button>
        </>
      )}
      {editing && (
        <form onSubmit={(ev) => { ev.preventDefault(); void save(); }}>
          <label className="inq-field">
            <span>Your email. Only meet staff see it.</span>
            <input className="inq-input" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
              maxLength={MAX_EMAIL} value={text} onChange={(e) => setText(e.target.value)} placeholder="name@example.com" />
          </label>
          <div className="inq-row">
            <button type="submit" className="btn primary" disabled={busy || !text.trim()}>{busy ? 'Saving…' : 'Save email'}</button>
            {saved && <button type="button" className="btn ghost" onClick={() => { setEditing(false); setMsg(null); }}>Cancel</button>}
          </div>
        </form>
      )}
      {msg && <p className={`inq-banner ${msg.kind}`} role="alert">{msg.text}</p>}
    </section>
  );
}
