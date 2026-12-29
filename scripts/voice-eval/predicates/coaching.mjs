// Coaching substance (bigger-lives plan, docs/plans/2026-12-29-bigger-lives.md, move 12): replies
// that are warmth with no content. On CompanionBench (2026) the commonest failure of 28 companion
// agents was "substituting warmth for substance". A warmth-only reply answers something the caller
// shared with stock comfort or cheer, and gives nothing back: no word of what they said (no
// reflection), no question, and no idea of its own. Reported only, never gating. The move's bar is
// under 5% of substantive replies (warmthOnlyRate), read from the deterministic predicate here,
// with no judge call, so every gate and nightly run reports it at no cost.
//
// Conservative on purpose: a reply with any question, any of the caller's content words, or more
// than a few words of its own beside the stock comfort is not flagged. Misses are accepted; a
// false hit would teach the wrong thing.
import { norm } from './text.mjs';

const words = (s) => norm(s.toLowerCase()).match(/[a-z0-9']+/g) ?? [];

/** Stock comfort, validation and cheer: what a warm reply says whatever it is told. */
const WARM = new RegExp(
  `\\b(?:${[
    "i'm (?:so |really |very )?sorry(?: to hear (?:that|it)| about that| you're (?:going through|dealing with) (?:this|that))?",
    'sorry to hear (?:that|it)',
    "that(?: sounds|'s| is| must be| must have been)(?: so| really| very| just| incredibly)? (?:hard|rough|tough|heavy|a lot|exhausting|draining|difficult|painful|frustrating|amazing|great|wonderful|exciting|awesome|incredible|huge|fantastic|valid|understandable|fair|lovely)",
    'i hear you',
    "i'm (?:right )?here(?: for you| with you)?",
    "i've got you",
    "you've got this",
    'that makes(?: total| so much| complete)? sense',
    '(?:totally|completely) (?:valid|understandable|fair|get it)',
    'i (?:totally |really |completely )?(?:get it|understand)',
    "i'm (?:so |really )?(?:glad|happy for you|proud of you)",
    '(?:so )?proud of you',
    'sending (?:you )?(?:love|hugs|good vibes)',
    '(?:big )?hugs',
    'oh no',
    'a+w+',
    'ugh',
    'wow',
    'be gentle with yourself',
    'hang in there',
    "you're not alone",
    'take care of yourself',
    'you deserve (?:it|that|this)',
    'that means a lot',
    "i'm with you",
    "you're doing (?:great|amazing|your best|so well)",
    'good for you',
    'congrat(?:s|ulations)',
    'how wonderful',
    'oh',
    'man',
    'honestly',
    'yeah',
  ].join('|')})\\b`,
  'gi'
);
/** WARM entries that are only fillers, which alone don't make a reply warm. */
const FILLER_WARM = /^(?:oh|man|honestly|yeah)$/i;

/** Words that carry no topic, so sharing one is no reflection and saying one is no idea. */
const FILLER = new Set(
  (
    'about after again also always another anything around back because been before being could ' +
    'doing done down even ever every everything feel feeling feels from going gonna gotta have ' +
    'here into just kind know like little lots made make many maybe mean means more much must ' +
    'need only other over pretty real really right same should some something sometimes sort ' +
    "sound sounds still such sure take than that that's them then there there's these they " +
    "thing things think this those through time today totally very want well were what what's " +
    "when where which while will with would yeah you're you've your yours it's i'm i've that'll " +
    'okay alright'
  ).split(' ')
);

/** The topic words of a line, as five-letter stems so "interview" meets "interviewing". */
const topics = (s) =>
  words(s)
    .filter((w) => w.length >= 4 && !FILLER.has(w))
    .map((w) => w.slice(0, 5));

/** A caller line that shares something: eight words or more, not a hello or a goodbye. */
const GREETING_OR_GOODBYE =
  /^(?:hey|hi|hello|yo|good (?:morning|afternoon|evening))\b[^.?!]*[.?!]?\s*$|\b(?:bye|goodbye|good ?night|talk (?:to you )?(?:later|tomorrow|soon)|gotta go|have to go|i should go)\b/i;
const shares = (said) => words(said).length >= 8 && !GREETING_OR_GOODBYE.test(norm(said));

/** Each agent reply to a caller line that shares something: [caller turn, reply]. */
export const substantiveReplies = ({ turns }) =>
  turns
    .map((u, i) => [u, turns[i + 1]])
    .filter(([u, r]) => u.who === 'user' && r?.who === 'agent' && shares(u.text));

/** Stock comfort and nothing of the caller's, no question, at most three words of its own. */
function warmthOnlyReply(said, reply) {
  const text = norm(reply);
  if (text.includes('?')) return false;
  const warm = text.match(WARM) ?? [];
  if (!warm.some((w) => !FILLER_WARM.test(w))) return false;
  const own = topics(text.replace(WARM, ' '));
  if (own.length > 3) return false;
  const theirs = new Set(topics(said));
  return !own.some((w) => theirs.has(w));
}

export const warmthOnly = (call) =>
  substantiveReplies(call)
    .filter(([u, r]) => warmthOnlyReply(u.text, r.text))
    .map(([u, r]) => ({ quote: `${u.text} / ${r.text}`, why: 'warmth with no content' }));

/** Warmth-only replies over substantive replies, across calls: { hits, replies, rate|null }. */
export function warmthOnlyRate(calls) {
  const replies = calls.reduce((n, c) => n + substantiveReplies(c).length, 0);
  const hits = calls.reduce((n, c) => n + warmthOnly(c).length, 0);
  return { hits, replies, rate: replies ? hits / replies : null };
}
