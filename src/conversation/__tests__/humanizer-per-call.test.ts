/**
 * Two calls on one worker never see each other's humanizer state (#3875).
 *
 * The worker runs call after call in one process, and more than one at once when
 * AGENT_MAX_JOBS_PER_WORKER is raised. The four engines that keep the caller's words, and
 * the humanizers on them, are per call: keyed by session id, freed when the call ends
 * (resetSessionGlobally, as the cleanup handler calls it), and untouched by another call's
 * start (resetAllConversationState).
 */

import { afterEach, describe, expect, it } from 'vitest';

import { resetAllSessionsGlobally, resetSessionGlobally } from '../../utils/session-registry.js';
import { callEngines, getConversationHumanizer } from '../humanizer/index.js';
import { resetAllConversationState } from '../index.js';

const RILEY = 'call-riley-test';
const JORDAN = 'call-jordan-test';
// Invented words, one per caller, that appear nowhere else.
const RILEY_WORD = 'zephyrbloom';
const JORDAN_WORD = 'quillmarrow';

/** Everything an engine holds, Maps and Sets included, as text. */
function held(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (v instanceof Map) return [...v.entries()];
    if (v instanceof Set) return [...v.values()];
    return v;
  });
}

/** All four of the call's engines as text. */
function callState(sessionId: string): string {
  return held(callEngines(sessionId));
}

/** One caller turn through the humanizer and the call's own listening engine. */
function speak(sessionId: string, word: string, turnNumber: number): void {
  const line = `I keep thinking about my ${word} garden and the ${word} on the porch`;
  const humanizer = getConversationHumanizer('ferni', sessionId);
  humanizer.processUserMessage({
    personaId: 'ferni',
    turnNumber,
    userMessage: line,
    topic: word,
    wasPersonalSharing: true,
  });
  humanizer.generateEchoQuestion(line);
  callEngines(sessionId).listening.mirrorUserVocabulary(line, `Tell me about the ${word}.`);
}

afterEach(() => {
  resetAllSessionsGlobally();
});

describe('humanizer state is per call (#3875)', () => {
  it('Riley Test and Jordan Test, interleaved in one process, share nothing', () => {
    speak(RILEY, RILEY_WORD, 1);
    speak(JORDAN, JORDAN_WORD, 1);
    speak(RILEY, RILEY_WORD, 2);
    speak(JORDAN, JORDAN_WORD, 2);

    expect(callState(RILEY)).toContain(RILEY_WORD);
    expect(callState(JORDAN)).toContain(JORDAN_WORD);
    expect(callState(RILEY)).not.toContain(JORDAN_WORD);
    expect(callState(JORDAN)).not.toContain(RILEY_WORD);
    // No engine object is shared between the two calls.
    const riley = callEngines(RILEY);
    const jordan = callEngines(JORDAN);
    for (const name of ['memory', 'questions', 'dynamics', 'listening'] as const) {
      expect(riley[name], name).not.toBe(jordan[name]);
    }
    expect(getConversationHumanizer('ferni', RILEY)).not.toBe(
      getConversationHumanizer('ferni', JORDAN)
    );
  });

  it('a call keeps one humanizer per persona, all on its own engines', () => {
    const ferni = getConversationHumanizer('ferni', RILEY);
    expect(getConversationHumanizer('ferni', RILEY)).toBe(ferni);
    expect(getConversationHumanizer('peter-john', RILEY)).not.toBe(ferni);
    speak(RILEY, RILEY_WORD, 1);
    // A handoff to another persona on the call reads the same call's memory.
    const summary = held(getConversationHumanizer('peter-john', RILEY).getConversationSummary());
    expect(summary).toContain(RILEY_WORD);
  });

  it("the call's end frees its state and leaves the other call's alone", () => {
    speak(RILEY, RILEY_WORD, 1);
    speak(JORDAN, JORDAN_WORD, 1);
    const rileyEngines = callEngines(RILEY);
    const rileyHumanizer = getConversationHumanizer('ferni', RILEY);

    resetSessionGlobally(RILEY);

    expect(callEngines(RILEY)).not.toBe(rileyEngines);
    expect(getConversationHumanizer('ferni', RILEY)).not.toBe(rileyHumanizer);
    expect(callState(RILEY)).not.toContain(RILEY_WORD);
    expect(held(rileyEngines)).not.toContain(RILEY_WORD);
    expect(callState(JORDAN)).toContain(JORDAN_WORD);
  });

  it("another call's start does not wipe a live call", () => {
    speak(JORDAN, JORDAN_WORD, 1);
    const jordanEngines = callEngines(JORDAN);
    const jordanHumanizer = getConversationHumanizer('ferni', JORDAN);

    resetAllConversationState(); // what Riley's call start runs (session-init-handler)

    expect(callEngines(JORDAN)).toBe(jordanEngines);
    expect(getConversationHumanizer('ferni', JORDAN)).toBe(jordanHumanizer);
    expect(callState(JORDAN)).toContain(JORDAN_WORD);
  });

  it("each humanizer's rolls are seeded by its call's session id", () => {
    expect(Reflect.get(getConversationHumanizer('ferni', RILEY), 'sessionId')).toBe(RILEY);
    expect(Reflect.get(getConversationHumanizer('ferni', JORDAN), 'sessionId')).toBe(JORDAN);
  });
});
