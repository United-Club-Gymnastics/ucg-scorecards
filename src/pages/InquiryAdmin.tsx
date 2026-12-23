// The Inquiries tab on the admin page: the queue, with Setup (the Staff QR and printing numbered forms) in a popup — and, for
// the scorecard on screen in the Scorecard photos tab, any inquiries filed against it.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import QrCode from '../components/QrCode';
import Select from '../components/Select';
import type { Discipline } from '../lib/apparatus';
import { DISCIPLINE_NAME, formatNumber, inBlock, MAX_PRINT, nextNumber, NUMBER_BLOCK, outcomeText, STATUS_LABEL, staffUrl, type Inquiry } from '../lib/inquiry';
import { countStaffDevices, inquiriesForSheet, loadStaffCode, printedNumbers, resetStaffCode } from '../lib/inquiry-store';
import { Queue } from './QueuePage';
import { useUser } from './use-auth';
import './inquiry.css';

const enc = encodeURIComponent;

export default function InquiriesTab({ meetId }: { meetId: string }) {
  const user = useUser();
  const [setup, setSetup] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <div className="adm-tabbar-actions">
        <a className="btn ghost" href={`${import.meta.env.BASE_URL}guides/ucg-inquiries-guide.pdf`} download>How-to guide (PDF)</a>
        <button ref={opener} type="button" className="btn ghost" aria-haspopup="dialog" onClick={() => setSetup(true)}>Setup: Staff QR &amp; print forms</button>
      </div>
      <Queue meetId={meetId} by={user?.displayName || user?.email || 'Admin'} embedded />
      {setup && <SetupDialog meetId={meetId} onClose={() => { setSetup(false); opener.current?.focus(); }} />}
    </>
  );
}

function SetupDialog({ meetId, onClose }: { meetId: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-veil" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} className="modal adm-modal" role="dialog" aria-modal="true" aria-labelledby="adm-setup" tabIndex={-1}>
        <div className="adm-modal-head">
          <h2 id="adm-setup" className="display">Inquiry setup</h2>
          <button type="button" className="btn ghost small" onClick={onClose}>Close</button>
        </div>
        <InquirySetup meetId={meetId} />
      </div>
    </div>
  );
}

function InquirySetup({ meetId }: { meetId: string }) {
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
    // Coming back from the print tab: printing (or "Viewed, not printed") changed the numbers, so look again.
    const again = () => { printedNumbers(meetId).then((p) => live && setPrinted(p), () => {}); };
    window.addEventListener('focus', again);
    return () => { live = false; window.removeEventListener('focus', again); };
  }, [meetId]);

  // Each discipline has its own block of numbers (MAG 1xxx, WAG 2xxx, T&T 3xxx): the next form follows the highest printed in it.
  const block = NUMBER_BLOCK[discipline];
  const next = printed ? nextNumber(discipline, printed[discipline]) : block.min;
  const firstN = first ? Number(first) : next;
  const countN = Number(count);
  const okPrint = Number.isInteger(countN) && countN >= 1 && countN <= MAX_PRINT && inBlock(discipline, firstN) && inBlock(discipline, firstN + countN - 1);

  async function newCode() {
    if (code && !window.confirm('Make a new Staff QR? Every phone and tablet unlocked with the current one is locked again, and printed copies of it stop working.')) return;
    setBusy(true);
    try { setCode(await resetStaffCode(meetId)); setDevices(0); } catch { window.alert('Could not make a new Staff QR. Check the connection and try again.'); } finally { setBusy(false); }
  }

  return (
    <>
      {failed && <p className="adm-banner err" role="alert">Could not load the inquiry settings. Reload the page to try again.</p>}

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
        Each form has its own number and QR codes. The first digit says which form it is: MAG 1xxx, WAG 2xxx, T&amp;T 3xxx.
        {printed && ` Printed so far: WAG ${printed.WAG.length}, MAG ${printed.MAG.length}, T&T ${printed.TNT.length}.`}
      </p>
      <div className="adm-picks">
        <label className="adm-field">
          <span>Form</span>
          <Select aria-label="Form" value={discipline} onChange={(v) => { setDiscipline(v as Discipline); setFirst(''); }} options={(['WAG', 'MAG', 'TNT'] as Discipline[]).map((d) => ({ value: d, label: DISCIPLINE_NAME[d] }))} />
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
          : <span className="adm-banner warn" role="status">{DISCIPLINE_NAME[discipline]} forms are numbered {formatNumber(block.min)}–{formatNumber(block.max)}. Pick a first number in that range and up to {MAX_PRINT} forms.</span>}
      </p>
      <p className="inq-muted">Reprinting a number keeps its codes, so either copy’s stub still works.</p>
    </>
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
            <Link to={`/i/${enc(meetId)}/${i.number}`} state={{ from: 'admin', tab: 'photos' }}>Inquiry {i.number}</Link> · {i.athlete} · {STATUS_LABEL[i.status]}{i.status === 'done' ? ` — ${outcomeText(i)}` : ''}
          </li>
        ))}
      </ul>
    </div>
  );
}
