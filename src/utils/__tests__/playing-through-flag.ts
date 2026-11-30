import { effectiveAgentState } from '../playing-through.js';

/**
 * Whether the playing-through flag is set on this session, read the way a consumer reads it:
 * with the SDK saying 'listening', effectiveAgentState says 'speaking' only while the flag is up.
 * The session's own state is put back, so a row can ask in any state without changing it.
 */
export function flagIsSet(session: { agentState?: string }): boolean {
  const was = session.agentState;
  session.agentState = 'listening';
  try {
    return effectiveAgentState(session) === 'speaking';
  } finally {
    session.agentState = was;
  }
}
