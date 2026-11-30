/**
 * Which logger calls carry a person's name: the shapes the name-key ratchet
 * (log-name-keys-ratchet.test.ts) fails on. Split out, like log-text-shapes.ts, so the shapes
 * can be read without vitest.
 *
 * A name is a person's identifier and what a caller said when they gave it, so a log line
 * carries its length or a yes/no, never the name (#4587, #4589). Three shapes:
 * - a key that names a person whatever it holds: `callerName`, `userName`, `firstName`,
 *   `extractedName`, `sponsorName`, `fromName`...;
 * - a generic `name` / `displayName` key whose value is a member of a person: `profile.name`,
 *   `identity.displayName`, `callerInfo.name` (a bare `{ name }` says nothing about whose it is,
 *   so it is not read: UNCONFIRMED, a limit of the shape);
 * - a name interpolated into a message: `Started ${firstName}'s call`, `Remembering: ${name}`
 *   (a bare `${name}` is flagged whoever's it is; each is reviewed on a list).
 * Lengths, counts, ids and yes/no stay allowed (log-guard's SHAPE), as do string literals.
 */
import {
  CALL,
  closing,
  type Logged,
  logged,
  SHAPE,
} from '../../agents/voice-agent-entry/__tests__/log-guard.js';

/** A key that holds a person's name, whatever the value is called. */
const PERSON_KEY =
  /^(?:firstName|lastName|fullName|nickname|userName|callerName|extractedName|sponsorName|familyMemberName|familyMember|fromName|contactName|personName|participantName|memberName|recipientName|preferredName|user_name|caller_name)$/;
/** A generic key that is a person's name only when its value says whose. */
const GENERIC_KEY = /^(?:name|names|displayName|display_name)$/;
/** An interpolated value that is a person's name by its own name. */
const PERSON_VALUE =
  /(?:^|[.?])(?:firstName|lastName|fullName|userName|callerName|extractedName|sponsorName|fromName|contactName|preferredName)$/;
/** Words that make `x.name` a person's name: a profile's, a caller's, a contact's, an identity's. */
const PERSON_OWNER = new Set(
  'profile user caller contact person people participant member sponsor identity recipient relationship family'.split(
    ' '
  )
);
/** A name by its own name, bare or as a member: `name`, `displayName`, `profile.name`. */
const NAME_LEAF = /^(?:name|names|displayName|display_name|userName|firstName)$/;

/**
 * A name written into a message: `Remembering user name: ${name}`. A bare `name` counts (whose
 * it is, the shape cannot say, so each one is reviewed on a list); a member counts when its
 * owner is a person (`${profile.name}`), not a tool or a persona (`${tool.name}`).
 */
function interpolatesName(value: string): boolean {
  if (PERSON_VALUE.test(value)) return true;
  const leaf = /([\w$]+)$/.exec(value)?.[1] ?? '';
  if (!NAME_LEAF.test(leaf)) return false;
  return value === leaf || words(value).some((w) => PERSON_OWNER.has(w));
}

/** The camel-case and dotted words of a reference: `manifest.identity.display_name` -> manifest, identity, display, name. */
const words = (value: string): string[] =>
  value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s.?_]+/)
    .map((w) => w.toLowerCase());

export interface NameLog {
  /** 1-based line of the logger call. */
  line: number;
  /** What the call logs, as written: `callerName: approval.callerName`. A stable key. */
  what: string;
}

const squash = (s: string): string => s.replace(/\s+/g, ' ');

/** A member chain or a bare name: `profile.name`, `identity.displayName`, `callerName`. */
const isReference = (value: string): boolean => /^[\w$]+(?:\??\.[\w$]+)*$/.test(value.trim());

function isNameValue(v: Logged): boolean {
  const value = v.value.trim();
  if (SHAPE.test(value) || v.kind === 'spread' || !value) return false;
  if (/^(['"`])[\s\S]*\1$/.test(value) && v.kind !== 'interpolation') return false; // a literal
  if (v.kind === 'interpolation') return isReference(value) && interpolatesName(value);
  const key = v.key ?? '';
  if (PERSON_KEY.test(key)) return !/^(?:null|undefined)$/.test(value);
  if (GENERIC_KEY.test(key)) {
    if (!isReference(value) || !words(value).some((w) => PERSON_OWNER.has(w))) return false;
    const leaf = /([\w$]+)$/.exec(value)?.[1] ?? '';
    // `{ name: profile.name }`, `{ displayName: identity.displayName }`: a name, of a person
    return /^(?:name|names|displayName|display_name|userName|firstName)$/.test(leaf);
  }
  return false;
}

/** The logger calls in `source` that carry a person's name. */
export function nameLogsIn(source: string): NameLog[] {
  const found: NameLog[] = [];
  for (const m of source.matchAll(CALL)) {
    const open = (m.index ?? 0) + m[0].length - 1;
    const call = source.slice(open, closing(source, open) + 1);
    for (const v of logged(call)) {
      if (!isNameValue(v)) continue;
      const what =
        v.kind === 'interpolation' ? `\${${v.value.trim()}}` : `${v.key}: ${v.value.trim()}`;
      found.push({ line: source.slice(0, open).split('\n').length, what: squash(what) });
    }
  }
  return found;
}
