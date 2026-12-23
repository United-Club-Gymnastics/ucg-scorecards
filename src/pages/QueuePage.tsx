// `#/q/<meetId>`: the inquiry queue for the score verification team (and anyone on staff). "Needs scoring" — the Rules Rep has
// photographed the judged form — is the action list: a coral banner, its count on the browser tab, oldest first. "Paper check"
// is the end-of-session list: tick each handled inquiry once its paper form is in hand and signed. It asks the server every 10 seconds for
// what changed since the last look (cheap: only changed inquiries and new videos come back).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Select from '../components/Select';
import PaperCheck from './PaperCheck';
import { clockTime, DISCIPLINE_NAME, emailState, hasNewVideo, outcomeText, paperCheck, queueOrder, readNumber, STATUS_LABEL, type Inquiry, type InquiryVideo, type Status } from '../lib/inquiry';
import { loadInquiries, loadVideos, signPaper } from '../lib/inquiry-store';
import { eventName, squadLabel } from '../lib/sheet';
import { loadMeetSettings } from '../lib/store';
import { useStaff } from './use-staff';
import './inquiry.css';

const POLL_MS = 10_000;
const TABS: Status[] = ['judge', 'scoring', 'done'];

export default function QueuePage() {
  const m = /^\/q\/([^/]+)$/.exec(useLocation().pathname);
  const meetId = m ? decodeURIComponent(m[1]) : '';
  const staff = useStaff(meetId);
  if (!meetId) return <main className="inq"><p className="inq-banner err" role="alert">This isn’t a queue link.</p></main>;
  if (staff.state === 'loading') return <main className="inq"><p role="status">Checking this device…</p></main>;
  if (staff.state === 'error') return <main className="inq"><p className="inq-banner err" role="alert">Could not reach the server. Check the signal and reload.</p></main>;
  if (staff.state === 'not') return <main className="inq"><p className="inq-banner warn" role="alert"><b>Staff only.</b> Scan the Staff QR at the rules desk first, then open the queue again.</p></main>;
  return (
    <main className="inq wide">
      <Queue meetId={meetId} by={staff.name} />
    </main>
  );
}

/** The queue itself: on its own page for staff devices, and as the Inquiries tab on the admin page (`embedded`: no heading,
 *  and each inquiry remembers to come back to that tab). */
export function Queue({ meetId, by, embedded = false }: { meetId: string; by: string; embedded?: boolean }) {
  const [rows, setRows] = useState<Map<string, Inquiry> | null>(null);
  const [videos, setVideos] = useState<Map<string, InquiryVideo>>(new Map());
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Status | 'paper'>('scoring');
  const [session, setSession] = useState('');
  const [meetName, setMeetName] = useState('');
  const [open, setOpen] = useState('');
  const since = useRef<{ inq?: Date; vid?: Date }>({});
  const navigate = useNavigate();

  useEffect(() => { loadMeetSettings(meetId).then((s) => setMeetName(s.meetName), () => {}); }, [meetId]);

  useEffect(() => {
    let live = true;
    async function poll() {
      try {
        const [inqs, vids] = await Promise.all([loadInquiries(meetId, since.current.inq), loadVideos(meetId, { since: since.current.vid })]);
        if (!live) return;
        // Ask next time from a little before the newest change seen (server clocks, not this device's).
        const latest = (ds: (Date | null)[], prev?: Date) => ds.reduce<Date | undefined>((a, d) => (d && (!a || d > a) ? d : a), prev);
        const li = latest(inqs.map((i) => i.updatedAt), since.current.inq);
        const lv = latest(vids.map((v) => v.at), since.current.vid);
        since.current = { inq: li && new Date(li.getTime() - 1), vid: lv && new Date(lv.getTime() - 1) };
        setRows((old) => { const m = new Map(old ?? []); for (const i of inqs) m.set(i.number, i); return m; });
        setVideos((old) => { if (!vids.length) return old; const m = new Map(old); for (const v of vids) m.set(v.id, v); return m; });
        setFailed(false);
      } catch {
        if (live) setFailed(true);
      }
    }
    void poll();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void poll(); }, POLL_MS);
    const onShow = () => { if (document.visibilityState === 'visible') void poll(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { live = false; clearInterval(t); document.removeEventListener('visibilitychange', onShow); };
  }, [meetId]);

  const all = useMemo(() => [...(rows?.values() ?? [])], [rows]);
  const sessions = useMemo(() => [...new Map(all.map((i) => [i.sessionId, i.sessionTitle])).entries()].sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true })), [all]);
  const shown = session ? all.filter((i) => i.sessionId === session) : all;
  const byNumber = useMemo(() => {
    const m = new Map<string, InquiryVideo[]>();
    for (const v of videos.values()) m.set(v.number, [...(m.get(v.number) ?? []), v]);
    return m;
  }, [videos]);
  const count = (s: Status) => shown.filter((i) => i.status === s).length;
  const need = all.filter((i) => i.status === 'scoring').length;

  useEffect(() => {
    const before = document.title;
    document.title = need ? `(${need}) Inquiries — needs scoring` : 'Inquiries';
    return () => { document.title = before; };
  }, [need]);

  const unsigned = shown.filter((i) => i.status === 'done' && !i.paperSignedAt).length;
  const list = tab === 'paper' ? [] : queueOrder(shown, tab);
  async function sign(number: string, signed: boolean) {
    await signPaper(meetId, number, signed, by);
    // Show it now; the next poll brings the server's copy.
    setRows((old) => { const m = new Map(old ?? []); const i = m.get(number); if (i) m.set(number, { ...i, paperSignedAt: signed ? new Date() : null, paperSignedBy: signed ? by : '' }); return m; });
  }
  const go = () => { const n = readNumber(open); if (n) navigate(`/i/${encodeURIComponent(meetId)}/${n}`, { state: embedded ? { from: 'admin', tab: 'inquiries' } : undefined }); };

  return (
    <>
      {!embedded && (
        <header className="inq-top">
          <span className="inq-eyebrow">{meetName || 'UCG'}</span>
          <h1 className="display inq-h">Inquiries</h1>
        </header>
      )}
      {failed && <p className="inq-banner err" role="alert">Lost the connection — still trying every 10 seconds.</p>}
      {need > 0 && (
        <div className="q-alert" role="status" aria-live="polite">
          <b>{need} need{need === 1 ? 's' : ''} scoring</b>
          <span>The judged form is photographed. Open each one, update ScoreFlippers if the score changed, then mark it handled.</span>
        </div>
      )}
      <div className="q-bar">
        <div role="tablist" aria-label="Status" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {TABS.map((s) => <button key={s} role="tab" type="button" className="q-tab" aria-selected={tab === s} onClick={() => setTab(s)}>{STATUS_LABEL[s]} · {count(s)}</button>)}
          <button role="tab" type="button" className="q-tab" aria-selected={tab === 'paper'} onClick={() => setTab('paper')}>Paper check · {unsigned}</button>
        </div>
        <div style={{ minWidth: 200 }}>
          <Select aria-label="Session" value={session} onChange={setSession} options={[{ value: '', label: 'All sessions' }, ...sessions.map(([id, t]) => ({ value: id, label: t }))]} />
        </div>
        <form className="q-open" onSubmit={(e) => { e.preventDefault(); go(); }}>
          <label htmlFor="q-num" className="inq-muted">Open #</label>
          <input id="q-num" className="inq-input" inputMode="numeric" value={open} onChange={(e) => setOpen(e.target.value)} placeholder="2142" />
          <button type="submit" className="btn ghost" disabled={!readNumber(open)}>Open</button>
        </form>
      </div>

      {!rows && !failed && <p role="status">Loading inquiries…</p>}
      {rows && tab === 'paper' && <PaperCheck meetId={meetId} sessions={paperCheck(shown)} embedded={embedded} onSign={sign} />}
      {rows && tab !== 'paper' && list.length === 0 && <p className="inq-card">Nothing here right now.</p>}
      <ul className="q-list">
        {list.map((i) => {
          const vids = byNumber.get(i.number) ?? [];
          const fresh = hasNewVideo(i, vids);
          const when = i.status === 'scoring' ? i.judgeDoneAt : i.status === 'done' ? i.closedAt : i.checkedInAt;
          return (
            <li key={i.number}>
              <Link className="q-row" to={`/i/${encodeURIComponent(meetId)}/${i.number}`} state={embedded ? { from: 'admin', tab: 'inquiries' } : undefined}>
                <span className="q-num">{i.number}</span>
                <span className="q-who">
                  <b>{i.athlete}</b> · {i.club}<br />
                  {i.sessionTitle} · {DISCIPLINE_NAME[i.discipline]} · {eventName(i.discipline, i.event)} · {squadLabel(i.event, i.squad)}
                  {i.categories.length > 0 && <><br />Inquiring about: <b>{i.categories.join(' · ')}</b></>}
                  {i.status === 'done' && <><br />{outcomeText(i)}</>}
                </span>
                <span className="q-tags">
                  {fresh ? <span className="st new">New video</span> : vids.length > 0 ? <span className="st vid">Video</span> : null}
                  {i.status === 'done' && emailState(i) === 'failed' && <span className="st scoring">Email failed</span>}
                  {i.status === 'done' && i.paperSignedAt && <span className="st vid">Paper signed</span>}
                  <span className={`st ${i.status}`}>{STATUS_LABEL[i.status]}</span>
                  <span className="q-time">{clockTime(when)}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
