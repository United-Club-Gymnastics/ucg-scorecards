import { describe, expect, it } from 'vitest';
import { emailRequest, failureText } from '../../functions/src/decide';
import { cleanEmail, emailState, parseInquiry, resultAddress } from '../../src/lib/inquiry';
import { attachmentName, buildResultEmail, resultLine, type EmailInquiry } from '../../src/lib/inquiry-email';

// Invented data only.
const inq: EmailInquiry = {
  number: '0142', discipline: 'WAG', athlete: 'Ivo Invented09', club: 'Beta Flyers', sessionTitle: 'Session 2 – Green',
  event: 'UB', squad: 'C', categories: ['Start Value', 'Neutral Deductions'], outcome: 'changed', oldScore: '12.780', newScore: '12.880',
  resultNote: 'Start value confirmed at 4.4.\nThe connection bonus was credited.',
};
const ts = (ms: number) => ({ toMillis: () => ms });

describe('email addresses', () => {
  it('cleans one address and refuses anything else', () => {
    expect(cleanEmail('  Coach.Pat@Example.ORG ')).toBe('coach.pat@example.org');
    expect(cleanEmail('a@b.co')).toBe('a@b.co');
    for (const bad of ['', 'pat', 'pat@example', 'pat @example.org', 'a@b.org, c@d.org', 'Pat <pat@example.org>', 'a@@b.org']) expect(cleanEmail(bad)).toBeNull();
    expect(cleanEmail(`${'x'.repeat(250)}@b.org`)).toBeNull();
  });

  it('prefers the address the athlete typed on the stub page', () => {
    expect(resultAddress({ email: 'desk@example.org' }, 'Stub@Example.org')).toBe('stub@example.org');
    expect(resultAddress({ email: 'desk@example.org' }, '')).toBe('desk@example.org');
    expect(resultAddress({ email: 'not an email' }, '')).toBe('');
  });
});

describe('email status', () => {
  const at = new Date('2027-03-12T15:00:00Z');
  it('counts the server answer only for the latest request', () => {
    expect(emailState({ emailRequestedAt: null, emailStatus: 'sent', emailStatusFor: at })).toBe('none');
    expect(emailState({ emailRequestedAt: at, emailStatus: '', emailStatusFor: null })).toBe('sending');
    expect(emailState({ emailRequestedAt: at, emailStatus: 'sent', emailStatusFor: new Date(at.getTime() - 1000) })).toBe('sending');
    expect(emailState({ emailRequestedAt: at, emailStatus: 'sent', emailStatusFor: new Date(at) })).toBe('sent');
    expect(emailState({ emailRequestedAt: at, emailStatus: 'failed', emailStatusFor: new Date(at) })).toBe('failed');
  });

  it('reads the new fields, tolerating junk', () => {
    const i = parseInquiry('0142', { email: 'a@b.org', resultNote: 'ok', emailTo: 'a@b.org', emailStatus: 'weird', emailError: 5 });
    expect(i).toMatchObject({ email: 'a@b.org', resultNote: 'ok', emailTo: 'a@b.org', emailStatus: '', emailError: '', emailRequestedAt: null });
  });
});

describe('the result email', () => {
  it('says the old and new score when it changed', () => {
    expect(resultLine(inq)).toBe('Score changed from 12.780 to 12.880.');
    expect(resultLine({ ...inq, oldScore: '' })).toBe('Score changed to 12.880.');
    expect(resultLine({ ...inq, outcome: 'nochange' })).toBe('No change to the score.');
  });

  it('builds the subject, text and html', () => {
    const e = buildResultEmail('Demo Nationals 2027', inq);
    expect(e.subject).toBe('Demo Nationals 2027: result of score inquiry 0142 (Ivo Invented09, Uneven Bars)');
    expect(e.text).toContain('Athlete: Ivo Invented09 (Beta Flyers)');
    expect(e.text).toContain('Event: Uneven Bars · Squad C');
    expect(e.text).toContain('Inquiring about: Start Value, Neutral Deductions');
    expect(e.text).toContain('handed in at Demo Nationals 2027, and you can find the result below.');
    expect(e.text).toContain('RESULT: Score changed from 12.780 to 12.880.');
    expect(e.text).toContain("Judges' notes:\nStart value confirmed at 4.4.\nThe connection bonus was credited.");
    // the result comes before the details
    expect(e.text.indexOf('RESULT:')).toBeLessThan(e.text.indexOf('Inquiry details'));
    expect(e.text).toContain('A photo of the completed inquiry form is attached.');
    expect(e.text).toMatch(/UCG Nationals Inquiries\nDemo Nationals 2027$/);
    expect(e.html).toContain('font-size:21px;font-weight:bold;line-height:1.3;color:#1b2430;">Score changed from 12.780 to 12.880.</div>');
    expect(e.html).toContain('and you can find the result below.</p>');
  });

  it('leaves out the old and new score when nothing changed, and the photo line when none is attached', () => {
    const e = buildResultEmail('', { ...inq, outcome: 'nochange', oldScore: '', newScore: '' }, { attached: false });
    expect(e.text).toContain('RESULT: No change to the score.');
    expect(e.text).not.toContain('12.');
    expect(e.text).not.toContain('attached');
    expect(e.subject.startsWith('UCG Nationals:')).toBe(true);
  });

  it('escapes what staff typed in the html', () => {
    const e = buildResultEmail('Meet', { ...inq, resultNote: '<b>x</b> & "y"', athlete: 'A <script>' });
    expect(e.html).toContain('&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;');
    expect(e.html).not.toContain('<script>');
  });

  it('names the attachment', () => expect(attachmentName('0142')).toBe('Inquiry 0142 - completed form.jpg'));
});

describe('when the server sends', () => {
  const done = { status: 'done', emailTo: 'pat@example.org', emailRequestedAt: ts(1000) };
  it('sends once per request', () => {
    expect(emailRequest(undefined, done)).toEqual({ to: 'pat@example.org', requestedAt: 1000 });
    expect(emailRequest({ status: 'scoring' }, done)).toEqual({ to: 'pat@example.org', requestedAt: 1000 });
    expect(emailRequest(done, { ...done, emailStatus: 'sent' })).toBeNull(); // the server's own status write
    expect(emailRequest(done, { ...done, emailRequestedAt: ts(2000) })).toEqual({ to: 'pat@example.org', requestedAt: 2000 }); // Send again
  });
  it('does not send without a request, an address, or before it is done', () => {
    expect(emailRequest(undefined, { ...done, status: 'scoring' })).toBeNull();
    expect(emailRequest(undefined, { ...done, emailRequestedAt: null })).toBeNull();
    expect(emailRequest(undefined, { ...done, emailTo: '' })).toBeNull();
    expect(emailRequest(undefined, { ...done, emailTo: 'a@b.org, c@d.org' })).toBeNull();
    expect(emailRequest(done, undefined)).toBeNull();
  });
  it('explains failures in plain words', () => {
    expect(failureText({ code: 'EAUTH' })).toMatch(/password/);
    expect(failureText({ code: 'EENVELOPE' })).toMatch(/address was refused/);
    expect(failureText({ responseCode: 550 })).toMatch(/address was refused/);
    expect(failureText(new Error('x'))).toMatch(/Try Send again/);
  });
});
