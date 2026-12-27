/**
 * HANDOFF_OWN_WORDS (off by default): the outgoing persona hands the caller over in their
 * own words instead of one of three stock lines per pair (team-engagement/banter.ts).
 *
 * Dev nightly 2026-12-26, 71 calls: every handover was a stock line, three of them right
 * after the persona had already said who was coming (#6339). On, the director writes one
 * short line that names the teammate and, when the caller gave a reason, that reason in the
 * caller's words: "Here's Peter for that mortgage." It has to read well after an announcement
 * too: the reply that asked for the handoff can still be playing and is not in the history yet.
 *
 * A hard moment (family-table.ts heavyHandoff) keeps its fixed plain line and never waits on a
 * model. A late, refused or stock-sounding line falls back to "Here's Peter."
 *
 * @module agents/multi-agent/handoff-own-words
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { getPersonaPronouns } from '../../personas/index.js';
import { isHeavyMoment } from '../../speech/adaptive-ssml/index.js';
import { characterOf, directLine, type Actor } from '../../speech/direction/index.js';
import { teammateHeardAs } from '../../tools/handoff/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { crisisVerdictPending } from '../safety/crisis-gate-signal.js';
import { addedWords } from './arrival-grounding.js';
import { familyDeparture, heavyHandoff, plainHandoff } from './family-table.js';
import { personaFirstName, readConversation, type BriefTurn } from './handoff-brief.js';

const log = createLogger({ module: 'HandoffOwnWords' });

/** The caller waits on this line, so the writer gets less time than a greeting does. */
const OWN_WORDS_BUDGET_MS = 900;
const MAX_CHARS = 90;

const DIRECTION =
  'You are passing the call to {to} right now, like handing a friend the phone. Say {to} is here, in at most ten words. ' +
  'If they said what they want {to} for, name that one thing in their own words; if not, only say {to} is here. ' +
  'You may have just told them you were getting {to}, so do not say you will get, bring in or connect {to}. ' +
  'Use contractions. No praise of {to}, nothing about what {to} knows, feels or is ready for, no question, no goodbye.';

/** The switchboard and the brochure: what the stock lines were made of. */
const STOCK =
  /\?|\b(?:i(?:'ll|'m| will| am| can)|one (?:moment|sec(?:ond)?)|let me (?:get|bring|connect|grab)|bring(?:ing)? in|connect(?:ing)?|perfect|wonderful|great|amazing|the right (?:call|person)|expert|ready|knows?|assist|step(?:s|ping)? in|jump(?:s|ing)? in|you'll (?:like|love))\b/i;

/** Words a handover is made of: they claim nothing about the caller or the teammate. */
const HANDOVER = new Set(
  'he she take look looking work working through sort sorting plan planning over from about with'.split(
    ' '
  )
);

const HERE_THEY_ARE = /^(?:and |okay,? |all right,? )?here (?:he|she) is\b/i;

/** True when `words` name this teammate, misheard names included ("Naya" for Nayan). */
const teammateNamed = (words: string, personaId: string): boolean =>
  words.split(/[^A-Za-z']+/).some((w) => w !== '' && teammateHeardAs(w) === personaId);

const callerTurns = (turns: BriefTurn[]): string[] =>
  turns.flatMap((t) => (t.speaker === 'caller' ? t.text : []));

interface Outgoing {
  personaId: string;
  session: unknown;
}

interface Handover {
  targetPersonaId: string;
  userEmotion?: string;
  userName?: string;
}

interface OwnWordsOptions {
  env?: Env;
  actor?: Actor;
}

/**
 * heavyHandoff reads the latest turns; hard news from any earlier point in the call counts too.
 * So does a reply still held for a crisis read, which may come back as one.
 */
function hardMoment(session: unknown, mood?: string): boolean {
  const said = callerTurns(readConversation(session, Infinity, Infinity).turns);
  return (
    crisisVerdictPending(session as object) !== null ||
    heavyHandoff(session, said, mood) !== undefined ||
    isHeavyMoment(said, { lookback: Infinity })
  );
}

/**
 * What the outgoing persona says as they hand over. With the flag off, familyDeparture's line,
 * at once and not as a promise, so nothing about today's timing changes.
 */
export function handoverLine(
  agent: Outgoing,
  request: Handover,
  callId: string,
  opts: OwnWordsOptions = {}
): string | Promise<string> {
  const env = opts.env ?? process.env;
  return flagOn('HANDOFF_OWN_WORDS', env)
    ? ownWords(agent, request, env, opts.actor)
    : familyDeparture(agent, request, callId, env);
}

async function ownWords(
  agent: Outgoing,
  request: Handover,
  env: Env,
  actor?: Actor
): Promise<string> {
  const to = personaFirstName(request.targetPersonaId);
  const { turns } = readConversation(agent.session);
  const said = callerTurns(turns);
  if (hardMoment(agent.session, request.userEmotion)) return plainHandoff(request.targetPersonaId);
  const { name, brief } = characterOf(agent.personaId, env);
  const { subject, object } = getPersonaPronouns(request.targetPersonaId);
  const grounds = [...said, to, request.userName ?? ''];
  // "Here she is." is how people do it, but only once the caller has said who they want
  const asked = teammateNamed(said.at(-1) ?? '', request.targetPersonaId);
  const refused = (line: string): boolean =>
    STOCK.test(line.replaceAll('’', "'")) ||
    !/\bhere\b/i.test(line) ||
    (line.match(/\b(?:he|she)\b/gi) ?? []).some((w) => w.toLowerCase() !== subject) ||
    !(line.toLowerCase().includes(to.toLowerCase()) || (asked && HERE_THEY_ARE.test(line))) ||
    addedWords(line, grounds).some((w) => !HANDOVER.has(w));
  const line = await directLine(
    {
      moment: 'handoff_departure',
      direction: DIRECTION.replaceAll('{to}', to),
      facts: { 'who is here now': `${to} (${subject}/${object})` },
      fallback: `Here's ${to}.`,
      urgency: 'now',
      maxChars: MAX_CHARS,
      rejectIf: refused,
    },
    {
      character: name,
      brief,
      recentTurns: turns
        .slice(-4)
        .map((t) => ({ speaker: t.speaker === 'caller' ? 'user' : 'character', text: t.text })),
      userName: request.userName,
    },
    { actor, budgetMs: OWN_WORDS_BUDGET_MS }
  );
  log.info({ to: request.targetPersonaId, source: line.source, ms: line.ms }, 'Handoff own words');
  // They may have said something hard while the line was being written
  return hardMoment(agent.session, request.userEmotion)
    ? plainHandoff(request.targetPersonaId)
    : line.text;
}
