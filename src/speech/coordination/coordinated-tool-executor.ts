/**
 * Tool timing database: learned per-tool durations, used to decide whether a
 * tool is slow enough to need an acknowledgment.
 *
 * @module speech/coordination/coordinated-tool-executor
 */

import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'coordinated-tool-executor' });

// ============================================================================
// TOOL TIMING DATABASE
// Learned from real execution times, not hardcoded
// ============================================================================

interface ToolTimingStats {
  avgDurationMs: number;
  sampleCount: number;
  p95DurationMs: number;
  lastUpdated: number;
}

const toolTimings = new Map<string, ToolTimingStats>();
const toolDurations = new Map<string, number[]>(); // For calculating percentiles

// Initial estimates (will be overwritten by learned values)
const INITIAL_ESTIMATES: Record<string, number> = {
  // Fast tools (<500ms typically)
  speak: 100,
  handoff: 200,
  memory: 300,
  // Medium tools (500-2000ms)
  playmusic: 1000,
  weather: 1500,
  calendar: 1200,
  // Slow tools (2000ms+)
  news: 3000,
  search: 2500,
  finance: 2800,
};

/**
 * Get estimated duration for a tool (learned or initial)
 */
export function getEstimatedDuration(toolId: string): number {
  const stats = toolTimings.get(toolId.toLowerCase());
  if (stats && stats.sampleCount >= 3) {
    // Use p95 for acknowledgment decisions (be conservative)
    return stats.p95DurationMs;
  }

  // Check initial estimates
  const lower = toolId.toLowerCase();
  for (const [key, estimate] of Object.entries(INITIAL_ESTIMATES)) {
    if (lower.includes(key)) {
      return estimate;
    }
  }

  return 1500; // Default estimate
}

/**
 * Record actual tool execution time for learning
 */
export function recordToolDuration(toolId: string, durationMs: number): void {
  const key = toolId.toLowerCase();

  // Track durations for percentile calculation
  let durations = toolDurations.get(key);
  if (!durations) {
    durations = [];
    toolDurations.set(key, durations);
  }
  durations.push(durationMs);

  // Keep last 50 samples
  if (durations.length > 50) {
    durations.shift();
  }

  // Calculate stats
  const sorted = [...durations].sort((a, b) => a - b);
  const avg = durations.reduce((a, b) => a + b, 0) / durations.length;
  const p95Index = Math.floor(sorted.length * 0.95);
  const p95 = sorted[p95Index] ?? sorted[sorted.length - 1];

  toolTimings.set(key, {
    avgDurationMs: avg,
    sampleCount: durations.length,
    p95DurationMs: p95,
    lastUpdated: Date.now(),
  });

  log.debug({ toolId, durationMs, avg, p95, samples: durations.length }, 'Tool timing recorded');
}

// ============================================================================
// SLOW TOOL DETECTION (Replaces hardcoded list)
// ============================================================================

/**
 * Determine if a tool is "slow" (needs acknowledgment).
 * INTELLIGENT: Based on learned timing, not hardcoded list.
 */
export function isSlowTool(toolId: string): boolean {
  const estimate = getEstimatedDuration(toolId);
  // Tools taking >1s typically need acknowledgment
  return estimate > 1000;
}

/**
 * Get tool timing stats for debugging
 */
export function getToolTimingStats(): Map<string, ToolTimingStats> {
  return new Map(toolTimings);
}
