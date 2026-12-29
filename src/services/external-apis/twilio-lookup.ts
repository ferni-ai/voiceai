/**
 * Twilio Lookup: what kind of line a number is, for errands (only a landline or
 * VoIP line is ever called; services/errands/candidates.ts). Read-only and
 * billed per lookup; it sends nothing to anyone.
 *
 * @module services/external-apis/twilio-lookup
 */

import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'twilio-lookup' });

/** A number's line, as Twilio Lookup's line type intelligence reports it. */
export type LookedUpLine = 'landline' | 'mobile' | 'voip' | 'unknown';

const LOOKUP_URL = 'https://lookups.twilio.com/v2/PhoneNumbers';
const LOOKUP_TIMEOUT_MS = 5000;

const LINE_OF: Readonly<Record<string, LookedUpLine>> = {
  landline: 'landline',
  mobile: 'mobile',
  fixedVoip: 'voip',
  nonFixedVoip: 'voip',
};

/**
 * What kind of line an E.164 number is (Lookup v2, line_type_intelligence).
 * 'unknown' when Twilio isn't configured, the lookup fails or the type is
 * anything else (toll-free, pager): callers then treat it as a line they can't call.
 */
export async function lookupLineType(phone: string): Promise<LookedUpLine> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!sid || !token) return 'unknown';
  const url = `${LOOKUP_URL}/${encodeURIComponent(phone)}?Fields=line_type_intelligence`;
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}` },
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
    if (!res.ok) {
      log.warn({ status: res.status }, 'Twilio line type lookup refused');
      return 'unknown';
    }
    const body = (await res.json()) as { line_type_intelligence?: { type?: unknown } | null };
    const type = body.line_type_intelligence?.type;
    return (typeof type === 'string' && LINE_OF[type]) || 'unknown';
  } catch (error) {
    log.warn({ error: String(error) }, 'Twilio line type lookup failed');
    return 'unknown';
  }
}
