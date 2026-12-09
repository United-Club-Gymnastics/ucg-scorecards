// Pure: the result email sent to whoever handed in an inquiry, once scoring closes it (Julia, 2026-12-08). The scoring
// screen previews it and the server (functions/) sends it, so both use this one builder. From "UCG Nationals Inquiries"
// <info@unitedclubgymnastics.org>; replies go to info@. The photo of the completed form is attached by the server.
import type { Inquiry } from './inquiry';
import { eventName, squadLabel } from './sheet';

export const FROM_NAME = 'UCG Nationals Inquiries';
export const FROM_ADDRESS = 'info@unitedclubgymnastics.org';

export type EmailInquiry = Pick<Inquiry, 'number' | 'discipline' | 'athlete' | 'club' | 'sessionTitle' | 'event' | 'squad' | 'categories' | 'outcome' | 'oldScore' | 'newScore' | 'resultNote'>;

export interface ResultEmail { subject: string; text: string; html: string }

/** `Score changed from 12.780 to 12.880.` / `No change to the score.` */
export function resultLine(i: Pick<Inquiry, 'outcome' | 'oldScore' | 'newScore'>): string {
  if (i.outcome === 'nochange') return 'No change to the score.';
  if (i.oldScore && i.newScore) return `Score changed from ${i.oldScore} to ${i.newScore}.`;
  if (i.newScore) return `Score changed to ${i.newScore}.`;
  return 'Score changed.';
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The attachment's file name: `Inquiry 0142 - completed form.jpg`. */
export const attachmentName = (number: string) => `Inquiry ${number} - completed form.jpg`;

export function buildResultEmail(meetName: string, i: EmailInquiry, opts: { attached: boolean } = { attached: true }): ResultEmail {
  const meet = meetName.trim() || 'UCG Nationals';
  const event = `${eventName(i.discipline, i.event)} · ${squadLabel(i.event, i.squad)}`;
  // The result comes first, in a box with the judges' notes; the inquiry's details follow.
  const rows: [string, string][] = [
    ['Inquiry', i.number],
    ['Athlete', i.club ? `${i.athlete} (${i.club})` : i.athlete],
    ['Session', i.sessionTitle],
    ['Event', event],
    ...(i.categories.length ? [['Inquiring about', i.categories.join(', ')] as [string, string]] : []),
  ];
  const result = resultLine(i);
  const note = i.resultNote.trim();
  const intro = `The judges have reviewed the score inquiry handed in at ${meet}, and you can find the result below.`;
  const closing = opts.attached ? 'A photo of the completed inquiry form is attached.' : '';
  const subject = `${meet}: result of score inquiry ${i.number} (${i.athlete}, ${eventName(i.discipline, i.event)})`;

  const text = [
    'Hello,',
    '',
    intro,
    '',
    '========================================',
    `RESULT: ${result}`,
    ...(note ? ['', "Judges' notes:", note] : []),
    '========================================',
    '',
    'Inquiry details',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    ...(closing ? [closing, ''] : []),
    'Questions? Reply to this email.',
    '',
    FROM_NAME,
    meet,
  ].join('\n');

  const cell = 'padding:4px 14px 4px 0;vertical-align:top;';
  const html = `<!DOCTYPE html><html><body style="margin:0;padding:20px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.45;color:#1b2430;">
<p>Hello,</p>
<p>${esc(intro)}</p>
<table role="presentation" width="100%" style="border-collapse:collapse;margin:0 0 20px;max-width:600px;">
<tr><td style="border:2px solid #1b2430;border-left:8px solid #1b2430;background:#eef3f7;padding:14px 18px;">
<div style="font-size:12px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;color:#1b2430;margin:0 0 4px;">Result</div>
<div style="font-size:21px;font-weight:bold;line-height:1.3;color:#1b2430;">${esc(result)}</div>
${note ? `<div style="margin:12px 0 2px;font-weight:bold;">Judges’ notes</div>\n<div style="white-space:pre-wrap;">${esc(note)}</div>` : ''}
</td></tr>
</table>
<p style="margin:0 0 4px;font-weight:bold;">Inquiry details</p>
<table role="presentation" style="border-collapse:collapse;margin:0 0 14px;">
${rows.map(([k, v]) => `<tr><td style="${cell}color:#555;">${esc(k)}</td><td style="${cell}">${esc(v)}</td></tr>`).join('\n')}
</table>
${closing ? `<p>${closing}</p>` : ''}
<p>Questions? Reply to this email.</p>
<p>${FROM_NAME}<br>${esc(meet)}</p>
</body></html>`;

  return { subject, text, html };
}
