import { describe, expect, it, vi } from 'vitest';
import { mindNotePredictionMode, updateTheoryOfMindAfterCall } from '../after-call.js';
import { parseReading, readingPrompt } from '../extract.js';
import { createMindNote } from '../note.js';
import { memoryMindStore } from '../store.js';
import { emptyMindModel, withoutForgotten, type MindModel } from '../types.js';
import { applyCallReading } from '../update.js';
import { CALL_1, DAY, T0 } from './fixtures.js';

// MIND_NOTE_PREDICTION (issue #6388): readings carry what sets a pattern off and what follows,
// and a mid-call remark that matches the trigger gets one private prediction line.

const WHEN = 'a work deadline gets close';
const THEN = 'goes quiet, then wants one practical next step';

const observation = (cue: string, extra: Record<string, string> = { when: WHEN, then: THEN }) => ({
  key: 'quiet-before-deadlines',
  kind: 'coping',
  statement: 'goes quiet before deadlines',
  cue,
  ...extra,
});

function modelWithPrediction(): MindModel {
  const reading = parseReading(
    JSON.stringify({
      observations: [
        observation('went quiet talking about the launch'),
        observation('asked for a single step once the deadline came up'),
      ],
    }),
    { predictions: true }
  );
  if (!reading) throw new Error('unparseable');
  return applyCallReading(emptyMindModel('u1', T0), reading, 's1', T0);
}

async function noteOn(model: MindModel, predict: boolean, forgotten?: (t: string) => boolean) {
  const store = memoryMindStore();
  await store.save(model);
  const mind = createMindNote({
    userId: 'u1',
    store,
    now: () => new Date(T0.getTime() + DAY),
    predict,
    ...(forgotten ? { forgotten: async () => forgotten } : {}),
  });
  await mind.ready;
  mind.noteFor('hey'); // the call-start note
  mind.newTurn();
  return mind;
}

describe('theory of mind: predictions from patterns', () => {
  it('reads when and then only together, and keeps them on the pattern', () => {
    const half = parseReading(
      JSON.stringify({ observations: [observation('x', { when: WHEN })] }),
      {
        predictions: true,
      }
    );
    expect(half?.observations[0]).not.toHaveProperty('when');
    const p = modelWithPrediction().patterns[0];
    expect([p.when, p.then]).toEqual([WHEN, THEN]);
  });

  it('asks for when and then only with the flag on', () => {
    const model = emptyMindModel('u1', T0);
    expect(readingPrompt(CALL_1, null, model)).not.toContain('"when"');
    expect(readingPrompt(CALL_1, null, model, { predictions: true })).toContain('"when"');
    expect(mindNotePredictionMode({})).toBe(false);
    expect(mindNotePredictionMode({ MIND_NOTE_PREDICTION: 'on' })).toBe(true);
  });

  it('the after-call reading sends the prediction fields only when MIND_NOTE_PREDICTION=on', async () => {
    for (const [env, expected] of [
      [{ THEORY_OF_MIND: 'on' }, false],
      [{ THEORY_OF_MIND: 'on', MIND_NOTE_PREDICTION: 'on' }, true],
    ] as const) {
      const llm = vi.fn(async (_p: string) => '{}');
      await updateTheoryOfMindAfterCall(
        { userId: 'u1', sessionId: 's1', turns: CALL_1, summary: null },
        { store: memoryMindStore(), llm, env }
      );
      expect(llm.mock.calls[0]?.[0].includes('"when"')).toBe(expected);
    }
  });

  it('a remark matching the trigger gets the prediction, once a call', async () => {
    const mind = await noteOn(modelWithPrediction(), true);
    const line = mind.noteFor('the deadline for the launch is Friday');
    expect(line).toContain(`one of their moments (${WHEN}). Other times like it, they: ${THEN}.`);
    mind.newTurn();
    expect(mind.noteFor('honestly that deadline is killing me')).toBeNull();
  });

  it('off, a matching remark gets no prediction, as on main', async () => {
    const mind = await noteOn(modelWithPrediction(), false);
    expect(mind.noteFor('the deadline for the launch is Friday')).toBeNull();
  });

  it('a loose word alone does not trigger it, nor a forgotten topic', async () => {
    const loose = await noteOn(modelWithPrediction(), true);
    expect(loose.noteFor('it is getting close to dinner')).toBeNull();
    const forgot = await noteOn(modelWithPrediction(), true, (t) => /deadline/i.test(t));
    expect(forgot.noteFor('the deadline for the launch is Friday')).toBeNull();
  });

  it('a pattern seen once is a hunch, not a prediction', async () => {
    const reading = parseReading(JSON.stringify({ observations: [observation('once')] }), {
      predictions: true,
    });
    const once = applyCallReading(emptyMindModel('u1', T0), reading!, 's1', T0);
    const mind = await noteOn(once, true);
    expect(mind.noteFor('the deadline for the launch is Friday')).toBeNull();
  });

  it('forgetting a topic strips it from a stored prediction, and keeps the pattern', () => {
    const model = modelWithPrediction();
    const kept = withoutForgotten(model, (t) => /work deadline/i.test(t));
    const p = kept.patterns.find((x) => x.key === 'quiet-before-deadlines');
    expect(p).toBeDefined();
    expect(p).not.toHaveProperty('when');
    expect(p).not.toHaveProperty('then');
    expect(JSON.stringify(kept)).not.toMatch(/deadline gets close/);
  });

  it('never predicts about a topic they asked Ferni to go gently around', async () => {
    const model = modelWithPrediction();
    model.sensitivities.push({
      topic: 'the deadline',
      how: 'asked not to talk about it',
      at: T0.toISOString(),
    });
    const mind = await noteOn(model, true);
    expect(mind.noteFor('the deadline for the launch is Friday')).toBeNull();
  });

  it('off, a reply that carries when and then anyway stores neither, as on main', async () => {
    const reply = JSON.stringify({
      observations: [observation('went quiet'), observation('asked for one step')],
    });
    expect(parseReading(reply)?.observations[0]).not.toHaveProperty('when');
    const store = memoryMindStore();
    await updateTheoryOfMindAfterCall(
      { userId: 'u1', sessionId: 's1', turns: CALL_1, summary: null },
      { store, llm: async () => reply, env: { THEORY_OF_MIND: 'on' }, now: () => T0 }
    );
    const saved = JSON.stringify(store.models.get('u1'));
    expect(saved).toContain('goes quiet before deadlines');
    expect(saved).not.toContain(WHEN);
    expect(saved).not.toContain(THEN);
  });

  it('mid-call, a forgotten word only in the trigger or only in what follows stops the line', async () => {
    for (const word of [/work deadline/i, /practical next step/i]) {
      const mind = await noteOn(modelWithPrediction(), true, (t) => word.test(t));
      expect(mind.noteFor('the deadline for the launch is Friday')).toBeNull();
    }
  });
});
