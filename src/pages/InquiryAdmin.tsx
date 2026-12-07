// The Inquiries card on the Scorecard photos page (admins): the Staff QR, printing numbered forms, the queue link — and, for
// the scorecard on screen, any inquiries filed against it.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import QrCode from '../components/QrCode';
import Select from '../components/Select';
import type { Discipline } from '../lib/apparatus';
import { DISCIPLINE_NAME, formatNumber, MAX_PRINT, outcomeText, STATUS_LABEL, staffUrl, type Inquiry } from '../lib/inquiry';
import { countStaffDevices, inquiriesForSheet, loadStaffCode, printedNumbers, resetStaffCode } from '../lib/inquiry-store';
import './inquiry.css';

const enc = encodeURIComponent;

export default function InquiryAdmin({ meetId }: { meetId: string }) {
  const [code, setCode] = useState<string | null>(null);
  const [devices, setDevices] = useState<number | null>(null);
  const [printed, setPrinted] = useState<Record<Discipline, string[]> | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [discipline, setDiscipline] = useState<Discipline>('WAG');
  const [first, setFirst] = useState('');
  const [count, setCount] = useState('50');

  useEffect(() => {
    let live = true;
    Promise.all([loadStaffCode(meetId), countStaffDevices(meetId), printedNumbers(meetId)]).then(
      ([c, n, p]) => { if (live) { setCode(c); setDevices(n); setPrinted(p); setFailed(false); } },
      () => live && setFailed(true),
    );
    return () => { live = false; };
  }, [meetId]);

  // Numbers run on across all disciplines, so a number names one form: the next form starts after the highest printed.
  const all = printed ? [...printed.WAG, ...printed.MAG, ...printed.TNT] : [];
  const next = all.length ? Math.max(...all.map(Number)) + 1 : 1;
  const firstN = first ? Number(first) : next;
  const countN = Number(count);
  const okPrint = Number.isInteger(firstN) && firstN >= 1 && Number.isInteger(countN) && countN >= 1 && countN <= MAX_PRINT && firstN + countN - 1 <= 9999;

  async function newCode() {
    if (code && !window.confirm('Make a new Staff QR? Every phone and tablet unlocked with the current one is locked again, and printed copies of it stop working.')) return;
    setBusy(true);
    try { setCode(await resetStaffCode(meetId)); setDevices(0); } catch { window.alert('Could not make a new Staff QR. Check the connection and try again.'); } finally { setBusy(false); }
  }

  return (
    <section className="adm-card" aria-labelledby="adm-inq">
      <h2 id="adm-inq" className="display">Inquiries</h2>
      {failed && <p className="adm-banner err" role="alert">Could not load the inquiry settings. Reload the page to try again.</p>}
      <p><Link className="btn primary" to={`/q/${enc(meetId)}`}>Open the inquiry queue</Link></p>

      <h3>Staff QR</h3>
      <p className="inq-muted">Staff scan it once to set up their phone or tablet for inquiries. Keep it at the rules desk and the judges’ tables — not on public walls.</p>
      {code === null && !failed && <p role="status">Loading…</p>}
      {code !== null && (
        <div className="inq-row" style={{ alignItems: 'flex-start' }}>
          {code && <QrCode text={staffUrl(meetId, code)} size={120} label="Staff QR code" />}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {code ? <span><b>{devices ?? '…'}</b> device{devices === 1 ? '' : 's'} unlocked</span> : <span>No Staff QR yet.</span>}
            <div className="inq-row">
              {code && <a className="btn ghost" href={`#/print/${enc(meetId)}/staff`} target="_blank" rel="noreferrer">Print Staff QR</a>}
              <button type="button" className={code ? 'btn danger' : 'btn primary'} disabled={busy} onClick={() => void newCode()}>{code ? 'New code (locks every device)' : 'Make Staff QR'}</button>
            </div>
          </div>
        </div>
      )}

      <h3>Print forms</h3>
      <p className="inq-muted">
        Each form has its own number and QR codes. Numbers run on across WAG, MAG and T&amp;T.
        {printed && ` Printed so far: WAG ${printed.WAG.length}, MAG ${printed.MAG.length}, T&T ${printed.TNT.length}.`}
      </p>
      <div className="adm-picks">
        <label className="adm-field">
          <span>Form</span>
          <Select aria-label="Form" value={discipline} onChange={(v) => setDiscipline(v as Discipline)} options={(['WAG', 'MAG', 'TNT'] as Discipline[]).map((d) => ({ value: d, label: DISCIPLINE_NAME[d] }))} />
        </label>
        <label className="adm-field">
          <span>First number</span>
          <input className="inq-input" inputMode="numeric" value={first} placeholder={formatNumber(next)} onChange={(e) => setFirst(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        </label>
        <label className="adm-field">
          <span>How many (up to {MAX_PRINT})</span>
          <input className="inq-input" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, '').slice(0, 3))} />
        </label>
      </div>
      <p style={{ marginTop: 10 }}>
        {okPrint
          ? <a className="btn primary" href={`#/print/${enc(meetId)}/${discipline}/${firstN}/${countN}`} target="_blank" rel="noreferrer">Open forms {formatNumber(firstN)}–{formatNumber(firstN + countN - 1)} to print</a>
          : <span className="adm-banner warn" role="status">Pick a first number from 1 and up to {MAX_PRINT} forms (numbers stop at 9999).</span>}
      </p>
      <p className="inq-muted">Reprinting a number keeps its codes, so either copy’s stub still works.</p>
    </section>
  );
}

/** The inquiries filed against the scorecard on screen. */
export function SheetInquiries({ meetId, sessionId, event, squad }: { meetId: string; sessionId: string; event: string; squad: string }) {
  const [rows, setRows] = useState<Inquiry[] | null>(null);
  const id = `${meetId}/${sessionId}/${event}/${squad}`;
  useEffect(() => {
    let live = true;
    inquiriesForSheet(meetId, sessionId, event, squad).then((r) => live && setRows(r), () => live && setRows([]));
    return () => { live = false; };
  }, [id, meetId, sessionId, event, squad]);
  if (!rows?.length) return null;
  return (
    <div className="adm-banner warn" role="status">
      <b>{rows.length === 1 ? 'An inquiry was' : `${rows.length} inquiries were`} filed on this scorecard:</b>
      <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
        {rows.map((i) => (
          <li key={i.number}>
            <Link to={`/i/${enc(meetId)}/${i.number}`}>Inquiry {i.number}</Link> · {i.athlete} · {STATUS_LABEL[i.status]}{i.status === 'done' ? ` — ${outcomeText(i)}` : ''}
          </li>
        ))}
      </ul>
    </div>
  );
}
