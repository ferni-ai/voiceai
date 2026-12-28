/**
 * Waitlist email transport wrapper, admin notifications, and approval result page.
 */

import { createLogger } from '../utils/safe-logger.js';
import { BRAND_TEXT_PRIMARY, getPersonaColor } from '../config/brand-colors.js';
import type { OutgoingEmail } from '../types/email-sender.js';
import { getAppEmailTransportInfo, sendGatedAppEmail } from '../services/gated-outbound.js';
import { buildApprovalUrl } from './waitlist-approval-token.js';
import { waitlistEmailAllowed, type WaitlistEmailBucket } from './waitlist-email-quota.js';

const log = createLogger({ module: 'waitlist-routes' });

const ADMIN_NOTIFICATION_EMAILS: string[] = (
  process.env.WAITLIST_ADMIN_EMAIL || 'noreply@ferni.ai,admin@ferni.ai'
)
  .split(',')
  .map((e) => e.trim())
  .filter(Boolean);

export function waitlistMailReady(what: string): boolean {
  const ready = getAppEmailTransportInfo().configured;
  if (!ready) log.debug({ what }, 'Email not configured, skipping');
  return ready;
}

export async function sendWaitlistMail(
  ensureFirebaseInitialized: () => void,
  what: string,
  bucket: WaitlistEmailBucket,
  email: OutgoingEmail
): Promise<boolean> {
  ensureFirebaseInitialized();
  const { getAdminFirestore } = await import('../utils/firebase-admin-app.js');
  const recipients = Array.isArray(email.to) ? email.to.length : 1;
  if (!(await waitlistEmailAllowed(getAdminFirestore, what, bucket, recipients))) return false;
  const res = await sendGatedAppEmail(email);
  if (res.ok) log.info({ what, provider: res.provider }, 'Waitlist email sent');
  else
    log.warn(
      { what, provider: res.provider, status: res.status, error: res.error },
      'Waitlist email failed'
    );
  return res.ok;
}

export async function notifyAdminOfSignup(
  ensureFirebaseInitialized: () => void,
  email: string,
  source: string,
  phone?: string
): Promise<void> {
  if (!waitlistMailReady('admin notification')) return;

  const approveUrl = buildApprovalUrl(email);
  const subject = phone
    ? `🌿 New Waitlist Signup (with phone!): ${email}`
    : `🌿 New Waitlist Signup: ${email}`;
  const timestamp = new Date().toLocaleString('en-US', { timeZone: 'America/Denver' });

  const phoneSection = phone
    ? `<div class="detail">
        <span class="label">Phone:</span>
        <span class="value">${phone}</span>
        <span class="phone-note">📞 Ferni can personally call to welcome them!</span>
      </div>`
    : '';
  const phoneText = phone ? `Phone: ${phone} (Ferni can personally call!)` : '';

  const html = `
<!DOCTYPE html>
<html>
<head>
  <style>
    body { font-family: -apple-system, system-ui, sans-serif; line-height: 1.6; color: ${BRAND_TEXT_PRIMARY}; }
    .container { max-width: 500px; margin: 20px auto; padding: 20px; }
    .card { background: #fff; border: 1px solid #e8e2da; border-radius: 12px; padding: 24px; }
    h1 { font-size: 20px; color: ${getPersonaColor('ferni')}; margin: 0 0 16px; }
    .detail { margin: 8px 0; }
    .label { color: #756a5e; font-size: 13px; }
    .value { font-weight: 600; color: ${BRAND_TEXT_PRIMARY}; }
    .phone-note { display: block; font-size: 12px; color: ${getPersonaColor('ferni')}; margin-top: 4px; }
    .actions { margin-top: 24px; padding-top: 16px; border-top: 1px solid #e8e2da; }
    .btn { display: inline-block; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-size: 14px; font-weight: 600; margin-right: 8px; margin-bottom: 8px; }
    .btn-approve { background: ${getPersonaColor('ferni')}; color: #fff !important; }
    .btn-secondary { background: #5c544a; color: #fff !important; }
    .approve-note { font-size: 12px; color: #756a5e; margin-top: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="card">
      <h1>🌿 New Waitlist Signup!</h1>
      <div class="detail"><span class="label">Email:</span> <span class="value">${email}</span></div>
      ${phoneSection}
      <div class="detail"><span class="label">Source:</span> <span class="value">${source}</span></div>
      <div class="detail"><span class="label">Time:</span> <span class="value">${timestamp}</span></div>
      <div class="actions">
        <a href="${approveUrl}" class="btn btn-approve">✅ Approve & Grant Access</a>
        <a href="https://ferni.ai/admin/waitlist/" class="btn btn-secondary">View Waitlist</a>
        <p class="approve-note">One-click approval grants full app access${phone ? ' and triggers a welcome call from Ferni' : ''}. Link expires in 24 hours.</p>
      </div>
    </div>
  </div>
</body>
</html>`;

  const text = `New Waitlist Signup!

Email: ${email}
${phoneText}
Source: ${source}
Time: ${timestamp}

APPROVE NOW: ${approveUrl}

View waitlist: https://ferni.ai/admin/waitlist/`;

  await sendWaitlistMail(ensureFirebaseInitialized, 'admin notification', 'signupNotice', {
    to: ADMIN_NOTIFICATION_EMAILS,
    fromName: 'Ferni Waitlist',
    subject,
    text,
    html,
    kind: 'transactional',
  });
}

export async function notifyAdminOfWelcomeCall(
  ensureFirebaseInitialized: () => void,
  email: string,
  phone: string,
  callSid: string,
  usedCartesiaVoice: boolean
): Promise<void> {
  if (!waitlistMailReady('welcome call notice')) return;

  const voiceType = usedCartesiaVoice ? "Ferni's real voice (Cartesia)" : 'Twilio fallback voice';
  const html = `
<!DOCTYPE html>
<html>
<head>
  <style>
    body { font-family: -apple-system, system-ui, sans-serif; line-height: 1.6; color: ${BRAND_TEXT_PRIMARY}; }
    .container { max-width: 500px; margin: 20px auto; padding: 20px; }
    .card { background: #f0f8f0; border: 2px solid ${getPersonaColor('ferni')}; border-radius: 12px; padding: 24px; }
    h1 { font-size: 18px; color: ${getPersonaColor('ferni')}; margin: 0 0 16px; }
    .detail { margin: 8px 0; }
    .label { color: #756a5e; font-size: 13px; }
    .value { font-weight: 600; color: ${BRAND_TEXT_PRIMARY}; }
    .success { color: ${getPersonaColor('ferni')}; font-size: 14px; margin-top: 16px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="card">
      <h1>📞 ✅ Ferni Welcome Call SENT!</h1>
      <p class="success">Ferni just called to personally welcome this new user!</p>
      <div class="detail"><span class="label">Email:</span> <span class="value">${email}</span></div>
      <div class="detail"><span class="label">Phone:</span> <span class="value">${phone}</span></div>
      <div class="detail"><span class="label">Voice:</span> <span class="value">${voiceType}</span></div>
      <div class="detail"><span class="label">Call SID:</span> <span class="value">${callSid}</span></div>
    </div>
  </div>
</body>
</html>`;

  await sendWaitlistMail(ensureFirebaseInitialized, 'welcome call notice', 'adminNotice', {
    to: ADMIN_NOTIFICATION_EMAILS,
    fromName: 'Ferni',
    subject: `📞 ✅ Welcome Call Made: ${email}`,
    html,
    kind: 'transactional',
  });
}

export async function notifyAdminOfWelcomeCallFailure(
  ensureFirebaseInitialized: () => void,
  email: string,
  phone: string,
  error: string
): Promise<void> {
  if (!waitlistMailReady('welcome call failure notice')) return;

  const html = `
<!DOCTYPE html>
<html>
<head>
  <style>
    body { font-family: -apple-system, system-ui, sans-serif; line-height: 1.6; color: ${BRAND_TEXT_PRIMARY}; }
    .container { max-width: 500px; margin: 20px auto; padding: 20px; }
    .card { background: #fff8f0; border: 2px solid #dc3545; border-radius: 12px; padding: 24px; }
    h1 { font-size: 18px; color: #dc3545; margin: 0 0 16px; }
    .detail { margin: 8px 0; }
    .label { color: #756a5e; font-size: 13px; }
    .value { font-weight: 600; color: ${BRAND_TEXT_PRIMARY}; }
    .error { color: #dc3545; font-size: 13px; margin-top: 12px; padding: 8px; background: #ffeef0; border-radius: 6px; }
    .fallback { margin-top: 16px; padding: 12px; background: #f8f8f8; border-radius: 8px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="card">
      <h1>📞 ⚠️ Welcome Call Failed</h1>
      <p>The automated welcome call couldn't be completed. User still has app access.</p>
      <div class="detail"><span class="label">Email:</span> <span class="value">${email}</span></div>
      <div class="detail"><span class="label">Phone:</span> <span class="value">${phone}</span></div>
      <div class="error">Error: ${error}</div>
      <div class="fallback">
        <strong>Manual options:</strong><br>
        • Call them at <a href="tel:${phone}">${phone}</a><br>
        • Send a manual welcome email
      </div>
    </div>
  </div>
</body>
</html>`;

  await sendWaitlistMail(ensureFirebaseInitialized, 'welcome call failure notice', 'adminNotice', {
    to: ADMIN_NOTIFICATION_EMAILS,
    fromName: 'Ferni',
    subject: `⚠️ Welcome Call Failed: ${email}`,
    html,
    kind: 'transactional',
  });
}

export function generateApprovalResultPage(
  success: boolean,
  message: string,
  subMessage?: string
): string {
  const icon = success
    ? `<svg viewBox="0 0 24 24" width="64" height="64" fill="none" stroke="${getPersonaColor('ferni')}" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="8 12 11 15 16 9"/></svg>`
    : `<svg viewBox="0 0 24 24" width="64" height="64" fill="none" stroke="#dc3545" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`;

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${success ? 'Approved!' : 'Error'} - Ferni Waitlist</title>
  <style>
    body { font-family: -apple-system, system-ui, sans-serif; background: #FFFDFB; color: ${BRAND_TEXT_PRIMARY}; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { background: #fff; border: 1px solid #e8e2da; border-radius: 16px; padding: 40px; text-align: center; max-width: 400px; box-shadow: 0 4px 24px rgba(0,0,0,0.08); }
    .icon { margin-bottom: 20px; }
    h1 { font-size: 24px; margin: 0 0 12px; color: ${success ? getPersonaColor('ferni') : '#dc3545'}; }
    p { color: #756a5e; margin: 8px 0; }
    .sub { font-size: 14px; }
    .btn { display: inline-block; background: ${getPersonaColor('ferni')}; color: #fff; text-decoration: none; padding: 12px 24px; border-radius: 8px; margin-top: 20px; font-weight: 500; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">${icon}</div>
    <h1>${success ? 'Approved!' : 'Oops!'}</h1>
    <p>${message}</p>
    ${subMessage ? `<p class="sub">${subMessage}</p>` : ''}
    <a href="https://ferni.ai/admin/waitlist/" class="btn">Back to Waitlist</a>
  </div>
</body>
</html>`;
}
