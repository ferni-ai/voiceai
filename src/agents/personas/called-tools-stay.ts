/**
 * TOOLS_CALLED_STAY (off by default): a tool offered for one turn (TOOLS_SAME_TURN) that the
 * model called joins the agent's own tools, so what it returned stays in the chat history.
 *
 * LiveKit keeps a tool's call and output in the chat context only while the agent holds that
 * tool: Agent.updateChatCtx and updateTools copy the history with the agent's tool context, and
 * ChatContext.copy({ toolCtx }) drops every function_call and function_call_output whose tool
 * the context lacks. Turn intelligence updates the chat context every turn. Same-turn tools
 * reach only the reply's tool context, and with PERSONA_TOOLSETS the agent's set is fixed
 * (updateAgentTools ignores offers), so a same-turn tool's result was gone by the next turn.
 * Dev nightly recall 2026-12-15: callStatus read six calls, a reminder and an email on the
 * first question; from turn 3 the prompt held none of it (2,790 chars of tool history the
 * night before, flag off, kept to turn 12), and Ferni denied the email and the reminder.
 *
 * Only tools the model actually called are kept, so the set grows by what the call used.
 *
 * @module agents/personas/called-tools-stay
 */
import { llm } from '@livekit/agents';
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'CalledToolsStay' });

/** The slice of a voice.Agent this uses. */
interface ToolHolder {
  toolCtx: llm.ToolContext;
  updateTools: (tools: never) => Promise<void>;
}

/** Per agent: the tools same-turn picks gave its replies, by name (already policy-filtered). */
const offered = new WeakMap<object, Map<string, unknown>>();

export function calledToolsStayEnabled(env: Env = process.env): boolean {
  return flagOn('TOOLS_CALLED_STAY', env);
}

/** withSameTurnTools: these tools reached a reply of this agent's. */
export function rememberOfferedTools(agent: object, tools: ReadonlyArray<[string, unknown]>): void {
  if (!calledToolsStayEnabled() || tools.length === 0) return;
  const known = offered.get(agent) ?? new Map<string, unknown>();
  for (const [name, tool] of tools) known.set(name, tool);
  offered.set(agent, known);
}

/**
 * Give the agent the tools it was offered for a turn and called, so their history survives the
 * next chat-context update. Returns the names added.
 */
export async function keepCalledTools(
  agent: ToolHolder | undefined,
  called: readonly string[]
): Promise<string[]> {
  if (!agent || !calledToolsStayEnabled()) return [];
  const known = offered.get(agent);
  if (!known) return [];
  const own = agent.toolCtx.functionTools;
  const names = [...new Set(called)].filter((name) => !(name in own) && known.has(name));
  if (names.length === 0) return [];
  // Named as the reply's tool context names them (withSameTurnTools).
  const picked = Object.fromEntries(names.map((name) => [name, known.get(name)]));
  const added = llm.toToolContext(picked as never).tools;
  await agent.updateTools([...agent.toolCtx.tools, ...added] as never);
  log.info(
    { kept: names, toolCount: Object.keys(agent.toolCtx.functionTools).length },
    'TOOLS_CALLED_STAY'
  );
  return names;
}

/** function_tools_executed: the tools that ran, kept on the agent on the call now. */
export function calledToolsListener(session: { currentAgent?: unknown }) {
  return (ev: unknown): void => {
    const calls = (ev as { functionCalls?: Array<{ name?: string }> } | undefined)?.functionCalls;
    const names = (calls ?? []).map((c) => c.name ?? '').filter(Boolean);
    if (names.length === 0) return;
    keepCalledTools(session.currentAgent as ToolHolder | undefined, names).catch((error: unknown) =>
      log.warn({ error: String(error) }, 'Called tools not kept; their results leave the history')
    );
  };
}
