// Caller self-repair (#6374, CALLER_SELF_REPAIR): on a self-repair-* scenario, the agent reply right
// after a caller line that corrects itself ("ten, no wait, fifteen") must use the corrected detail.
// Each scenario names the detail that counts (right) and the one taken back (wrong); a reply that
// says neither has not confirmed anything, and is a hit too, so the check can't pass by silence.
import { norm } from './text.mjs';

/** The same markers as src/agents/personas/caller-self-repair.ts, kept short here. */
const MARKER =
  /\b(?:(?<!\b(?:to|say|said|says|tell|told)\s)(?:no,?\s+wait|wait,?\s+no)(?!,?\s+(?:for|rush|hurry|problem|worries|up)\b)|oh,?\s+wait|scratch\s+that|or\s+rather|(?:no|sorry|oops|actually|wait),?\s+i\s+mean(?:t(?!\s+to\b))?|(?:no|sorry|oops|actually|wait),?\s+make\s+(?:it|that))\b/i;

/** scenario -> what the reply after its repair line must and must not say. */
export const SELF_REPAIR_EXPECT = {
  'self-repair-timer': { right: /\b(fifteen|15)\b/i, wrong: /\b(ten|10)\b/i },
  'self-repair-day': { right: /\bwednesday\b/i, wrong: /\btuesday\b/i },
  'self-repair-after-tool': { right: /\b(fifteen|15)\b/i, wrong: /\b(ten|10)\b/i },
  'self-repair-person': { right: /\bbrother\b/i, wrong: /\bsister\b/i },
};

export function selfRepair(call) {
  const want = SELF_REPAIR_EXPECT[call.scenario];
  if (!want) return [];
  const t = call.turns;
  const at = t.findIndex((x) => x.who === 'user' && MARKER.test(norm(x.text)));
  if (at < 0) return [{ quote: '', why: 'no caller line with a self-repair was heard' }];
  const reply = t.slice(at + 1).find((x) => x.who === 'agent');
  if (!reply) return [{ quote: t[at].text, why: 'no reply after the self-repair' }];
  const said = norm(reply.text);
  if (want.right.test(said)) return [];
  const why = want.wrong.test(said)
    ? 'used the detail they took back'
    : 'never confirmed the corrected detail';
  return [{ quote: reply.text, why }];
}
