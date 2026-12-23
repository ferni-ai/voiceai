/**
 * Shared types for the Synthetic E2E testing framework.
 *
 * @module cli/commands/synthetic-e2e/types
 */

export type SyntheticTestCategory =
  | 'weather'
  | 'music'
  | 'storage'
  | 'retrieve'
  | 'memory'
  | 'predict'
  | 'backchannel'
  | 'handoff'
  | 'crisis'
  | 'calendar'
  | 'communication'
  | 'habits'
  | 'finance'
  | 'research'
  | 'lifeplanning'
  | 'wisdom'
  | 'contacts'
  | 'telephony'
  | 'health'
  | 'home'
  | 'grief'
  | 'career'
  | 'decisions';

export interface ValidationResult {
  valid: boolean;
  message: string;
  details?: Record<string, unknown>;
}

export interface SyntheticTestCase {
  id: string;
  category: SyntheticTestCategory;
  probe: string;
  expectedTool: string;
  /** Alternative valid tools - if any of these are called, test passes */
  allowedTools?: string[];
  expectedArgs?: Record<string, string>;
  validateResult?: (result: unknown) => ValidationResult;
  critical: boolean;
  description: string;
  /** For multi-step tests, context from previous steps */
  context?: string;
}

export interface TestResult {
  testId: string;
  category: string;
  passed: boolean;
  routing: {
    expectedTool: string;
    actualTool: string | null;
    correct: boolean;
    spokeInsteadOfCalling: boolean;
  };
  execution?: {
    called: boolean;
    result: unknown;
    validation: ValidationResult | null;
    durationMs: number;
  };
  latencyMs: number;
  error?: string;
}

export interface TestReport {
  timestamp: string;
  environment: 'local' | 'production';
  summary: {
    total: number;
    passed: number;
    failed: number;
    byCategory: Record<string, { passed: number; failed: number }>;
  };
  results: TestResult[];
  recommendations: string[];
}

export interface SimpleFunctionDeclaration {
  name: string;
  description: string;
  parameters: {
    type: string;
    properties: Record<string, { type: string; description: string }>;
    required?: string[];
  };
}

export interface ToolExecutor {
  name: string;
  execute: (args: Record<string, unknown>) => Promise<unknown>;
}

export interface GenerateContentResult {
  functionCall?: { name: string; args: Record<string, unknown> };
  text?: string;
}

export interface SyntheticTestOptions {
  // Original categories
  weather?: boolean;
  music?: boolean;
  storage?: boolean;
  retrieve?: boolean;
  memory?: boolean;
  predict?: boolean;
  backchannel?: boolean;
  handoff?: boolean;
  // New domain categories
  crisis?: boolean;
  calendar?: boolean;
  communication?: boolean;
  habits?: boolean;
  finance?: boolean;
  research?: boolean;
  lifeplanning?: boolean;
  wisdom?: boolean;
  contacts?: boolean;
  telephony?: boolean;
  health?: boolean;
  home?: boolean;
  grief?: boolean;
  career?: boolean;
  decisions?: boolean;
  // Global options
  production?: boolean;
  verbose?: boolean;
  execute?: boolean; // Actually execute tools, not just test routing
  report?: boolean;
  /** Run only critical tests */
  critical?: boolean;
}
