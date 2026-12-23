// The queue's "Paper check" tab, for the end of a session: every handled inquiry of each session in form-number order. Score
// verification goes through the stack of paper, signs each form and ticks it here (or types its number); what is left
// unticked is the paper still to find. Inquiries not handled yet are listed too, so none is forgotten.
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { clockTime, outcomeText, readNumber, STATUS_LABEL, type PaperSession } from '../lib/inquiry';
import { eventName, squadLabel } from '../lib/sheet';

export default function PaperCheck({ meetId, sessions, embedded, onSign }: {
  meetId: string; sessions: PaperSession[]; embedded: boolean; onSign: (number: string, signed: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState('');
  const [text, setText] = useState('');
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const to = (n: string) => `/i/${encodeURIComponent(meetId)}/${n}`;
  const from = embedded ? { from: 'admin', tab: 'inquiries' } : undefined;

  async function sign(number: string, signed: boolean) {
    setBusy(number);
    setSaid(null);
    try {
      await onSign(number, signed);
      setSaid({ ok: true, text: signed ? `${number}: paper here and signed.` : `${number}: not signed.` });
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      setSaid({ ok: false, text: code.includes('permission') ? 'The server refused this. Reload the page; if it happens again, scan the Staff QR.' : `Could not save ${number}. Check the signal and try again.` });
    } finally { setBusy(''); }
  }

  async function typed() {
    const n = readNumber(text);
    if (!n) return;
    const s = sessions.find((x) => [...x.handled, ...x.open].some((i) => i.number === n));
    const i = s?.handled.find((x) => x.number === n);
    if (!s) setSaid({ ok: false, text: `${n} isn’t in this list. Check the number and the session chosen above.` });
    else if (!i) setSaid({ ok: false, text: `${n} isn’t handled yet, so don’t sign it. Handle it first.` });
    else if (i.paperSignedAt) setSaid({ ok: true, text: `${n} is already ticked.` });
    else await sign(n, true);
    setText('');
    input.current?.focus();
  }

  if (sessions.length === 0) return <p className="inq-card">No inquiries here yet.</p>;
  return (
    <>
      <section className="inq-card">
        <p>At the end of the session, go through the paper forms. <b>Sign the scoring box on each one, then tick it here</b> or type its number. Anything left unticked is paper to find.</p>
        <form className="pc-type" onSubmit={(e) => { e.preventDefault(); void typed(); }}>
          <label htmlFor="pc-num"><b>Form #</b></label>
          <input ref={input} id="pc-num" className="inq-input" inputMode="numeric" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} placeholder="2142" />
          <button type="submit" className="btn primary" disabled={!!busy || !readNumber(text)}>Here and signed</button>
        </form>
        <div aria-live="polite">{said && <p className={`inq-banner ${said.ok ? 'ok' : 'err'}`} style={{ margin: '12px 0 0' }}>{said.text}</p>}</div>
      </section>
      {sessions.map((s) => {
        const left = s.handled.length - s.signed;
        const complete = left === 0 && s.open.length === 0;
        return (
          <section key={s.sessionId} className="inq-card" aria-label={s.title}>
            <div className="pc-head">
              <h2>{s.title}</h2>
              <span className={`st ${complete ? 'vid' : 'new'}`}>{complete ? '✓ Complete' : `${s.signed} of ${s.handled.length} signed`}</span>
            </div>
            {s.open.length > 0 && (
              <p className="inq-banner warn"><b>Not handled yet:</b> {s.open.map((i, n) => <span key={i.number}>{n > 0 && ', '}<Link to={to(i.number)} state={from}>{i.number}</Link> ({STATUS_LABEL[i.status].toLowerCase()})</span>)}</p>
            )}
            <ul className="pc-list">
              {s.handled.map((i) => (
                <li key={i.number} className={i.paperSignedAt ? 'on' : undefined}>
                  <label>
                    <input type="checkbox" checked={!!i.paperSignedAt} disabled={!!busy} onChange={(e) => void sign(i.number, e.target.checked)} />
                    <span className="q-num">{i.number}</span>
                    <span className="q-who"><b>{i.athlete}</b> · {i.club}<br />{eventName(i.discipline, i.event)} · {squadLabel(i.event, i.squad)} · {outcomeText(i)}
                      {i.paperSignedAt && <><br />Signed {clockTime(i.paperSignedAt)}{i.paperSignedBy ? ` · ${i.paperSignedBy}` : ''}</>}
                    </span>
                  </label>
                  <Link className="btn ghost small" to={to(i.number)} state={from} aria-label={`Open inquiry ${i.number}`}>Open</Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}
