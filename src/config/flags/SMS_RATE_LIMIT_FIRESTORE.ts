import type { FlagSpec } from '../flag-spec.js';

// on: enforces durable Firestore-backed SMS reply rate limits surviving cold starts
// (services/outreach/sms-reply-store.ts, collection sms_rate_limits).
// off = legacy in-process rate-limit behavior.
export const SMS_RATE_LIMIT_FIRESTORE = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#1212',
  context: 'Durable Firestore SMS reply rate-limit store surviving cold starts',
} as const satisfies FlagSpec;
