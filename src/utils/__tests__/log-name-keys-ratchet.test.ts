/**
 * #4589 ratchet: no log call carries a person's name. log-name-shapes.ts says which calls do: a
 * key that holds a name (`callerName`, `userName`, `firstName`, `sponsorName`...), a `name` or
 * `displayName` taken from a profile, a caller, a contact or an identity, and a name written
 * into a message. Log `.length`, a count or an id instead (#4587, #4589).
 *
 * log-text-ratchet.test.ts reads conversation text and a memory record's words; it does not
 * flag `callerName: approval.callerName`, so this one reads the name keys. It reads logger
 * calls with the same reader (log-guard.ts), over every production file.
 *
 * The lists below hold the calls that still log a name, each by what it logs, with the reason
 * it may stay for now. A new call fails; so does a call that is gone from a list (remove it
 * here, so the list only shrinks).
 */
import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import { describe, expect, it } from 'vitest';
import { type NameLog, nameLogsIn } from './log-name-shapes.js';

const ROOT = join(__dirname, '..', '..', '..');
const SKIP_DIR = /^(__tests__|__mocks__|node_modules|tests|cli)$/;
const SKIP_FILE = /\.(test|spec)\.ts$|\.d\.ts$/;

/** File -> what each of its calls logs, as written (`callerName: approval.callerName`). */
type Calls = Record<string, string[]>;

/** #4590: account and display names (a profile, an identity). Each is fixed there, then removed here. */
const PENDING_4590: Calls = {
  'src/api/scheduled-jobs/brand-jobs.ts': ['userName: story.userName'],
  'src/api/user-routes.ts': ['name: body.userName'],
  'src/services/data-layer/fast-session-init.ts': ['name: options.userName'],
  'src/services/identity/contacts/contacts-management.ts': ['name: contact.displayName'],
  'src/services/identity/sponsored-identity.ts': [
    'displayName: identity.displayName',
    'displayName: identity.displayName',
    'displayName: identity.displayName',
    'displayName: identity.displayName',
    'displayName: identity.displayName',
  ],
  'src/services/identity/user-identification.ts': [
    'displayName: identity.displayName',
    'userName: authContext.userName',
  ],
  'src/services/outreach/intelligent-onboarding-arc.ts': ['name: profile?.name'],
  'src/services/outreach/onboarding-checkin-arc.ts': ['name: profile?.name'],
  'src/services/session/load-session-profile.ts': ['name: userName'],
  'src/services/voice/inbound-voice-verification.ts': ['name: profile.name'],
  'src/tools/domains/family/family-sharing-tool.ts': [
    'familyMember: matchingIdentity.displayName',
    'familyMember: matchingIdentity.displayName',
  ],
  'src/tools/domains/family/leave-message-tool.ts': [
    'fromName: identity.displayName',
    'fromName: identity.displayName',
  ],
  'src/tools/domains/family/schedule-family-checkin.ts': ['familyMemberName: identity.displayName'],
};

/** Fixed by #4587 (PR #4592). Remove these when it lands: the ratchet reports a call that is gone. */
const PENDING_4592: Calls = {
  'src/services/data-layer/name-sync.ts': ['name: profile.name', 'extractedName: extractedName'],
};

/**
 * Names the caller gave of someone else (a contact, a person they mention, a recipient, a family
 * member): not covered by #4589 or #4590, and UNCONFIRMED as a class: a tool that is handed a
 * contact's name may log it as the contact's identity. Pending #4596.
 */
const PENDING_THIRD_PARTY: Calls = {
  'src/agents/group-conversation/conference-call-manager.ts': [
    'name: participant.name',
    'name: participant.name',
  ],
  'src/agents/group-conversation/participant-registry.ts': [
    'name: participant.name',
    'name: participant.name',
  ],
  'src/agents/group-conversation/turn-taking.ts': [
    'name: participant.name',
    'name: participant.name',
  ],
  'src/agents/shared/tool-executors/communication-executor.ts': [
    'contactName: contactName',
    'contactName: contactName',
    'contactName: contactName',
  ],
  'src/api/twilio-routes.ts': ['recipientName: info.recipientName'],
  'src/api/v1/integrations/handler.ts': ['personName: personName'],
  'src/conversation/superhuman/nicknames.ts': ['nickname: nickname'],
  'src/conversation/superhuman/story-continuity.ts': ['name: person.name'],
  'src/intelligence/context-builders/family/family-wellbeing-context.ts': [
    'familyMemberName: schedule.familyMemberName',
  ],
  'src/intelligence/context-builders/family/special-dates-awareness.ts': [
    'contactName: specialDate.contactName',
  ],
  'src/intelligence/data-capture/index.ts': [
    'name: contact.name',
    'name: contact.name',
    'name: contact.name',
  ],
  'src/intelligence/deep-understanding/relationships.ts': [
    'personName: person.name',
    'personName: mentionedPerson.name',
  ],
  'src/services/contacts/personalized-outreach.ts': [
    'contactName: context.contact.name',
    'contactName: msg.contactName',
  ],
  'src/services/family/family-checkin-caller.ts': [
    'familyMember: schedule.familyMemberName',
    'familyMember: schedule.familyMemberName',
    'familyMember: schedule.familyMemberName',
    'familyMember: schedule.familyMemberName',
  ],
  'src/services/family/family-checkin-summary.ts': [
    'familyMemberName: familyMemberName',
    'familyMemberName: familyMemberName',
  ],
  'src/services/family/family-context-sharing.ts': ['fromName: params.fromName'],
  'src/services/family/family-messages.ts': ['fromName: data.fromName'],
  'src/services/family/proactive-family-checkin.ts': [
    'familyMemberName: input.familyMemberName',
    'familyMemberName: schedule.familyMemberName',
  ],
  'src/services/outreach/relationship-adapter.ts': ['nickname: nickname'],
  'src/services/predictive-insights/relationship-health.ts': ['personName: personName'],
  'src/services/predictive-insights/social-connection.ts': ['personName: personName'],
  'src/services/social-graph/index.ts': ['personName: personName'],
  'src/services/superhuman/communication-intelligence-engine.ts': ['personName: personName'],
  'src/services/superhuman/relationship-network.ts': [
    'personName: newPerson.name',
    'personName: opportunity.personName',
  ],
  'src/services/voice/outbound-call-templates.ts': ['recipientName: context.recipientName'],
  'src/tools/domains/communication/index.ts': ['recipientName: recipientName'],
  'src/tools/domains/communication/outreach/message-crafting.ts': ['contactName: contactName'],
  'src/tools/domains/communication/outreach/unified-outreach.ts': [
    'contactName: contact.name',
    'contactName: contact.name',
  ],
  'src/tools/domains/communication/superhuman-tools/apology-effectiveness.ts': [
    'contactName: record.contactName',
    'contactName: contactName',
  ],
  'src/tools/domains/communication/superhuman-tools/communication-archaeology.ts': [
    'contactName: contactName',
    'contactName: contactName',
    'contactName: contactName',
    'contactName: contactName',
  ],
  'src/tools/domains/communication/superhuman-tools/communication-debt.ts': [
    'contactName: debt.contactName',
  ],
  'src/tools/domains/communication/superhuman-tools/conflict-replay.ts': [
    'contactName: conflict.contactName',
    'contactName: contactName',
  ],
  'src/tools/domains/communication/superhuman-tools/llm-tools.ts': [
    'contactName: contactName',
    'contactName: contactName',
    'contactName: contactName',
    'contactName: contactName',
    'contactName: contactName',
    'contactName: contactName',
    'contactName: contactName',
  ],
  'src/tools/domains/communication/superhuman-tools/reception-predictor.ts': [
    'contactName: contactName',
  ],
  'src/tools/domains/communication/superhuman-tools/relationship-temperature.ts': [
    'contactName: contactName',
    'contactName: contactName',
    'contactName: contactName',
  ],
  'src/tools/domains/communication/superhuman-tools/strategic-silence.ts': [
    'contactName: record.contactName',
    'contactName: contactName',
    'contactName: contactName',
    'contactName: held.contactName',
  ],
  'src/tools/domains/information/relationships/storage.ts': ['name: relationship.name'],
  'src/tools/domains/proactive/index.ts': ['contactName: contactName'],
  'src/tools/domains/referral/voice-referral.ts': [
    'recipientName: recipientName',
    'recipientName: recipientName',
    'recipientName: params.recipientName',
    'recipientName: recipientName',
    'recipientName: recipientName',
  ],
  'src/tools/domains/relationships/index.ts': [
    'personName: personName',
    'personName: personName',
    'personName: personName',
    'personName: personName',
    'personName: personName',
  ],
  'src/tools/domains/resentment/index.ts': ['familyMember: familyMember'],
  'src/tools/domains/scheduling/index.ts': [
    'contactName: params.contactName',
    'contactName: params.contactName',
  ],
};

/**
 * A bare `${name}` is flagged whoever's it is, so each one is reviewed here. None is a person's:
 * the name of a timing step, a cleanup step, a context builder or a handoff target, set in code.
 */
const NOT_A_PERSON: Calls = {
  'src/agents/multi-agent/agent-setup.ts': ['${name}', '${name}'], // a setup timing step
  'src/agents/processors/context-injection-builder.ts': ['${name}'], // a context builder's name
  'src/agents/shared/dev-telemetry.ts': ['${name}'], // a timing label
  'src/speech/session-mgmt/session-cleanup.ts': ['${name}', '${name}'], // a cleanup step
  'src/tools/handoff/handoff-unlock-check.ts': ['${name}', '${name}'], // a team agent's display name
  // A persona's first name; a tool manifest's display name.
  'src/services/voice/voice-call.ts': ['${firstName}', '${firstName}', '${firstName}'],
  'src/tools/builder.ts': ['displayName: manifest.identity.display_name'],
  // A topic category from the detector's fixed list ('retirement', 'health'), not caller words.
  'src/intelligence/detectors/topic.ts': ['${name}'],
};

const ALLOWED: Calls[] = [PENDING_4590, PENDING_4592, PENDING_THIRD_PARTY, NOT_A_PERSON];

function productionFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIR.test(entry.name)) productionFiles(join(dir, entry.name), out);
    } else if (entry.name.endsWith('.ts') && !SKIP_FILE.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

/** The lists as one: every call that may still log a name, per file. */
function listed(lists: Calls[]): Calls {
  const all: Calls = {};
  for (const list of lists) {
    for (const [file, whats] of Object.entries(list)) all[file] = [...(all[file] ?? []), ...whats];
  }
  return all;
}

/**
 * What the ratchet reports for `found` (every call that logs a name, per file): a call no list
 * covers, and a listed call that is no longer there.
 */
export function unreviewed(found: Record<string, NameLog[]>, allowed: Calls): string[] {
  const out: string[] = [];
  for (const [file, logs] of Object.entries(found)) {
    const waiting = [...(allowed[file] ?? [])];
    for (const log of logs) {
      const at = waiting.indexOf(log.what);
      if (at === -1) out.push(`${file}:${log.line} ${log.what}`);
      else waiting.splice(at, 1);
    }
    out.push(...waiting.map((what) => `${file}: '${what}' is gone, remove it from the list`));
  }
  for (const [file, whats] of Object.entries(allowed)) {
    if (!found[file]) out.push(...whats.map((what) => `${file}: '${what}' is gone, remove it`));
  }
  return out;
}

const call = (args: string): string => `log.info(${args});`;

describe("log-name-shapes: which calls carry a person's name", () => {
  const flags = (source: string): string[] => nameLogsIn(source).map((n) => n.what);

  it("flags a name key, a person's name member, and a name in a message", () => {
    expect(flags(call("{ callerName: approval.callerName }, 'approved'"))).toEqual([
      'callerName: approval.callerName',
    ]);
    expect(flags(call("{ userId, sponsorName: sponsor.name }, 'sent'"))).toEqual([
      'sponsorName: sponsor.name',
    ]);
    expect(flags(call("{ name: profile?.name }, 'loaded'"))).toEqual(['name: profile?.name']);
    expect(flags(call("{ displayName: identity.displayName }, 'x'"))).toEqual([
      'displayName: identity.displayName',
    ]);
    expect(flags(call('`Calling ${firstName} back`'))).toEqual(['${firstName}']);
    // a bare name in the message text (#4589 round 2: "Remembering user name: ${name}")
    expect(flags(call('`Remembering user name: ${name}`'))).toEqual(['${name}']);
    expect(flags(call('`Saved ${profile.name} for the call`'))).toEqual(['${profile.name}']);
    expect(flags("logger.warn({ extractedName }, 'learned');")).toEqual([
      'extractedName: extractedName',
    ]);
  });

  it('does not flag a length, a count, a yes/no, a literal, or a name set in code', () => {
    expect(flags(call("{ callerNameLength: callerName.length }, 'x'"))).toEqual([]);
    expect(flags(call("{ callerName: callerName.length }, 'x'"))).toEqual([]);
    expect(flags(call("{ hasName: !!callerName, callerName: '[withheld]' }, 'x'"))).toEqual([]);
    expect(flags(call("{ name: persona.name, tool: tool.name, id: manifest.id }, 'x'"))).toEqual(
      []
    );
    expect(flags(call("{ approvalId, status }, 'x'"))).toEqual([]);
    expect(flags('const callerName = body.callerName;')).toEqual([]); // not a logger call
    expect(flags('log.info(`Calling ${tool.name} from ${persona.name}`);')).toEqual([]);
    expect(flags('log.info(`Remembering: ${name.length} chars`);')).toEqual([]);
  });
});

describe('name-key ratchet (#4589)', () => {
  it('a new call that logs a name turns it red, and a fixed call must leave the list', () => {
    // plant: a production file that logs a caller's name, on no list
    const plant = nameLogsIn(call("{ callerName: approval.callerName }, 'x'"));
    expect(unreviewed({ 'src/new/file.ts': plant }, {})).toEqual([
      'src/new/file.ts:1 callerName: approval.callerName',
    ]);
    // plant: a second call in a file whose first one is listed
    const two = nameLogsIn(
      `${call("{ userName: a.userName }, 'x'")}\n${call("{ userName: a.userName }, 'y'")}`
    );
    expect(unreviewed({ 'src/a.ts': two }, { 'src/a.ts': ['userName: a.userName'] })).toEqual([
      'src/a.ts:2 userName: a.userName',
    ]);
    // a listed call that was fixed is reported, so the list only shrinks
    expect(unreviewed({}, { 'src/b.ts': ['callerName: x.callerName'] })).toEqual([
      "src/b.ts: 'callerName: x.callerName' is gone, remove it",
    ]);
  });

  it("no production log call carries a person's name unless a list says why it may", () => {
    const found: Record<string, NameLog[]> = {};
    for (const file of productionFiles(join(ROOT, 'src'))) {
      const names = nameLogsIn(readFileSync(file, 'utf8'));
      if (names.length) found[relative(ROOT, file)] = names;
    }
    expect(unreviewed(found, listed(ALLOWED))).toEqual([]);
  });
});
