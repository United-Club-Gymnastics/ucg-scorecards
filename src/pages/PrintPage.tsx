// Admins print inquiry forms and the Staff QR here (black and white, US Letter, one form per page).
//   #/print/<meetId>/<WAG|MAG|TNT>/<first>/<count>  forms numbered first … first+count-1
//   #/print/<meetId>/staff                         the Staff QR sheet for the rules desk and judges' tables
// The forms follow the meet's paper forms (WAG, MAG, T&T), with the inquiry number and a staff QR at the top and a tear-off
// athlete stub at the bottom whose QR adds a video. Opening a print link saves each number's stub key first; a number printed
// before keeps its key, so a reprint works with either copy's stub.
import { useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import QrCode from '../components/QrCode';
import { formatNumber, formUrl, inBlock, MAX_PRINT, nextNumber, staffUrl, stubUrl } from '../lib/inquiry';
import { loadStaffCode, prepareForms, printedNumbers, releaseForms } from '../lib/inquiry-store';
import type { Discipline } from '../lib/apparatus';
import { loadMeetSettings } from '../lib/store';
import { useAdmin } from './use-staff';
import './inquiry.css';
import './print-forms.css';

type Route = { meetId: string; kind: 'staff' } | { meetId: string; kind: 'forms'; discipline: Discipline; first: number; count: number };

function parseRoute(path: string): Route | null {
  const s = /^\/print\/([^/]+)\/staff$/.exec(path);
  if (s) return { meetId: decodeURIComponent(s[1]), kind: 'staff' };
  const f = /^\/print\/([^/]+)\/(WAG|MAG|TNT)\/(\d{1,4})\/(\d{1,3})$/.exec(path);
  if (!f) return null;
  const first = Number(f[3]);
  const count = Number(f[4]);
  const d = f[2] as Discipline;
  if (count < 1 || count > MAX_PRINT || !inBlock(d, first) || !inBlock(d, first + count - 1)) return null;
  return { meetId: decodeURIComponent(f[1]), kind: 'forms', discipline: f[2] as Discipline, first, count };
}

export default function PrintPage() {
  const route = parseRoute(useLocation().pathname);
  const admin = useAdmin();
  if (!route) return <main className="pf-screen"><p className="inq-banner err" role="alert">This print link isn’t right. Open it again from Scorecard photos → Inquiries.</p></main>;
  if (admin === undefined) return <main className="pf-screen"><p role="status">Checking access…</p></main>;
  if (!admin) return <main className="pf-screen"><p className="inq-banner warn" role="alert">Admins only. Sign in on the Scorecard photos page first, then open this link again.</p></main>;
  return route.kind === 'staff' ? <StaffSheet meetId={route.meetId} /> : <Forms key={`${route.meetId}/${route.discipline}/${route.first}/${route.count}`} {...route} />;
}

function Toolbar({ children, ready, extra }: { children: ReactNode; ready: boolean; extra?: ReactNode }) {
  return (
    <div className="pf-bar no-print">
      <div>{children}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        {extra}
        <button type="button" className="btn primary" disabled={!ready} onClick={() => window.print()}>Print</button>
      </div>
    </div>
  );
}

function Forms({ meetId, discipline, first, count }: { meetId: string; discipline: Discipline; first: number; count: number }) {
  const [keys, setKeys] = useState<Map<string, string> | null>(null);
  const [fresh, setFresh] = useState<string[]>([]);
  const [released, setReleased] = useState<string[] | null>(null);
  const [nextUp, setNextUp] = useState('');
  const [releasing, setReleasing] = useState(false);
  const [error, setError] = useState('');
  const numbers = Array.from({ length: count }, (_, i) => formatNumber(first + i));
  const id = `${meetId}/${discipline}/${first}/${count}`;

  useEffect(() => {
    let live = true;
    const nums = Array.from({ length: count }, (_, i) => formatNumber(first + i));
    prepareForms(meetId, discipline, nums).then(
      (r) => { if (live) { setKeys(r.keys); setFresh(r.fresh); } },
      (e: Error) => live && setError(e.message.startsWith('Already printed') ? e.message : 'Could not save the form numbers. Check the connection and reload.'),
    );
    return () => { live = false; };
  }, [id, meetId, discipline, first, count]);

  // 2001–2005 when the numbers run on, else 2001, 2003.
  const span = (ns: string[]) => (ns.length > 1 && Number(ns[ns.length - 1]) - Number(ns[0]) === ns.length - 1 ? `${ns[0]}–${ns[ns.length - 1]}` : ns.join(', '));

  // "Viewed, not printed": give back the numbers this page just saved, so the next print starts at them again.
  async function release() {
    if (!window.confirm(`Mark ${fresh.length === 1 ? 'form' : 'forms'} ${span(fresh)} as not printed?\n\nThose numbers will be printed again next time. Only do this if you did NOT print them: a printed copy would end up sharing its number with a new form, and its stub would stop working.`)) return;
    setReleasing(true);
    try {
      const r = await releaseForms(meetId, fresh);
      setNextUp(formatNumber(nextNumber(discipline, (await printedNumbers(meetId))[discipline])));
      setReleased(r); setKeys(null);
    } catch { window.alert('Could not update the form numbers. Check the connection and try again.'); } finally { setReleasing(false); }
  }

  if (released) {
    const kept = fresh.filter((n) => !released.includes(n));
    return (
      <main className="pf-screen">
        <p className="inq-banner ok" role="status">
          {released.length ? `Marked as not printed: ${span(released)}.` : 'Nothing was changed.'}
          {kept.length > 0 && ` ${kept.join(', ')} ${kept.length === 1 ? 'was' : 'were'} already checked in, so ${kept.length === 1 ? 'it keeps its' : 'they keep their'} number.`}
          {nextUp && ` The next ${DISC_TITLE[discipline]} print starts at ${nextUp}.`} You can close this tab.
        </p>
      </main>
    );
  }

  return (
    <>
      <Toolbar ready={!!keys} extra={keys && fresh.length > 0 && (
        <button type="button" className="btn ghost" disabled={releasing} onClick={() => void release()}>{releasing ? 'Saving…' : 'Viewed, not printed'}</button>
      )}>
        <b>{DISC_TITLE[discipline]} inquiry {count === 1 ? `form ${numbers[0]}` : `forms ${numbers[0]}–${numbers[numbers.length - 1]}`}</b> · {count} page{count === 1 ? '' : 's'}, US Letter, black and white.
        Print at 100% (“Actual size”), one side.
        {error && <p className="inq-banner err" role="alert">{error}</p>}
        {!keys && !error && <p role="status">Saving the form numbers…</p>}
      </Toolbar>
      {keys && numbers.map((n) => <FormPage key={n} meetId={meetId} discipline={discipline} number={n} stubKey={keys.get(n) ?? ''} />)}
    </>
  );
}

const DISC_TITLE: Record<Discipline, string> = { WAG: 'WAG', MAG: 'MAG', TNT: 'T&T' };

function FormPage({ meetId, discipline, number, stubKey }: { meetId: string; discipline: Discipline; number: string; stubKey: string }) {
  const title = DISC_TITLE[discipline];
  return (
    <section className="pf-page" aria-label={`${title} inquiry form ${number}`}>
      <div className="pf-head">
        <img className="pf-logo" src="favicon.svg" alt="UCG" />
        <div className="pf-title">
          <h1 className="pf-cap">UCG {title} Score Inquiry Form</h1>
          <div className="pf-rule">{RULE[discipline]}</div>
        </div>
        <div className="pf-num">
          <div><div className="pf-cap pf-num-l">Inquiry</div><div className="pf-cap pf-num-n">{number}</div><div className="pf-small">Staff: scan</div></div>
          <QrCode text={formUrl(meetId, number)} size={88} label={`QR code for inquiry ${number}`} />
        </div>
      </div>
      {discipline === 'WAG' ? <Wag /> : discipline === 'MAG' ? <Mag /> : <Tnt />}
      <div className="pf-stub">
        <QrCode text={stubUrl(meetId, number, stubKey)} size={92} label={`Video upload QR code for inquiry ${number}`} />
        <div className="pf-stub-text">
          <div className="pf-cap pf-stub-l">Athlete stub — tear off and keep</div>
          <div className="pf-cap pf-stub-h">{title} inquiry {number} · Add your video</div>
          <div className="pf-stub-p">Scan with your phone to upload a video of the routine before you hand in the form. Only judges and meet staff see it.</div>
        </div>
      </div>
    </section>
  );
}

const RULE: Record<Discipline, string> = {
  WAG: 'Execution scores are NOT eligible for inquiry',
  MAG: 'Execution deductions are NOT eligible for inquiry',
  TNT: 'Execution and Horizontal Displacement scores are NOT eligible for inquiry',
};

const Ln = ({ w, flex, h }: { w?: number | string; flex?: number; h?: number }) => <span className="pf-ln" style={{ width: w, flex, height: h }} />;
const rows = (n: number, cols: number, h?: number) => Array.from({ length: n }, (_, r) => <tr key={r} style={h ? { height: h } : undefined}>{Array.from({ length: cols }, (_, c) => <td key={c} style={h ? { height: h } : undefined} />)}</tr>);
const Video = () => (
  <div className="pf-video"><b>Got video?</b> Upload it with the stub below before handing in this form. It’s automatically added to the online copy of this inquiry.</div>
);
const ScoringBox = ({ w }: { w?: number }) => (
  <div className="pf-box" style={{ width: w }}>
    <span className="pf-only">For Scoring Use Only</span><b>Processed by Scoring?</b><span className="pf-small">(initial once done)</span><Ln w="85%" h={18} />
  </div>
);

function Wag() {
  return (
    <>
      <div className="pf-line"><b>Athlete Name:</b><Ln flex={2} /><b>Club:</b><Ln flex={1.4} /><b>Session:</b><Ln w={70} /></div>
      <div className="pf-split">
        <div className="pf-col">
          <div className="pf-line" style={{ gap: 6 }}><b>Phone Number</b><span className="pf-note">(for judge questions)</span><Ln flex={1} /></div>
          <div className="pf-line" style={{ gap: 6 }}><b>Email</b><span className="pf-note">(we email you the result)</span><Ln flex={1} /></div>
          <div style={{ fontSize: 15 }}><b>Event:</b> Vault <Ln w={44} /> Bars <Ln w={44} /> Beam <Ln w={44} /> Floor <Ln w={44} /></div>
          <div><b>This inquiry is based upon the following:</b> (circle all that apply)<br /><span className="pf-note">Start Value / Neutral Deductions / Score Range / Falls or Unusual Occurrences</span></div>
          <div className="pf-notes" style={{ height: 62 }}><b>Notes about inquiry</b> (optional)</div>
        </div>
        <div className="pf-side" style={{ width: 230 }}>
          <b style={{ fontSize: 14 }}>Level (circle one)</b>
          <div className="pf-grid2"><span>Xcel Silver</span><span>Xcel Gold</span><span>Xcel Platinum</span><span>Xcel Diamond</span><span>Xcel Sapphire</span><span>UCG Infinity</span></div>
          <b style={{ fontSize: 14, marginTop: 4 }}>Gym Color (circle one)</b>
          <span style={{ fontSize: 14 }}>Green / Red / Yellow</span>
        </div>
      </div>
      <Video />
      <div className="pf-only pf-divide">Below is for Judge Use Only</div>
      <table className="pf-t">
        <thead><tr><th style={{ width: '26%' }}>Element/Bonus Value</th><th>Description of Element(s)</th><th style={{ width: '8%' }}>Y</th><th style={{ width: '8%' }}>N</th></tr></thead>
        <tbody>{rows(10, 4)}</tbody>
      </table>
      <div className="pf-split">
        <div className="pf-scores">
          <span /><b>Judge #1</b><b>Judge #2</b><b>Average</b>
          <b>Original SV</b><Ln /><Ln /><span />
          <b>Original Score</b><Ln /><Ln /><Ln />
          <b>Adjusted SV</b><Ln /><Ln /><span />
          <b>Adjusted Score</b><Ln /><Ln /><Ln />
        </div>
        <div className="pf-side" style={{ width: 210, gap: 4 }}>
          <b>Score Adjusted?</b><span className="pf-small">(circle)</span><span style={{ fontSize: 16 }}>YES / NO</span>
          <b style={{ marginTop: 6 }}>Signature of Chief Judge</b><Ln w="100%" h={22} />
        </div>
      </div>
      <div className="pf-split pf-grow" style={{ gap: 14, minHeight: 76 }}>
        <div className="pf-notes" style={{ flex: 1 }}><b>Notes about inquiry acceptance/denial</b> (optional)</div>
        <ScoringBox w={220} />
      </div>
    </>
  );
}

// Row heights (px) for the MAG form, tuned so the page fills down to the stub's cut line (forms are cut with scissors).
const MAG_SUGGESTED_ROW = 22;
const MAG_JUDGE_ROW = 27;

function Mag() {
  const evalTable = (comments: boolean) => (
    <table className={comments ? 'pf-t' : 'pf-t pf-t-slim'}>
      <thead><tr><th>Skill</th><th style={{ width: comments ? '11%' : '15%' }}>Value</th><th style={{ width: comments ? '11%' : '13%' }}>ND</th><th style={{ width: comments ? '11%' : '13%' }}>EG</th><th style={{ width: comments ? '12%' : '16%' }}>Bonus</th>{comments && <th style={{ width: '27%' }}>Comments</th>}</tr></thead>
      <tbody>{rows(8, comments ? 6 : 5, comments ? MAG_SUGGESTED_ROW : MAG_JUDGE_ROW)}</tbody>
    </table>
  );
  return (
    <>
      <div className="pf-line"><b>Athlete Name:</b><Ln flex={2} /><b>Club:</b><Ln flex={1.5} /><b>Session:</b><Ln w={70} /></div>
      <div className="pf-line"><b>Email</b><span className="pf-note">(we email you the result)</span><Ln flex={1} /></div>
      <div className="pf-line"><b>Phone Number:</b><Ln flex={1} /><b>Level (circle one):</b><span style={{ width: 200, display: 'flex', justifyContent: 'space-around' }}><span>Dev</span><span>Int</span><span>Adv</span></span></div>
      <div className="pf-line" style={{ gap: 11, whiteSpace: 'nowrap' }}><b>Apparatus (circle one):</b><span>FX</span><span>PH</span><span>SR</span><span>VT</span><span>PB</span><span>HB</span><b style={{ marginLeft: 'auto' }}>Start value flashed:</b><Ln w={56} /><b>Final score flashed:</b><Ln w={56} /></div>
      <div className="pf-split" style={{ gap: 16 }}>
        <div className="pf-col" style={{ gap: 5 }}>
          <div className="pf-line" style={{ gap: 10 }}><b className="pf-u">Suggested Evaluation:</b><b>Suggested SV:</b><Ln w={60} /></div>
          {evalTable(true)}
        </div>
        <div className="pf-col" style={{ flex: 'none', width: 200, gap: 6 }}>
          <Video />
          <b className="pf-u">Additional Notes (Optional):</b>
        </div>
      </div>
      <div className="pf-only pf-divide dashed">Below is for Judge and Meet Referee Only</div>
      <div className="pf-split" style={{ gap: 10, alignItems: 'center' }}>
        <div className="pf-col" style={{ gap: 4 }}><b className="pf-u">Original Evaluation:</b>{evalTable(false)}</div>
        <span aria-hidden="true" style={{ fontSize: 20, marginTop: 18 }}>→</span>
        <div className="pf-col" style={{ gap: 4 }}><span><b className="pf-u">Adjusted Evaluation:</b> (only list updated items)</span>{evalTable(false)}</div>
      </div>
      <div className="pf-split pf-grow" style={{ gap: 20 }}>
        <div className="pf-col" style={{ gap: 6 }}>
          <div className="pf-line" style={{ gap: 8 }}><b>Original SV:</b><Ln w={56} /><b>Original Score:</b><Ln w={56} /></div>
          <div className="pf-line" style={{ gap: 8 }}><b>Original ND:</b><Ln w={56} /></div>
          <div className="pf-split" style={{ gap: 10, marginTop: 6 }}>
            <div className="pf-box" style={{ flex: 1 }}><span className="pf-only">For Scoring Use Only</span>Processed by Scoring?<span className="pf-small">(initial once done)</span><Ln w="85%" h={18} /></div>
            <div className="pf-box" style={{ flex: 1 }}><span className="pf-only">For MAG Rep Only</span><span className="pf-small">(initial once done)</span><span className="pf-ln" style={{ width: '85%', height: 18, marginTop: 14 }} /></div>
          </div>
        </div>
        <div className="pf-col" style={{ gap: 6 }}>
          <div className="pf-line" style={{ gap: 8 }}><b>Adjusted SV:</b><Ln w={56} /><b>Adjusted Score:</b><Ln w={56} /></div>
          <div className="pf-line" style={{ gap: 8 }}><b>Adjusted ND:</b><Ln w={56} /></div>
          <div style={{ display: 'flex', gap: 20, marginTop: 6 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}><b className="pf-u">Score changed (Circle):</b><span style={{ fontSize: 15, fontWeight: 700 }}>NO &nbsp;&nbsp; YES</span></div>
            <b className="pf-u">Notes About Inquiry:</b>
          </div>
        </div>
      </div>
    </>
  );
}

function Tnt() {
  return (
    <>
      <div className="pf-line"><b>Athlete Name:</b><Ln flex={1.4} /><b>Club:</b><Ln flex={1} /></div>
      <div className="pf-line" style={{ gap: 10 }}><b>Session:</b><Ln w={70} /><b>Phone Number</b><span className="pf-note">(for judge questions)</span><Ln flex={1} /></div>
      <div className="pf-line" style={{ gap: 10 }}><b>Email</b><span className="pf-note">(we email you the result)</span><Ln flex={1} /></div>
      <div className="pf-split">
        <div className="pf-col" style={{ gap: 5 }}>
          <div><b>Please Review:</b> (circle all that apply)<br /><span className="pf-note">Element # / Routine DD / Penalties / Landing Deductions / Interruption</span></div>
          <div className="pf-notes" style={{ height: 78 }}><b>Notes about inquiry</b> (optional)</div>
        </div>
        <div className="pf-side" style={{ width: 220, fontSize: 13.5 }}>
          <span><b>Event:</b> (circle one)</span>
          <div className="pf-grid2" style={{ gap: 5 }}><span>Trampoline</span><span>Tumbling</span><span>Double Mini</span><span>Synchro</span></div>
          <span style={{ marginTop: 3 }}><b>Level</b> (circle one)</span><span>New / Intermediate / High</span>
        </div>
      </div>
      <Video />
      <div className="pf-only pf-divide">Below is for Judge Use Only</div>
      <b style={{ fontSize: 17 }}>Jury of Inquiry Notes:</b>
      <div className="pf-line" style={{ gap: 8, fontSize: 13.5 }}>Element #<Ln w={44} />called<Ln w={44} />Repeat?<Ln w={44} /># of valid elements<Ln w={44} />Maximum mark<Ln flex={1} /></div>
      <div className="pf-line" style={{ gap: 8, fontSize: 13.5 }}>Routine Difficulty:<Ln w={80} />Penalties:<Ln w={80} />Landing deductions/instability:<Ln flex={1} /></div>
      <div className="pf-decision">
        <b>Judges Original Decision:</b><b>SUSTAINED</b><span className="pf-sq" /><i>No change will be made to the athlete’s score</i>
        <span /><b>OVERRULED</b><span className="pf-sq" /><i>The athlete’s score will be changed</i>
      </div>
      <div className="pf-notes pf-grow" style={{ minHeight: 118, fontSize: 14 }}>Comments:</div>
      <div className="pf-line" style={{ gap: 8, fontSize: 12.5 }}><b>Chair of Panel Name (printed)</b><Ln flex={1} /></div>
      <div className="pf-line" style={{ gap: 8, fontSize: 12.5 }}><b>Chair of Panel Signature</b><Ln flex={1} /><b>Date</b><Ln w={120} /></div>
      <div className="pf-split" style={{ gap: 14, alignItems: 'flex-end' }}>
        <div className="pf-col" style={{ gap: 9 }}>
          <span><b style={{ fontSize: 15 }}>Updated Score:</b> <i>(if needed)</i></span>
          <div className="pf-line" style={{ gap: 6, fontWeight: 700 }}>DD<Ln flex={1} />E1<Ln flex={1} />E2<Ln flex={1} />E3/HD<Ln flex={1} />CJP ded<Ln flex={1} /></div>
          <div className="pf-line" style={{ gap: 6, fontWeight: 700 }}><i style={{ fontSize: 9.5, fontWeight: 400, width: 50, lineHeight: 1.1 }}>(for synchro if needed)</i>Tr2-E1<Ln flex={1} />Tr2-E2<Ln flex={1} />Tr2-HD<Ln flex={1} />Synch<Ln flex={1} /></div>
        </div>
        <ScoringBox w={200} />
      </div>
    </>
  );
}

function StaffSheet({ meetId }: { meetId: string }) {
  const [code, setCode] = useState<string | null>(null);
  const [meetName, setMeetName] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    loadStaffCode(meetId).then(setCode, () => setFailed(true));
    loadMeetSettings(meetId).then((s) => setMeetName(s.meetName), () => {});
  }, [meetId]);
  return (
    <>
      <Toolbar ready={!!code}>
        <b>Staff QR</b> for the rules desk and the judges’ tables. Anyone who scans it can open inquiries and their videos — keep it with staff.
        {failed && <p className="inq-banner err" role="alert">Could not load the Staff QR. Reload to try again.</p>}
        {code === '' && <p className="inq-banner warn" role="alert">This meet has no Staff QR yet. Make one on Scorecard photos → Inquiries, then open this again.</p>}
      </Toolbar>
      {code && (
        <section className="pf-page pf-staff" aria-label="Staff QR">
          <img className="pf-logo" src="favicon.svg" alt="UCG" style={{ width: 90, height: 90 }} />
          <div className="pf-cap" style={{ fontSize: 20, letterSpacing: '.14em' }}>{meetName || 'UCG'} · Inquiries</div>
          <h1 className="pf-cap" style={{ fontSize: 64 }}>Staff QR</h1>
          <QrCode text={staffUrl(meetId, code)} size={360} label="Staff QR code" />
          <p style={{ fontSize: 20, maxWidth: 560, lineHeight: 1.4 }}>Scan once with your phone or tablet to set it up for inquiries: checking forms in, watching videos and closing them out. Then scan the QR at the top of any inquiry form to open it.</p>
          <p className="pf-cap" style={{ fontSize: 22, border: '3px solid #000', padding: '8px 18px' }}>Staff only — do not post publicly</p>
        </section>
      )}
    </>
  );
}
