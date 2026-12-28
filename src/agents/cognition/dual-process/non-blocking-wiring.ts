/**
 * Session wiring for AsyncToolDispatcher and MindPacedBridge.
 *
 * Connects both flags (NON_BLOCKING_ASYNC_TOOLS, MIND_PACED_SPEAKING_BRIDGE)
 * to live AgentSessions and exposes read-only WeakMap coordination for
 * never-silent-tool-wait.ts. Returns null when both flags are off.
 *
 * @module agents/cognition/dual-process/non-blocking-wiring
 */
import type { Env } from '../../../config/env-flag.js';
import { resetSpontaneousSpeechSession } from '../../../speech/spontaneous/index.js';
import { sessionIsGrave } from '../../integrations/presence-heavy.js';
import { mindPacedSpeakingBridgeEnabled } from '../../model-provider/after-tool-hedge.js';
import { AsyncToolDispatcher, nonBlockingAsyncToolsEnabled } from './async-tool-dispatcher.js';
import { LOOP1_SAFETY_ABORT_EVENT } from './deliberator-v2.js';
import { MindPacedBridge } from './mind-paced-bridge.js';

const sessionBridges = new WeakMap<object, MindPacedBridge>();

interface EventSubscribable {
  on?: (event: string, fn: (ev: unknown) => void) => unknown;
  off?: (event: string, fn: (ev: unknown) => void) => unknown;
}

/**
 * The persona speaking on a live session, for persona-distinct filler lines. AgentSession's
 * userData getter throws before userData is set, so that reads as no persona (Ferni's lines).
 */
export function sessionPersonaId(session: unknown): string | undefined {
  try {
    return (session as { userData?: { personaId?: string } } | null)?.userData?.personaId;
  } catch {
    return undefined;
  }
}

/**
 * Used by never-silent-install.ts -> never-silent-tool-wait.ts to avoid
 * double-speaking a wait line while Mind-Paced Speaking or an async handle is
 * actively coordinating the turn.
 */
export function hasActiveMindPacedBridge(session: object): boolean {
  return sessionBridges.get(session)?.isCoordinatingToolWait() ?? false;
}

/**
 * Installs AsyncToolDispatcher and/or MindPacedBridge on a live AgentSession.
 * Returns null when both flags are off (byte-identical flag-off parity).
 */
export function installNonBlockingToolsAndBridge(input: {
  readonly session: object;
  readonly sessionId: string;
  readonly cleanupFunctions: Array<() => void>;
  readonly env?: Env;
}): {
  readonly dispatcher: AsyncToolDispatcher | null;
  readonly bridge: MindPacedBridge | null;
} | null {
  const env = input.env ?? process.env;
  const asyncOn = nonBlockingAsyncToolsEnabled(env);
  const bridgeOn = mindPacedSpeakingBridgeEnabled(env);
  if (!asyncOn && !bridgeOn) return null;

  const dispatcher = asyncOn ? new AsyncToolDispatcher({ sessionId: input.sessionId }) : null;
  const bridge = new MindPacedBridge({
    sessionId: input.sessionId,
    dispatcher,
    personaId: () => sessionPersonaId(input.session),
    grave: () => sessionIsGrave(input.session),
    env,
  });
  sessionBridges.set(input.session, bridge);

  const emitter = input.session as EventSubscribable;
  const onUserState = (ev: unknown): void => {
    const speaking = (ev as { newState?: string } | undefined)?.newState === 'speaking';
    bridge.setCallerSpeaking(speaking);
  };
  const onSafetyEvent = (ev: unknown): void => {
    const action = (ev as { action?: string } | undefined)?.action;
    bridge.abortOnSafetySignal(action);
  };
  emitter.on?.('user_state_changed', onUserState);
  emitter.on?.(LOOP1_SAFETY_ABORT_EVENT, onSafetyEvent);
  input.cleanupFunctions.push(() => {
    emitter.off?.('user_state_changed', onUserState);
    emitter.off?.(LOOP1_SAFETY_ABORT_EVENT, onSafetyEvent);
    bridge.dispose();
    sessionBridges.delete(input.session);
    resetSpontaneousSpeechSession(input.sessionId);
  });

  return { dispatcher, bridge: bridgeOn ? bridge : null };
}
