/**
 * Circuit Breaker Pattern
 *
 * Prevents cascading failures by "tripping" after repeated failures
 * and allowing the system to recover gracefully.
 *
 * States:
 * - CLOSED: Normal operation, requests flow through
 * - OPEN: Circuit tripped, requests fail immediately
 * - HALF_OPEN: Testing if service recovered
 *
 * Integrations (auto-wired):
 * - Alerting: Slack/email on state changes
 * - Metrics: GCP Cloud Monitoring export
 * - Anomaly Detection: Predictive failure prevention
 */

import { flagOn } from '../../config/env-flag.js';
import {
  CircuitBreaker as SharedCircuitBreaker,
  CircuitOpenError,
  type CircuitState as SharedState,
} from '../../utils/circuit-breaker.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'circuit-breaker' });

// Lazy imports to avoid circular dependencies
let alertingHandler:
  | ((name: string, oldState: CircuitState, newState: CircuitState, stats?: CircuitStats) => void)
  | null = null;
let metricsHandler:
  ((name: string, oldState: CircuitState, newState: CircuitState) => void) | null = null;

// Initialize integrations lazily
async function initializeIntegrations(): Promise<void> {
  if (alertingHandler && metricsHandler) return;

  try {
    // Load alerting
    const { handleCircuitStateChange } = await import('./circuit-alerting.js');
    alertingHandler = (name, oldState, newState, stats) => {
      handleCircuitStateChange(name, oldState, newState, {
        failures: stats?.failures,
        successRate: stats?.totalRequests
          ? `${((stats.totalSuccesses / stats.totalRequests) * 100).toFixed(1)}%`
          : undefined,
      }).catch((error: unknown) => {
        log.warn({ circuitName: name, error: String(error) }, 'Circuit alert failed');
      });
    };
  } catch {
    // Alerting not available
  }

  try {
    // Load metrics
    const { recordStateChange, recordCircuitState } = await import('./cloud-metrics.js');
    metricsHandler = (name, oldState, newState) => {
      recordStateChange(name, oldState, newState);
      recordCircuitState(name, newState);
    };
  } catch {
    // Metrics not available
  }
}

// Trigger initialization (non-blocking)
initializeIntegrations().catch((err) => {
  log.warn({ error: String(err) }, 'Circuit breaker integrations init failed (non-critical)');
});

export type CircuitState = 'closed' | 'open' | 'half_open';

export interface CircuitBreakerOptions {
  /** Number of failures before opening circuit (default: 5) */
  failureThreshold?: number;
  /** Time in ms to wait before trying half-open (default: 30000) */
  recoveryTimeout?: number;
  /** Number of successes needed to close circuit from half-open (default: 2) */
  successThreshold?: number;
  /** Time window in ms for counting failures (default: 60000) */
  failureWindow?: number;
  /** Callback when circuit state changes */
  onStateChange?: (name: string, oldState: CircuitState, newState: CircuitState) => void;
}

interface CircuitStats {
  state: CircuitState;
  failures: number;
  successes: number;
  lastFailureTime: number | null;
  lastStateChange: number;
  totalRequests: number;
  totalFailures: number;
  totalSuccesses: number;
}

export class CircuitBreakerError extends Error {
  constructor(
    public readonly circuitName: string,
    public readonly state: CircuitState
  ) {
    super(`Circuit "${circuitName}" is ${state}`);
    this.name = 'CircuitBreakerError';
  }
}

const fromShared = (state: SharedState): CircuitState =>
  state === 'half-open' ? 'half_open' : state;

export class CircuitBreaker {
  private stats: CircuitStats;
  private failureTimestamps: number[] = [];
  /** With CIRCUIT_ONE_CLASS on, the shared utils breaker does the counting and this class only adapts it. */
  private readonly shared?: SharedCircuitBreaker;

  constructor(
    public readonly name: string,
    private options: Required<CircuitBreakerOptions>
  ) {
    this.stats = {
      state: 'closed',
      failures: 0,
      successes: 0,
      lastFailureTime: null,
      lastStateChange: Date.now(),
      totalRequests: 0,
      totalFailures: 0,
      totalSuccesses: 0,
    };
    if (flagOn('CIRCUIT_ONE_CLASS')) {
      this.shared = new SharedCircuitBreaker(name, {
        failureThreshold: options.failureThreshold,
        resetTimeout: options.recoveryTimeout,
        successThreshold: options.successThreshold,
        failureWindowMs: options.failureWindow,
        halfOpenStartsFresh: true,
        onStateChange: (from, to) => this.announce(fromShared(from), fromShared(to)),
      });
    }
  }

  get state(): CircuitState {
    return this.getStats().state;
  }

  get isOpen(): boolean {
    return this.state === 'open';
  }

  get isClosed(): boolean {
    return this.state === 'closed';
  }

  /**
   * Execute an operation through the circuit breaker
   */
  async execute<T>(operation: () => Promise<T>): Promise<T> {
    if (this.shared) {
      try {
        return await this.shared.execute(operation);
      } catch (error) {
        if (error instanceof CircuitOpenError) throw new CircuitBreakerError(this.name, 'open');
        throw error;
      }
    }
    this.stats.totalRequests++;

    // Check if circuit should transition from open to half-open
    if (this.stats.state === 'open') {
      const timeSinceLastFailure = Date.now() - (this.stats.lastFailureTime || 0);
      if (timeSinceLastFailure >= this.options.recoveryTimeout) {
        this.transitionTo('half_open');
      } else {
        throw new CircuitBreakerError(this.name, 'open');
      }
    }

    try {
      const result = await operation();
      this.recordSuccess();
      return result;
    } catch (error) {
      this.recordFailure();
      throw error;
    }
  }

  /**
   * Record a successful operation
   */
  private recordSuccess(): void {
    this.stats.totalSuccesses++;

    if (this.stats.state === 'half_open') {
      this.stats.successes++;
      if (this.stats.successes >= this.options.successThreshold) {
        this.transitionTo('closed');
      }
    } else if (this.stats.state === 'closed') {
      // Reset failure count on success in closed state
      this.stats.failures = 0;
      this.failureTimestamps = [];
    }
  }

  /**
   * Record a failed operation
   */
  private recordFailure(): void {
    this.stats.totalFailures++;
    this.stats.lastFailureTime = Date.now();

    if (this.stats.state === 'half_open') {
      // Any failure in half-open goes back to open
      this.transitionTo('open');
    } else if (this.stats.state === 'closed') {
      // Track failure in window
      const now = Date.now();
      this.failureTimestamps.push(now);

      // Remove old failures outside window
      const windowStart = now - this.options.failureWindow;
      this.failureTimestamps = this.failureTimestamps.filter((t) => t >= windowStart);

      this.stats.failures = this.failureTimestamps.length;

      if (this.stats.failures >= this.options.failureThreshold) {
        this.transitionTo('open');
      }
    }
  }

  /**
   * Transition to a new state
   */
  private transitionTo(newState: CircuitState): void {
    const oldState = this.stats.state;
    if (oldState === newState) return;

    this.stats.state = newState;
    this.stats.lastStateChange = Date.now();

    // Reset counters on state change
    if (newState === 'half_open') {
      this.stats.successes = 0;
    } else if (newState === 'closed') {
      this.stats.failures = 0;
      this.stats.successes = 0;
      this.failureTimestamps = [];
    }

    this.announce(oldState, newState);
  }

  /** Log, callback, alert and metric for one state change, whichever class counted it. */
  private announce(oldState: CircuitState, newState: CircuitState): void {
    log.info(
      { circuitName: this.name, oldState, newState },
      `Circuit breaker state change: ${oldState} → ${newState}`
    );

    // Custom callback
    if (this.options.onStateChange) {
      this.options.onStateChange(this.name, oldState, newState);
    }

    // Auto-wired integrations (non-blocking)
    const stats = this.getStats();

    // Send alerts for significant state changes
    if (alertingHandler) {
      try {
        alertingHandler(this.name, oldState, newState, stats);
      } catch {
        // Don't let alerting failures affect circuit operation
      }
    }

    // Record metrics
    if (metricsHandler) {
      try {
        metricsHandler(this.name, oldState, newState);
      } catch {
        // Don't let metrics failures affect circuit operation
      }
    }
  }

  /**
   * Get circuit statistics
   */
  getStats(): CircuitStats & { name: string } {
    if (!this.shared) return { name: this.name, ...this.stats };
    const s = this.shared.getStats();
    const state = fromShared(s.state);
    return {
      name: this.name,
      state,
      failures: s.failures,
      // The shared class also counts successes while closed; this class only counts half-open ones.
      successes: state === 'half_open' ? s.successes : 0,
      lastFailureTime: s.lastFailure?.getTime() ?? null,
      lastStateChange: s.lastStateChange,
      totalRequests: s.totalCalls,
      totalFailures: s.totalFailures,
      totalSuccesses: s.totalSuccesses,
    };
  }

  /**
   * Manually reset the circuit to closed state
   */
  reset(): void {
    // Resetting a closed circuit changes nothing here (failures so far still count), as before.
    if (this.shared) {
      if (this.state !== 'closed') this.shared.reset();
    } else this.transitionTo('closed');
  }

  /**
   * Manually trip the circuit to open state
   */
  trip(): void {
    if (this.shared) this.shared.trip();
    else this.transitionTo('open');
  }
}

// Registry of circuit breakers
const circuits = new Map<string, CircuitBreaker>();

/**
 * Create or get a circuit breaker by name
 */
export function createCircuitBreaker(
  name: string,
  options: CircuitBreakerOptions = {}
): CircuitBreaker {
  if (circuits.has(name)) {
    return circuits.get(name)!;
  }

  const circuit = new CircuitBreaker(name, {
    failureThreshold: options.failureThreshold ?? 5,
    recoveryTimeout: options.recoveryTimeout ?? 30000,
    successThreshold: options.successThreshold ?? 2,
    failureWindow: options.failureWindow ?? 60000,
    onStateChange:
      options.onStateChange ??
      ((n, o, s) => {
        // Default: log to e2e diagnostics if available
        process.stderr.write(`[circuit-breaker] ${n}: ${o} → ${s}\n`);
      }),
  });

  circuits.set(name, circuit);
  return circuit;
}

/**
 * Get all circuit breaker stats
 */
export function getAllCircuitStats(): Array<CircuitStats & { name: string }> {
  return Array.from(circuits.values()).map((c) => c.getStats());
}
