/**
 * Tool intelligence event ring buffer shared between L3 tool orchestration and
 * L5 observability routes.
 */

import { createLogger } from './safe-logger.js';

const log = createLogger({ module: 'ToolIntelligenceEvents' });

export interface ToolIntelligenceEvent {
  type: string;
  data: Record<string, unknown>;
  timestamp: string;
}

const toolIntelligenceEvents: ToolIntelligenceEvent[] = [];
const MAX_TOOL_INTELLIGENCE_EVENTS = 100;

/**
 * Emit a tool intelligence event for monitoring/debugging.
 */
export function emitToolIntelligenceEvent(type: string, data: Record<string, unknown>): void {
  const event: ToolIntelligenceEvent = {
    type,
    data,
    timestamp: new Date().toISOString(),
  };

  toolIntelligenceEvents.push(event);
  if (toolIntelligenceEvents.length > MAX_TOOL_INTELLIGENCE_EVENTS) {
    toolIntelligenceEvents.shift();
  }

  log.debug({ type, ...data }, `🧠 Tool intelligence: ${type}`);
}

/**
 * Get recent tool intelligence events.
 */
export function getToolIntelligenceEvents(limit = 50): ToolIntelligenceEvent[] {
  return toolIntelligenceEvents.slice(-limit);
}
