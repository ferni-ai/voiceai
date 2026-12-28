/**
 * Waitlist user welcome and newsletter welcome email builders & senders.
 */

import { BRAND_ACCENT, BRAND_TEXT_PRIMARY, getPersonaColor } from '../config/brand-colors.js';
import { unsubscribeMailbox } from '../services/communication-service.js';
import type { WaitlistEmailBucket } from './waitlist-email-quota.js';
import { sendWaitlistMail, waitlistMailReady } from './waitlist-mailer.js';

const GENERIC_PREFIXES = [
  'info',
  'contact',
  'hello',
  'admin',
  'support',
  'sales',
  'marketing',
  'team',
  'noreply',
  'no-reply',
  'notifications',
  'newsletter',
  'test',
];

const FEATURED_POSTS = [
  {
    title: 'Why Voice-First AI Changes Everything',
    url: '/blog/why-voice-first/',
    excerpt: "There's something different about talking to AI instead of typing.",
  },
  {
    title: 'How Ferni Remembers You',
    url: '/blog/how-ferni-remembers-you/',
    excerpt: 'Building memory systems that make AI feel like it truly knows you.',
  },
  {
    title: 'The Loneliness Gap',
    url: '/blog/the-loneliness-gap/',
    excerpt: "Why we're building AI that makes you feel less alone, not more.",
  },
  {
    title: 'Giving AI a Personality',
    url: '/blog/giving-ai-a-personality/',
    excerpt: 'The design decisions behind making AI companions feel real.',
  },
];

const PERSONAL_SIGNOFFS = [
  { name: 'Ferni', role: null },
  { name: 'The Ferni Team', role: null },
  { name: 'Your friends at Ferni', role: null },
  { name: 'The Ferni Team', role: null },
];

function extractNameFromEmail(email: string): string | null {
  const localPart = email.split('@')[0]?.toLowerCase() || '';
  if (GENERIC_PREFIXES.some((prefix) => localPart.startsWith(prefix))) return null;

  const firstName = localPart.split(/[._-]/)[0];
  if (!firstName || firstName.length < 2 || /^\d+$/.test(firstName)) return null;
  return firstName.charAt(0).toUpperCase() + firstName.slice(1);
}

function getTimeBasedGreeting(): string {
  const adjustedHour = (new Date().getUTCHours() - 6 + 24) % 24;
  if (adjustedHour >= 5 && adjustedHour < 12) return 'Good morning';
  if (adjustedHour >= 12 && adjustedHour < 17) return 'Good afternoon';
  return 'Good evening';
}

function getFeaturedPost(): (typeof FEATURED_POSTS)[0] {
  const dayOfYear = Math.floor(Date.now() / (1000 * 60 * 60 * 24));
  return FEATURED_POSTS[dayOfYear % FEATURED_POSTS.length];
}

function getPersonalSignoff(): { name: string; role: string | null } {
  return PERSONAL_SIGNOFFS[Math.floor(Math.random() * PERSONAL_SIGNOFFS.length)];
}

export async function sendWelcomeEmail(
  ensureFirebaseInitialized: () => void,
  email: string,
  bucket: WaitlistEmailBucket
): Promise<void> {
  if (!waitlistMailReady('welcome email')) return;

  const appUrl = 'https://app.ferni.ai';
  const html = `
<!DOCTYPE html>
<html>
<head>
  <style>
    body { font-family: -apple-system, system-ui, sans-serif; line-height: 1.8; color: ${BRAND_TEXT_PRIMARY}; background: #FFFDFB; }
    .container { max-width: 500px; margin: 40px auto; padding: 20px; }
    .card { background: #fff; border: 1px solid #e8e2da; border-radius: 16px; padding: 32px; }
    .avatar { width: 64px; height: 64px; background: linear-gradient(145deg, ${getPersonaColor('ferni')}, ${BRAND_ACCENT}); border-radius: 50%; margin: 0 auto 24px; display: flex; align-items: center; justify-content: center; }
    .avatar svg { width: 48px; height: 48px; }
    h1 { font-size: 24px; color: ${BRAND_TEXT_PRIMARY}; margin: 0 0 8px; text-align: center; }
    .subtitle { color: #756a5e; text-align: center; margin-bottom: 24px; }
    p { color: #4a4540; margin: 16px 0; }
    .cta { display: block; background: ${getPersonaColor('ferni')}; color: #fff !important; text-decoration: none; padding: 14px 28px; border-radius: 10px; font-size: 16px; font-weight: 600; text-align: center; margin: 24px 0; }
    .footer { font-size: 13px; color: #9a9590; text-align: center; margin-top: 24px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="card">
      <div class="avatar">
        <svg viewBox="0 0 100 100"><ellipse cx="36" cy="50" rx="10" ry="12" fill="white"/><circle cx="33" cy="45" r="2.5" fill="white" opacity="0.9"/><ellipse cx="64" cy="50" rx="10" ry="12" fill="white"/><circle cx="61" cy="45" r="2.5" fill="white" opacity="0.9"/></svg>
      </div>
      <h1>You're in! 🌿</h1>
      <p class="subtitle">Welcome to Ferni</p>
      <p>Hey there,</p>
      <p>I'm so glad you're here. I've been looking forward to meeting you.</p>
      <p>Ferni is a place where you can talk through anything—big decisions, daily frustrations, or just the feeling of being stuck. I'm not here to fix you (you're not broken). I'm here to help you think out loud, see patterns you might miss, and remind you of your own wisdom.</p>
      <p>Ready to start a conversation?</p>
      <a href="${appUrl}" class="cta">Open Ferni</a>
      <p class="footer">Just hit reply if you need anything. I'm here. 🌱</p>
    </div>
  </div>
</body>
</html>`;

  const text = `You're in! 🌿

Welcome to Ferni.

Hey there,

I'm so glad you're here. I've been looking forward to meeting you.

Ferni is a place where you can talk through anything—big decisions, daily frustrations, or just the feeling of being stuck. I'm not here to fix you (you're not broken). I'm here to help you think out loud, see patterns you might miss, and remind you of your own wisdom.

Ready to start a conversation?

Open Ferni: ${appUrl}

Just reply if you need anything. I'm here. 🌱`;

  await sendWaitlistMail(ensureFirebaseInitialized, 'welcome email', bucket, {
    to: email,
    fromName: 'Ferni',
    subject: "You're in! Welcome to Ferni 🌿",
    text,
    html,
    kind: 'transactional',
  });
}

export async function sendNewsletterWelcomeEmail(
  ensureFirebaseInitialized: () => void,
  email: string
): Promise<void> {
  if (!waitlistMailReady('newsletter welcome')) return;

  const firstName = extractNameFromEmail(email);
  const greeting = getTimeBasedGreeting();
  const featuredPost = getFeaturedPost();
  const signoff = getPersonalSignoff();

  const personalGreeting = firstName ? `${greeting}, ${firstName}!` : `${greeting}!`;
  const headline = firstName ? `Welcome, ${firstName}.` : `You're in.`;

  const html = `
<!DOCTYPE html>
<html>
<head>
  <style>
    body { font-family: -apple-system, system-ui, sans-serif; line-height: 1.8; color: ${BRAND_TEXT_PRIMARY}; background: #F5F1E8; }
    .container { max-width: 560px; margin: 40px auto; padding: 20px; }
    .card { background: #ffffff; border-radius: 16px; padding: 48px; box-shadow: 0 4px 24px rgba(74, 103, 65, 0.08); }
    .logo { text-align: center; margin-bottom: 32px; }
    .logo svg { width: 64px; height: 64px; }
    h1 { font-size: 28px; color: ${BRAND_TEXT_PRIMARY}; margin: 0 0 8px; text-align: center; font-weight: 600; }
    .subtitle { color: #6B5C4D; text-align: center; margin-bottom: 32px; font-size: 16px; }
    p { color: #4a4540; margin: 16px 0; }
    .what-to-expect { background: rgba(74, 103, 65, 0.05); border-radius: 12px; padding: 24px; margin: 24px 0; }
    .what-to-expect h3 { color: ${getPersonaColor('ferni')}; margin: 0 0 12px; font-size: 16px; font-weight: 600; }
    .what-to-expect ul { margin: 0; padding-left: 20px; color: #4a4540; }
    .what-to-expect li { margin: 8px 0; }
    .cta { display: block; background: ${BRAND_ACCENT}; color: #fff !important; text-decoration: none; padding: 14px 28px; border-radius: 12px; font-size: 16px; font-weight: 500; text-align: center; margin: 24px 0; }
    .cta:hover { background: ${getPersonaColor('ferni')}; }
    .featured { background: #fff; border: 1px solid #E5DFD6; border-radius: 12px; padding: 20px; margin: 24px 0; }
    .featured-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: #9A8B7A; margin-bottom: 8px; }
    .featured-title { font-size: 18px; font-weight: 600; color: ${BRAND_TEXT_PRIMARY}; margin: 0 0 8px; }
    .featured-title a { color: ${BRAND_TEXT_PRIMARY}; text-decoration: none; }
    .featured-title a:hover { color: ${getPersonaColor('ferni')}; }
    .featured-excerpt { color: #6B5C4D; font-size: 14px; margin: 0; }
    .signoff { margin-top: 24px; }
    .signoff-name { font-weight: 500; color: ${BRAND_TEXT_PRIMARY}; }
    .signoff-role { font-size: 13px; color: #9A8B7A; }
    .footer { font-size: 13px; color: #9A8B7A; text-align: center; margin-top: 24px; border-top: 1px solid #E5DFD6; padding-top: 24px; }
    .footer a { color: ${getPersonaColor('ferni')}; text-decoration: none; }
  </style>
</head>
<body>
  <div class="container">
    <div class="card">
      <div class="logo">
        <svg viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="45" fill="${getPersonaColor('ferni')}"/>
          <ellipse cx="36" cy="50" rx="10" ry="12" fill="white"/>
          <circle cx="33" cy="45" r="2.5" fill="white" opacity="0.9"/>
          <ellipse cx="64" cy="50" rx="10" ry="12" fill="white"/>
          <circle cx="61" cy="45" r="2.5" fill="white" opacity="0.9"/>
        </svg>
      </div>
      <h1>${headline}</h1>
      <p class="subtitle">${personalGreeting} Thanks for joining our community.</p>
      <div class="what-to-expect">
        <h3>What you'll get:</h3>
        <ul>
          <li>New blog posts about AI coaching, personal growth, and building Ferni</li>
          <li>Product updates when we ship something meaningful</li>
          <li>Occasionally, something we think you'll find genuinely useful</li>
        </ul>
      </div>
      <div class="featured">
        <div class="featured-label">Start here</div>
        <h4 class="featured-title"><a href="https://ferni.ai${featuredPost.url}">${featuredPost.title}</a></h4>
        <p class="featured-excerpt">${featuredPost.excerpt}</p>
      </div>
      <p>We respect your inbox. No spam, no daily newsletters, no stuff that wastes your time.</p>
      <p>If you ever want to chat, just reply to any email. We read everything.</p>
      <a href="https://ferni.ai/blog/" class="cta">Explore the Blog</a>
      <div class="signoff">
        <span class="signoff-name">${signoff.name}</span>${signoff.role ? `<br><span class="signoff-role">${signoff.role}</span>` : ''}
      </div>
      <p class="footer"><a href="https://ferni.ai">ferni.ai</a> · Building AI that feels human</p>
    </div>
  </div>
</body>
</html>`;

  const text = `${headline}

${personalGreeting} Thanks for joining our community.

What you'll get:
- New blog posts about AI coaching, personal growth, and building Ferni
- Product updates when we ship something meaningful
- Occasionally, something we think you'll find genuinely useful

START HERE: ${featuredPost.title}
${featuredPost.excerpt}
https://ferni.ai${featuredPost.url}

We respect your inbox. No spam, no daily newsletters, no stuff that wastes your time.

If you ever want to chat, just reply to any email. We read everything.

Explore the blog: https://ferni.ai/blog/

${signoff.name}${signoff.role ? `\n${signoff.role}` : ''}
ferni.ai - Building AI that feels human`;

  const subject = firstName ? `Welcome to Ferni, ${firstName}` : 'Welcome to Ferni';

  await sendWaitlistMail(ensureFirebaseInitialized, 'newsletter welcome', 'public', {
    to: email,
    fromName: 'Ferni',
    subject,
    text,
    html,
    kind: 'bulk',
    unsubscribe: { mailto: unsubscribeMailbox() },
  });
}
