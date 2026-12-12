/**
 * Ferni's real write path for a caller's lines, offline: fastCapture's gate and hints, then the
 * extraction worker's own processJob, with the facts it would write to dynamic_facts kept in a
 * map. Jobs run one by one, skipping the event bus and batcher, which only merge turns. Used by
 * longmem.ts; `model` lets a run answer every model call itself (a stub, or recorded replies).
 */
import { fastCapture } from '../../src/memory/dynamic/fast-capture.js';
import {
  DeepExtractionWorker,
  type DeepExtractionJob,
  type ExtractionResult,
} from '../../src/memory/dynamic/deep-extraction-worker.js';
import {
  buildExtractionFirestoreWritePayloads,
  factDocId,
} from '../../src/memory/dynamic/extraction-firestore-docs.js';

/** A model call: the prompt in, its reply out, or null when there is none. */
export type ModelProvider = (prompt: string) => Promise<string | null>;

/** Written facts by their dynamic_facts document id, as the worker would write them. */
export type WrittenFacts = Map<string, Record<string, unknown>>;

/** Writes one caller line, said at `timestamp` as line `turnNumber` of `sessionId`. */
export type LineWriter = (
  sessionId: string,
  turnNumber: number,
  transcript: string,
  timestamp: Date
) => Promise<void>;

/** The worker's private steps this file replaces or calls. */
interface WorkerInternals {
  processJob: (job: DeepExtractionJob) => Promise<void>;
  persistExtraction: (
    uid: string,
    result: ExtractionResult,
    job: DeepExtractionJob
  ) => Promise<void>;
  getGeminiModel: () => Promise<unknown>;
}

const quiet = { debug: (): undefined => undefined };

/** The worker's model, answering through `model` (the shape processJob reads). */
const modelFrom = (
  model: ModelProvider
): { generateContent: (prompt: string) => Promise<{ response: { text: () => string } }> } => ({
  generateContent: async (prompt: string) => {
    const reply = (await model(prompt)) ?? '';
    return { response: { text: () => reply } };
  },
});

/**
 * A writer of `userId`'s lines into `facts`. With `model`, every model call the worker makes
 * goes to it; without, the worker uses its own model.
 */
export function factWriter(userId: string, facts: WrittenFacts, model?: ModelProvider): LineWriter {
  const internals = new DeepExtractionWorker() as unknown as WorkerInternals;
  internals.persistExtraction = (uid, result, job) => {
    const at = new Date(job.timestamp).toISOString();
    const written = buildExtractionFirestoreWritePayloads(uid, result, job, at, quiet).facts;
    for (const f of written) {
      facts.set(factDocId(String(f.entityName), String(f.key), String(f.value)), f);
    }
    return Promise.resolve();
  };
  if (model) internals.getGeminiModel = () => Promise.resolve(modelFrom(model));
  return async (sessionId, turnNumber, transcript, timestamp) => {
    const hints = await fastCapture({ userId, sessionId, turnNumber, transcript, timestamp });
    if (!hints.asyncJobId) return; // the live gate said nothing worth extracting
    await internals.processJob({
      jobId: hints.asyncJobId,
      userId,
      sessionId,
      turnNumber,
      transcript,
      timestamp,
      priority: 'normal',
      fastCaptureHints: {
        mentionedEntities: hints.mentionedEntities,
        emotionSignals: hints.emotionSignals,
        topicHints: hints.topicHints,
        dateSignals: hints.dateSignals,
        relationshipSignals: hints.relationshipSignals,
      },
    });
  };
}
