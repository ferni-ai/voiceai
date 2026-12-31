/**
 * Tool Result
 *
 * The standard result shape a tool returns, and its two constructors.
 *
 * This module imports nothing at runtime, so a tool can build a result
 * without loading tool-wrapper.ts (which pulls in self-healing and, through
 * it, the speech graph). tool-wrapper.ts re-exports everything here.
 */

import type { ToolDomain } from '../registry/types.js';

/**
 * Standard Result type for tool returns
 */
export type ToolResult<T = unknown> =
  | { success: true; data: T; metadata?: ToolResultMetadata }
  | { success: false; error: string; code?: string; metadata?: ToolResultMetadata };

export interface ToolResultMetadata {
  executionTimeMs?: number;
  toolId?: string;
  domain?: ToolDomain;
  timestamp?: string;
}

/**
 * Create a success result
 */
export function success<T>(data: T, metadata?: ToolResultMetadata): ToolResult<T> {
  return { success: true, data, metadata };
}

/**
 * Create an error result
 */
export function failure(
  error: string,
  code?: string,
  metadata?: ToolResultMetadata
): ToolResult<never> {
  return { success: false, error, code, metadata };
}
