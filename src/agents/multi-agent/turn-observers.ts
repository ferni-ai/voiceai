/**
 * Per-turn observers installed on a live call's AgentSession: pace matching,
 * per-turn tool retrieval, the director's notes and the wrap-up reading. Each returns what the
 * session's transcript handler feeds it.
 *
 * @module agents/multi-agent/turn-observers
 */
import { voice } from '@livekit/agents';
import { getLogger } from '../../utils/safe-logger.js';
import type { TurnToolRetrieval } from '../../tools/retrieval/turn-tool-retrieval.js';
import type { PersonaId } from '../../personas/types.js';
import type { SpeakerLog } from '../personas/director-persona.js';
import { installTurnReading } from '../personas/turn-reading-shadow.js';
import { assistantTranscriptHandler } from './assistant-transcript.js';
import { callChannelOf, rememberCallChannel } from '../personas/director-channel.js';
import { TURN_CONTEXT_HEADER } from './turn-context-header.js';

const log = getLogger();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Session = voice.AgentSession<any>;
type Cleanup = Array<() => void>;

/** Pace matching: words over speaking time, recorded when the next turn starts. */
export async function installPaceMatching(
  session: Session,
  sessionId: string,
  cleanupFunctions: Cleanup
): Promise<{ onFinalTranscript(text: string): void }> {
  // The speech director owns pacing when its pacing lever is live (#180): one speed
  // controller. In shadow it only logs, so pace matching keeps the job.
  const { leverModes } = await import('../../speech/tts-gateway/director/index.js');
  if (leverModes().pacing === 'live') return { onFinalTranscript: () => undefined };
  const { getPaceMatcher, clearPaceMatcher } =
    await import('../../speech/output-control/pace-matching.js');
  const paceWords: string[] = [];
  let paceStartedAt = 0;
  let paceStoppedAt = 0;
  const paceStateHandler = (ev: unknown): void => {
    const state = (ev as { newState?: string }).newState;
    if (state === 'listening' && paceStartedAt) paceStoppedAt = Date.now();
    if (state !== 'speaking') return;
    if (paceStartedAt && paceStoppedAt > paceStartedAt && paceWords.length) {
      const pace = getPaceMatcher(sessionId);
      pace.recordTurn(paceWords.join(' '), paceStoppedAt - paceStartedAt);
      log.info({ sessionId, userWpm: pace.userWpm, speed: pace.speed() }, 'pace');
    }
    paceWords.length = 0;
    paceStartedAt = Date.now();
    paceStoppedAt = 0;
  };
  session.on(voice.AgentSessionEventTypes.UserStateChanged, paceStateHandler);
  cleanupFunctions.push(() => {
    session.off(voice.AgentSessionEventTypes.UserStateChanged, paceStateHandler);
    clearPaceMatcher(sessionId);
  });
  return { onFinalTranscript: (text) => void paceWords.push(text) };
}

export interface ToolRetrievalInput {
  session: Session;
  sessionId: string;
  /** The agent, or a getter for the one on the call now (persona-swap.ts agentOnCall) */
  agent: unknown;
  dynamicToolLoader: {
    loadAllDomains(): Promise<number>;
    getCurrentTools(): Record<string, unknown>;
  };
  cleanupFunctions: Cleanup;
  phone?: boolean; // a phone (SIP) caller: PAUSE_HOLD_PHONE_CAP (pause-hold.ts)
}

/** Per-turn tool retrieval (TOOL_RETRIEVAL=shadow|live). Null when off. */
export async function installToolRetrieval(
  input: ToolRetrievalInput
): Promise<{ onTranscript(transcript: string, isFinal: boolean): void } | null> {
  const { session, sessionId, agent, dynamicToolLoader, cleanupFunctions } = input;
  const { toolRetrievalMode, TurnToolRetrieval, setTurnToolRetrieval } =
    await import('../../tools/retrieval/turn-tool-retrieval.js');
  if (toolRetrievalMode() === 'off') return null;

  const { createVertexEmbedder, getSharedToolIndex, loadIntentManual } =
    await import('../../tools/retrieval/dense-index.js');
  const embedder = createVertexEmbedder();
  const manual = loadIntentManual();
  const retrieval: TurnToolRetrieval = new TurnToolRetrieval({
    sessionId,
    embedder,
    index: () => getSharedToolIndex(embedder),
    domainOf: (tool) => manual.tools[tool]?.domain,
  });
  const turnFinals: string[] = [];
  void getSharedToolIndex(embedder).catch((error: unknown) =>
    log.warn({ error: String(error) }, 'tool index warm-up failed')
  );
  setTurnToolRetrieval(session, retrieval);
  const toolsExecutedHandler = (ev: unknown): void => {
    const calls = (ev as { functionCalls?: Array<{ name?: string }> }).functionCalls ?? [];
    retrieval.onToolsExecuted(calls.map((c) => c.name ?? '').filter(Boolean));
  };
  const retrievalTurnHandler = (ev: unknown): void => {
    if ((ev as { newState?: string }).newState !== 'speaking') return;
    retrieval.newTurn();
    turnFinals.length = 0;
  };
  session.on(voice.AgentSessionEventTypes.FunctionToolsExecuted, toolsExecutedHandler);
  session.on(voice.AgentSessionEventTypes.AgentStateChanged, retrievalTurnHandler);
  cleanupFunctions.push(() => {
    session.off(voice.AgentSessionEventTypes.FunctionToolsExecuted, toolsExecutedHandler);
    session.off(voice.AgentSessionEventTypes.AgentStateChanged, retrievalTurnHandler);
    setTurnToolRetrieval(session, null);
    retrieval.logSummary();
  });
  log.info({ sessionId, mode: toolRetrievalMode() }, 'tool retrieval on');
  // Live tool retrieval can only send tools the agent has, so load the whole
  // catalog in the background (the first call in a process also imports every
  // domain, ~2 s) and hand it over once a reply has started, so the change
  // can't void LiveKit's preemptive reply.
  const { staticCoreToolsEnabled } = await import('../../config/tool-config.js');
  if (toolRetrievalMode() === 'live' && !staticCoreToolsEnabled()) {
    const catalogStarted = Date.now();
    void dynamicToolLoader
      .loadAllDomains()
      .then(async (domains) => {
        const { updateAgentTools, applyAfterReplyStarts } =
          await import('../shared/tool-updater.js');
        const tools = dynamicToolLoader.getCurrentTools();
        log.info(
          { sessionId, domains, tools: Object.keys(tools).length, ms: Date.now() - catalogStarted },
          'TOOL_CATALOG_LOADED'
        );
        applyAfterReplyStarts(session as never, async () => {
          await updateAgentTools(now(agent) as never, tools as never, { silentMerge: true });
        });
      })
      .catch((error: unknown) =>
        log.warn({ sessionId, error: String(error) }, 'tool catalog load failed')
      );
  }
  return {
    onTranscript(transcript, isFinal) {
      const turnText = [...turnFinals, transcript].join(' ');
      if (isFinal) turnFinals.push(transcript);
      retrieval.onTranscript(turnText, isFinal);
    },
  };
}

/**
 * Turn understanding (TURN_UNDERSTANDING=shadow): a model reads caller turns; no transcript logged.
 */
export async function installTurnUnderstanding(
  session: Session,
  cleanupFunctions: Cleanup
): Promise<{ onTranscript(transcript: string, isFinal: boolean): void } | null> {
  const { understandingMode, TurnUnderstander, geminiUnderstand, setTurnUnderstander } =
    await import('../personas/turn-understanding.js');
  if (understandingMode() === 'off') return null;
  const [
    { callerMove },
    { callerVenting, callerLaughed },
    { mayNeedTool },
    { classifyBackchannelContext },
  ] = await Promise.all([
    import('../personas/turn-shape.js'),
    import('../personas/turn-extras.js'),
    import('../model-provider/fast-lane.js'),
    import('../integrations/backchannel-context.js'),
  ]);
  const understander = new TurnUnderstander(
    geminiUnderstand(),
    undefined,
    undefined,
    await promptOnCall(session)
  );
  setTurnUnderstander(session, understander);
  const reading = installTurnReading(session, cleanupFunctions); // schema v0.1 in the record
  const finals: string[] = [];
  const onState = (ev: unknown): void => {
    if ((ev as { newState?: string }).newState !== 'speaking') return;
    const turn = finals.join(' ').trim();
    finals.length = 0;
    if (!turn) return;
    const seen = understander.forTurn(turn);
    const u = seen?.result;
    const regex = {
      move: callerMove(turn),
      venting: callerVenting(turn),
      needsTool: mayNeedTool(turn),
      laughed: callerLaughed(turn),
      context: classifyBackchannelContext(turn),
    };
    reading.emit(
      {
        ready: Boolean(u),
        covered: seen ? Math.round(seen.covered * 100) / 100 : null,
        ageMs: seen?.ageMs ?? null,
        // Counts only: runs this turn, failures, last call latency, why unready.
        calls: understander.status(turn),
        words: turn.split(/\s+/).length,
        // Labels only: the model's free-text reaction can echo the caller's words.
        model: u ? { ...u, reaction: undefined, hasReaction: u.reaction !== null } : null,
        regex,
        agree: u
          ? {
              move: u.move === regex.move,
              venting: (u.mood === 'venting') === regex.venting,
              needsTool: u.needsTool === regex.needsTool,
              laughed: u.laughed === regex.laughed,
            }
          : null,
      },
      (record) => log.info(record, 'TURN_UNDERSTANDING')
    );
    understander.newTurn(turn);
  };
  session.on(voice.AgentSessionEventTypes.AgentStateChanged, onState);
  cleanupFunctions.push(() => {
    session.off(voice.AgentSessionEventTypes.AgentStateChanged, onState);
    setTurnUnderstander(session, null);
  });
  log.info({ mode: understandingMode() }, 'turn understanding on');
  return {
    onTranscript(transcript, isFinal) {
      const turn = [...finals, transcript].join(' ');
      if (isFinal) {
        finals.push(transcript);
        reading.onFinal(turn);
        void understander.settle(turn);
      } else understander.onTurnText(turn);
    },
  };
}

/** Everything that listens to the caller's words as they speak, behind one feed. */
export async function installTurnListeners(
  input: ToolRetrievalInput
): Promise<{ onTranscript(transcript: string, isFinal: boolean): void } | null> {
  rememberCallChannel(input.session, input.phone); // DIRECTOR_KNOWS_CHANNEL reads it
  // One REPLY_GAP line per caller turn (reply-gap.ts): the wait the caller hears.
  const { attachReplyGap, createLoopDelayProbe } = await import('../shared/reply-gap.js');
  const loop = createLoopDelayProbe();
  input.cleanupFunctions.push(
    attachReplyGap(
      input.session as never,
      (gap) => log.info({ sessionId: input.sessionId, ...gap }, 'REPLY_GAP'),
      loop
    ),
    () => loop.close()
  );
  // One TOOL_USAGE line per call: tool names and counts (tool-usage-log.ts).
  const { trackToolUsage } = await import('../shared/tool-usage-log.js');
  const { getAgentToolCount } = await import('../shared/tool-updater.js');
  input.cleanupFunctions.push(
    trackToolUsage(input.session as never, input.sessionId, () =>
      getAgentToolCount(now(input.agent) as never)
    )
  );
  // PAUSE_HOLD: a hesitant turn's reply waits out the pause (pause-hold-wiring.ts).
  const { installPauseHold } = await import('./pause-hold-wiring.js');
  await installPauseHold(input);
  const retrieval = await installToolRetrieval(input);
  const understanding = await installTurnUnderstanding(input.session, input.cleanupFunctions);
  const intent = (await import('../personas/internals-intent.js')).installInternalsIntent(input);
  const { installDualProcessCognition } = await import('../cognition/dual-process/runtime.js');
  const dualProcess = installDualProcessCognition({ ...input, executor: (await import('../cognition/dual-process/speculative-executor.js')).callToolsExecutor(input.session, () => input.dynamicToolLoader.getCurrentTools()) }); // prettier-ignore
  const { installNonBlockingToolsAndBridge } =
    await import('../cognition/dual-process/non-blocking-wiring.js');
  installNonBlockingToolsAndBridge(input);
  if (!retrieval && !understanding && !intent && !dualProcess) return null;
  return {
    onTranscript(transcript, isFinal) {
      retrieval?.onTranscript(transcript, isFinal);
      understanding?.onTranscript(transcript, isFinal);
      intent?.onTranscript(transcript, isFinal);
      dualProcess?.onTranscript(transcript, isFinal);
    },
  };
}

type ChatAgent = { chatCtx: { items: unknown[] } };

/** An agent, or a getter for the agent on the call now: read when used, so it follows swaps */
function now<A>(agent: A | (() => A)): A {
  return typeof agent === 'function' ? (agent as () => A)() : agent;
}

export interface DirectorNotesInput {
  session: Session;
  sessionId: string;
  userName: string | undefined;
  agent: ChatAgent | (() => ChatAgent);
  cleanupFunctions: Cleanup;
}

/**
 * The director: after each reply, the record of what Ferni has already told on
 * the call (unless TOLD_THIS_CALL=off) and, with DIRECTOR_NOTES=on, a model's
 * notes that nudge the next reply. Installs the wrap-up reading beside it.
 */
export async function installDirectorNotes(input: DirectorNotesInput): Promise<void> {
  const { session, sessionId, userName, agent, cleanupFunctions } = input;
  await installWrapUp(input);
  (await import('./ai-notice-wiring.js')).installAiNotice(input); // AI_NOTICE_SPOKEN repeat
  // DIRECTOR_SEES_SCENE: both are framed for the persona speaking, each line labelled.
  const { directorSeesScene } = await import('../personas/director-cast.js');
  const seesScene = directorSeesScene();
  const sceneSpeakers = seesScene ? await speakerLog(session, cleanupFunctions) : null;
  // The deliberator reads the call at the same moment the director does.
  await installDeliberation(input, sceneSpeakers);
  (await import('../cognition/whisper-bus/index.js')).installSilentWhisperBus({
    session,
    sessionId,
    cleanupFunctions,
  });
  const { directorNotesEnabled, Director, setDirector, linesFromChat } =
    await import('../personas/director-notes.js');
  const { toldThisCallEnabled } = await import('../personas/told-this-call.js');
  const writeNotes = directorNotesEnabled();
  if (!writeNotes && !toldThisCallEnabled()) return;
  // DIRECTOR_PERSONA_AWARE: after a handoff in one session, direct the persona on the call.
  const speakers = sceneSpeakers ?? (await speakerLog(session, cleanupFunctions));
  const { stageFor } = await import('../personas/director-scene.js');
  const director = new Director({
    sessionId,
    userName,
    writeNotes,
    speaking: speakers?.now,
    personaId: () => personaIdOf(session), // DIRECTOR_DIRECTS: directs from the persona's sheet
    channel: () => callChannelOf(session), // DIRECTOR_KNOWS_CHANNEL: app or phone
  });
  setDirector(session, director);
  // The director sees Ferni's tool calls as they start and finish (director-tool-state.ts).
  const { directorSeesTools, watchToolsForDirector } =
    await import('../personas/director-tool-state.js');
  if (writeNotes && directorSeesTools()) {
    cleanupFunctions.push(watchToolsForDirector(session as never, director.tools));
  }
  let spoke = false;
  const directorHandler = (ev: unknown): void => {
    const state = (ev as { newState?: string }).newState;
    if (state === 'speaking') spoke = true;
    if (state !== 'listening' || !spoke) return;
    spoke = false;
    const items = now(agent).chatCtx.items;
    // DIRECTOR_SEES_SCENE=on: who is speaking, the caller, their own life and the world now.
    const stage = seesScene ? stageFor(session, items, personaIdOf(session) ?? 'ferni') : undefined;
    void director.observe(linesFromChat(items as never, speakers?.by), stage);
  };
  session.on(voice.AgentSessionEventTypes.AgentStateChanged, directorHandler);
  cleanupFunctions.push(() => {
    session.off(voice.AgentSessionEventTypes.AgentStateChanged, directorHandler);
    setDirector(session, null);
  });
  log.info({ sessionId, writeNotes, toldThisCall: toldThisCallEnabled() }, 'director notes on');
}

/** WRAP_UP=on: after each reply, read what the call has settled so far. */
export async function installWrapUp(input: {
  session: Session;
  agent: ChatAgent | (() => ChatAgent);
  cleanupFunctions: Cleanup;
}): Promise<void> {
  const { session, agent, cleanupFunctions } = input;
  const { wrapUpEnabled, WrapUp, setWrapUp } = await import('../personas/wrap-up.js');
  if (!wrapUpEnabled()) return;
  const { linesFromChat } = await import('../personas/director-notes.js');
  const wrapUp = new WrapUp();
  setWrapUp(session, wrapUp);
  let spoke = false;
  const onState = (ev: unknown): void => {
    const state = (ev as { newState?: string }).newState;
    if (state === 'speaking') spoke = true;
    if (state !== 'listening' || !spoke) return;
    spoke = false;
    void wrapUp.observe(linesFromChat(now(agent).chatCtx.items as never));
  };
  session.on(voice.AgentSessionEventTypes.AgentStateChanged, onState);
  cleanupFunctions.push(() => {
    session.off(voice.AgentSessionEventTypes.AgentStateChanged, onState);
    setWrapUp(session, null);
  });
  log.info('wrap-up on');
}

/**
 * With DIRECTOR_PERSONA_AWARE=on, the understanding prompt names the persona
 * on the call now (a swap changes it); undefined when off.
 */
async function promptOnCall(session: Session): Promise<(() => string) | undefined> {
  const { directorPersonaAware, SpeakerLog } = await import('../personas/director-persona.js');
  if (!directorPersonaAware()) return undefined;
  const { understandingPrompt } = await import('../personas/turn-understanding.js');
  const { now } = new SpeakerLog(() => personaIdOf(session));
  return () => understandingPrompt(now());
}

function personaIdOf(session: Session): string | undefined {
  try {
    return (session.userData as { personaId?: string } | undefined)?.personaId;
  } catch {
    return undefined; // a session started without userData: Ferni
  }
}

/**
 * With DIRECTOR_PERSONA_AWARE=on, the log of which persona said each assistant
 * line, read from userData.personaId (a swap sets it); null when off.
 */
async function speakerLog(session: Session, cleanupFunctions: Cleanup): Promise<SpeakerLog | null> {
  const { directorPersonaAware, SpeakerLog } = await import('../personas/director-persona.js');
  const { directorSeesScene } = await import('../personas/director-cast.js');
  if (!directorPersonaAware() && !directorSeesScene()) return null;
  const speakers = new SpeakerLog(() => personaIdOf(session));
  session.on(voice.AgentSessionEventTypes.ConversationItemAdded, speakers.onItemAdded);
  cleanupFunctions.push(() => {
    session.off(voice.AgentSessionEventTypes.ConversationItemAdded, speakers.onItemAdded);
  });
  return speakers;
}

/** Background deliberation (DELIBERATION=on or DELIBERATOR_V2_ASYNC=on). */
async function installDeliberation(
  input: DirectorNotesInput,
  speakers: SpeakerLog | null = null
): Promise<void> {
  const { session, sessionId, userName, agent, cleanupFunctions } = input;
  const [{ deliberationEnabled, Deliberator, geminiThink, setDeliberator }, v2] = await Promise.all(
    [import('../personas/deliberation.js'), import('../cognition/dual-process/deliberator-v2.js')]
  );
  const v2Async = v2.deliberatorV2AsyncEnabled();
  if (!deliberationEnabled() && !v2Async) return;
  const { deliberationMode, MIND_NOTE_HEADER } =
    await import('../personas/deliberation-anticipate.js');
  const mode = deliberationMode();
  const [{ linesFromChat }, { understandingOfLastTurn }] = await Promise.all([
    import('../personas/director-notes.js'),
    import('../personas/turn-understanding.js'),
  ]);
  const deliberator = new Deliberator({ sessionId, userName, think: geminiThink(), mode, v2Async });
  setDeliberator(session, deliberator);
  if (v2Async) v2.attachDeliberatorAbort(session, () => deliberator.hold(), cleanupFunctions);
  let spoke = false;
  const onState = (ev: unknown): void => {
    const state = (ev as { newState?: string }).newState;
    if (state === 'speaking') spoke = true;
    if (state !== 'listening' || !spoke) return;
    spoke = false;
    const items = now(agent).chatCtx.items as Array<{ type?: string; textContent?: string }>;
    const note = [...items].reverse().find((i) => i.textContent?.startsWith(TURN_CONTEXT_HEADER));
    const memory = note?.textContent?.slice(TURN_CONTEXT_HEADER.length) ?? '';
    const mind = items.find((i) => i.textContent?.startsWith(MIND_NOTE_HEADER))?.textContent;
    void deliberator.observe(
      linesFromChat(items as never, speakers?.by),
      understandingOfLastTurn(session),
      memory,
      mind ?? '',
      personaIdOf(session) ?? 'ferni' // read with DIRECTOR_SEES_SCENE or DIRECTOR_DIRECTS on
    );
  };
  session.on(voice.AgentSessionEventTypes.AgentStateChanged, onState);
  cleanupFunctions.push(() => {
    session.off(voice.AgentSessionEventTypes.AgentStateChanged, onState);
    setDeliberator(session, null);
    log.info({ sessionId, ...deliberator.summary() }, 'DELIBERATION_SUMMARY');
  });
  log.info({ sessionId, mode }, 'deliberation on');
}

/** Record Ferni's side of the conversation to the thread (user turns are recorded elsewhere). */
export function recordAssistantTurns(
  session: Session,
  sessionId: string,
  personaId: string,
  userData: unknown,
  cleanupFunctions: Cleanup
): void {
  const assistantHandler = assistantTranscriptHandler(
    () => {
      const ud = userData as { userId?: string; personaId?: string; threadId?: string };
      return {
        userId: ud.userId,
        sessionId,
        personaId: ud.personaId ?? personaId,
        threadId: ud.threadId,
      };
    },
    async (o) => {
      const { recordAgentMessage } =
        await import('../../services/conversation-thread/thread-recorder.js');
      await recordAgentMessage({ ...o, personaId: o.personaId as PersonaId });
    }
  );
  session.on(voice.AgentSessionEventTypes.ConversationItemAdded, assistantHandler);
  cleanupFunctions.push(() => {
    session.off?.(voice.AgentSessionEventTypes.ConversationItemAdded, assistantHandler);
  });
}
