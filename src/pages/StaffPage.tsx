// `#/staff/<meetId>/<code>`: the Staff QR (kept at the rules desk and the judges' tables). Scanning it unlocks this phone or
// tablet as meet staff, so it can check inquiries in, play their videos and close them. The device signs in anonymously; the
// rules accept it only with the meet's current code. An admin making a new code locks every device again.
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { parseStaffPath } from '../lib/inquiry';
import { enrollStaff, rememberedName } from '../lib/inquiry-store';
import { loadMeetSettings } from '../lib/store';
import { useStaff } from './use-staff';
import './inquiry.css';

export default function StaffPage() {
  const link = parseStaffPath(useLocation().pathname);
  if (!link) {
    return <main className="inq"><section className="inq-card" role="alert"><h1 className="display inq-h" style={{ color: 'inherit' }}>Not a staff link</h1><p>Scan the Staff QR at the rules desk again.</p></section></main>;
  }
  return <Enroll meetId={link.meetId} code={link.code} />;
}

function Enroll({ meetId, code }: { meetId: string; code: string }) {
  const [recheck, setRecheck] = useState(0);
  const staff = useStaff(meetId, recheck);
  const [meetName, setMeetName] = useState('');
  const [name, setName] = useState(rememberedName());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { loadMeetSettings(meetId).then((s) => setMeetName(s.meetName), () => {}); }, [meetId]);

  async function unlock() {
    setBusy(true);
    setError('');
    try {
      await enrollStaff(meetId, code, name);
      setRecheck((n) => n + 1);
    } catch (e) {
      const c = (e as { code?: string }).code ?? '';
      setError(c.includes('permission') ? 'This Staff QR is out of date. Ask the rules desk for the current one.' : 'Could not unlock this device. Check the signal and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="inq">
      <header className="inq-top">
        <span className="inq-eyebrow">{meetName || 'UCG'} · Inquiries</span>
        <h1 className="display inq-h">Staff device</h1>
      </header>
      {staff.state === 'loading' && <p role="status">Checking this device…</p>}
      {staff.state === 'error' && <p className="inq-banner err" role="alert">Could not reach the server. Check the signal and reload.</p>}
      {staff.state === 'staff' && (
        <section className="inq-card">
          <p className="inq-banner ok" role="status"><b>This device is set up as meet staff</b>{staff.name ? ` (${staff.name})` : ''}.</p>
          <p>Scan the QR at the top of any inquiry form to open it, or open the queue.</p>
          <Link className="btn primary inq-big" to={`/q/${encodeURIComponent(meetId)}`}>Open the inquiry queue</Link>
        </section>
      )}
      {staff.state === 'not' && (
        <section className="inq-card">
          <p>Unlock this phone or tablet for inquiries at {meetName || 'this meet'}: checking forms in, watching videos and closing them out.</p>
          <label className="inq-field">
            <span>Your name and role</span>
            <input className="inq-input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sam — WAG Rules Rep" autoComplete="name" />
          </label>
          <button type="button" className="btn primary inq-big" disabled={busy || name.trim().length < 2} onClick={() => void unlock()}>{busy ? 'Unlocking…' : 'Unlock this device'}</button>
          {error && <p className="inq-banner err" role="alert">{error}</p>}
          <p className="inq-muted" style={{ marginTop: 10 }}>Your name shows on the inquiries you check in or close.</p>
        </section>
      )}
    </main>
  );
}
