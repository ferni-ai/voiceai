/**
 * A request that must go to the main model, never the fast lane (fast-lane.ts).
 *
 * The router sees only the request, not the call, and reads the caller's words. A crisis turn
 * can read as chit-chat there while the crisis gate knows the call is at risk (dev, fast lane
 * on: flash-lite answered most crisis-guided turns). The gate decides (crisis-gate.ts
 * gatedReply); llmNode marks the request it sends (withLane, ferni-agent.ts), and the router
 * and the turn receipt read the mark. Kept by object, so a mark lives exactly as long as its
 * request: a copy of it is unmarked, so mark the request last, after any copy (llmNode).
 *
 * @module agents/model-provider/lane-request
 */

/** How the crisis gate asks for one reply (gatedReply's model). */
export interface ReplyLane {
  mainLane: boolean;
}

const marked = new WeakSet<object>();

/** The request, marked for the main model when the gate asked for it. */
export function withLane<T extends object>(request: T, lane: ReplyLane | undefined): T {
  if (lane?.mainLane) marked.add(request);
  return request;
}

/** Whether this request was marked for the main model. */
export function mainLaneRequired(request: object): boolean {
  return marked.has(request);
}
