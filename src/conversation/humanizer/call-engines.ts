/**
 * One call's conversation engines: the four that keep the caller's own words
 * (statements and quotes, message text, recent questions, vocabulary).
 *
 * A worker process runs call after call (the default in-process executor), and more
 * than one at once when AGENT_MAX_JOBS_PER_WORKER is raised. As process singletons,
 * these engines held the last caller's words until the next call started, and two
 * calls at once read and wrote each other's (#3875). Keyed by session id, each call
 * gets its own, and the cleanup handler frees them when the call ends
 * (resetSessionGlobally).
 *
 * The emotional arc tracker is still one per process (#4202).
 *
 * @module @ferni/conversation/humanizer/call-engines
 */

import { createSessionRegistry, registerGlobalRegistry } from '../../utils/session-registry.js';
import { ActiveListeningEngine } from '../active-listening/index.js';
import { ConversationalMemoryEngine } from '../conversational-memory/index.js';
import { QuestionPatternEngine } from '../question-patterns/engine.js';
import { ResponseDynamicsEngine } from '../response-dynamics.js';

export interface CallEngines {
  memory: ConversationalMemoryEngine;
  questions: QuestionPatternEngine;
  dynamics: ResponseDynamicsEngine;
  listening: ActiveListeningEngine;
}

const callEngineRegistry = createSessionRegistry<CallEngines>(
  () => ({
    memory: new ConversationalMemoryEngine(),
    questions: new QuestionPatternEngine(),
    dynamics: new ResponseDynamicsEngine(),
    listening: new ActiveListeningEngine(),
  }),
  {
    name: 'call-conversation-engines',
    cleanup: (engines) => {
      engines.memory.reset();
      engines.questions.reset();
      engines.dynamics.reset();
      engines.listening.reset();
    },
  }
);
registerGlobalRegistry(callEngineRegistry);

/** The call's engines, created on first use. */
export function callEngines(sessionId: string): CallEngines {
  return callEngineRegistry.get(sessionId);
}

/** Frees one call's engines, or every call's with no id (tests and shutdown). */
export function resetCallEngines(sessionId?: string): void {
  if (sessionId) callEngineRegistry.reset(sessionId);
  else callEngineRegistry.resetAll();
}
