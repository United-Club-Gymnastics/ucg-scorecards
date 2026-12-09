// Cloud Function (project ucg-lineups, us-central1 next to the nam5 database): emails an inquiry's result to whoever handed it
// in, once scoring closes it (Julia, 2026-12-08). Sent through Gmail SMTP by GMAIL_SMTP_USER, whose verified "Send mail as"
// alias is info@unitedclubgymnastics.org (same set-up as gymact-waiver), as "UCG Nationals Inquiries", with the newest photo
// of the completed form attached. On the emulators (or EMAIL_MODE=log) nothing is sent: the message is only logged.
//
// Each request (emailRequestedAt) is answered once: meets/{m}/inquiryMail/{number}-{millis} is created before sending, so a
// repeated trigger skips it. The outcome goes back on the inquiry (emailStatus, emailStatusFor, emailError) for staff to see.
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import { logger } from 'firebase-functions';
import nodemailer from 'nodemailer';
import { formPhotoFolder, parseInquiry } from '../../src/lib/inquiry';
import { attachmentName, buildResultEmail, FROM_ADDRESS, FROM_NAME } from '../../src/lib/inquiry-email';
import { emailRequest, failureText } from './decide';

// The site's bucket (src/lib/firebase.ts), named so the emulators and the live project agree.
initializeApp({ storageBucket: 'ucg-lineups.firebasestorage.app' });

const gmailAppPassword = defineSecret('GMAIL_APP_PASSWORD');
const gmailSmtpUser = defineString('GMAIL_SMTP_USER');

const logOnly = () => process.env.EMAIL_MODE === 'log' || (process.env.FUNCTIONS_EMULATOR === 'true' && process.env.EMAIL_MODE !== 'gmail');

let transport: nodemailer.Transporter | null = null;
const smtp = () => (transport ??= nodemailer.createTransport({
  host: 'smtp.gmail.com', port: 465, secure: true,
  auth: { user: gmailSmtpUser.value(), pass: gmailAppPassword.value() },
  connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
}));

/** The newest photo of the completed form (`final-<time>-<6>.jpg`; names sort by time), or null. */
async function finalPhoto(meetId: string, number: string): Promise<Buffer | null> {
  const [files] = await getStorage().bucket().getFiles({ prefix: `${formPhotoFolder(meetId, number)}/final-` });
  const newest = files.filter((f) => f.name.endsWith('.jpg')).sort((a, b) => b.name.localeCompare(a.name))[0];
  return newest ? (await newest.download())[0] : null;
}

async function meetName(meetId: string): Promise<string> {
  const db = getFirestore();
  const s = await db.doc(`meets/${meetId}/settings/meet`).get();
  if (typeof s.get('meetName') === 'string' && s.get('meetName')) return s.get('meetName');
  const m = await db.doc(`meets/${meetId}`).get();
  return typeof m.get('name') === 'string' ? m.get('name') : '';
}

export const emailInquiryResult = onDocumentWritten(
  { document: 'meets/{meetId}/inquiries/{number}', region: 'us-central1', secrets: [gmailAppPassword], timeoutSeconds: 120, memory: '512MiB' },
  async (event) => {
    const req = emailRequest(event.data?.before.data(), event.data?.after.data());
    if (!req) return;
    const { meetId, number } = event.params;
    const db = getFirestore();
    const inquiryRef = db.doc(`meets/${meetId}/inquiries/${number}`);
    const mailRef = db.doc(`meets/${meetId}/inquiryMail/${number}-${req.requestedAt}`);
    try {
      await mailRef.create({ number, to: req.to, requestedAt: Timestamp.fromMillis(req.requestedAt), status: 'sending', at: FieldValue.serverTimestamp() });
    } catch {
      return; // already answered (a repeated trigger)
    }

    let status: 'sent' | 'failed' = 'sent';
    let error = '';
    try {
      const inq = parseInquiry(number, event.data!.after.data());
      const [name, photo] = await Promise.all([meetName(meetId), finalPhoto(meetId, number)]);
      const email = buildResultEmail(name, inq, { attached: !!photo });
      const attachments = photo ? [{ filename: attachmentName(number), content: photo, contentType: 'image/jpeg' }] : [];
      if (logOnly()) {
        logger.info('Result email (log only, not sent)', { to: req.to, subject: email.subject, attachment: photo ? `${attachmentName(number)} (${photo.length} bytes)` : 'none' });
        await mailRef.update({ subject: email.subject, text: email.text, attachmentBytes: photo?.length ?? 0, logOnly: true });
      } else {
        const info = await smtp().sendMail({
          from: { name: FROM_NAME, address: FROM_ADDRESS }, replyTo: FROM_ADDRESS, to: req.to,
          subject: email.subject, text: email.text, html: email.html, attachments,
        });
        await mailRef.update({ subject: email.subject, messageId: String(info.messageId ?? '') });
      }
    } catch (err) {
      status = 'failed';
      error = failureText(err);
      logger.error('Result email failed', { meetId, number, to: req.to, err: String((err as Error)?.message ?? err) });
    }

    await mailRef.update({ status, error, doneAt: FieldValue.serverTimestamp() });
    // Report back only if this is still the latest request (a newer "Send again" reports for itself).
    await db.runTransaction(async (t) => {
      const now = await t.get(inquiryRef);
      const current = now.get('emailRequestedAt') as Timestamp | undefined;
      if (!now.exists || current?.toMillis() !== req.requestedAt) return;
      t.update(inquiryRef, { emailStatus: status, emailStatusFor: current, emailError: error, updatedAt: FieldValue.serverTimestamp() });
    });
  },
);
