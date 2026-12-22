/**
 * Synthetic E2E test runner and suite orchestration.
 *
 * @module cli/commands/synthetic-e2e/runner
 */

import type { GoogleGenAI } from '@google/genai';
import { createLogger } from '../../../utils/safe-logger.js';
import {
  registerHandoffExecutors,
  registerMemoryExecutors,
  registerWeatherAndMusicExecutors,
} from './executors-core.js';
import {
  registerCoachingExecutors,
  registerSocialExecutors,
  registerWellnessAndHomeExecutors,
} from './executors-life.js';
import {
  registerCalendarAndCommExecutors,
  registerHabitsAndFinanceExecutors,
  registerResearchAndLifeExecutors,
} from './executors-productivity.js';
import { SyntheticLlmClient } from './llm-client.js';
import { rateLimit } from './rate-limiter.js';
import {
  buildTestReport,
  printReportSummary,
  printTestOutcome,
  saveTestReport,
} from './reporter.js';
import type {
  SimpleFunctionDeclaration,
  SyntheticTestCase,
  SyntheticTestCategory,
  SyntheticTestOptions,
  TestReport,
  TestResult,
  ToolExecutor,
} from './types.js';

const log = createLogger({ module: 'SyntheticE2E' });

const SPOKE_PATTERNS = [
  /let me (?:connect|transfer|put|play|check|get)/i,
  /i'll (?:connect|transfer|put|play|check|get)/i,
  /i'm going to (?:connect|transfer|put|play|check)/i,
];

const CATEGORY_ORDER: readonly SyntheticTestCategory[] = [
  'weather',
  'music',
  'storage',
  'retrieve',
  'memory',
  'predict',
  'backchannel',
  'handoff',
  'crisis',
  'calendar',
  'communication',
  'habits',
  'finance',
  'research',
  'lifeplanning',
  'wisdom',
  'contacts',
  'telephony',
  'health',
  'home',
  'grief',
  'career',
  'decisions',
];

export function createToolExecutors(extraExecutors: ToolExecutor[]): Map<string, ToolExecutor> {
  const executors = new Map<string, ToolExecutor>();
  registerWeatherAndMusicExecutors(executors);
  registerMemoryExecutors(executors);
  for (const executor of extraExecutors) {
    executors.set(executor.name, executor);
  }
  registerCalendarAndCommExecutors(executors);
  registerHabitsAndFinanceExecutors(executors);
  registerResearchAndLifeExecutors(executors);
  registerSocialExecutors(executors);
  registerWellnessAndHomeExecutors(executors);
  registerCoachingExecutors(executors);
  registerHandoffExecutors(executors);
  return executors;
}

export interface SuiteConfig {
  tools: SimpleFunctionDeclaration[];
  systemPrompt: string;
  scenarioGroups: Record<SyntheticTestCategory, SyntheticTestCase[]>;
  extraExecutors: ToolExecutor[];
  createDeveloperGenAI: (apiKey: string) => GoogleGenAI;
}

export class SyntheticE2ETester {
  private llmClient: SyntheticLlmClient;
  private toolExecutors = new Map<string, ToolExecutor>();
  private extraExecutors: ToolExecutor[];

  constructor(config: Omit<SuiteConfig, 'scenarioGroups'>) {
    this.extraExecutors = config.extraExecutors;
    this.llmClient = new SyntheticLlmClient({
      tools: config.tools,
      systemPrompt: config.systemPrompt,
      createDeveloperGenAI: config.createDeveloperGenAI,
    });
  }

  initialize(): void {
    this.toolExecutors = createToolExecutors(this.extraExecutors);
    log.info({ executorCount: this.toolExecutors.size }, 'Tool executors initialized');
  }

  async runTest(testCase: SyntheticTestCase, executeTools = false): Promise<TestResult> {
    const startTime = Date.now();

    try {
      await rateLimit();

      const promptText = testCase.context
        ? `[Memory Context: ${testCase.context}]\n\nUser: ${testCase.probe}`
        : testCase.probe;

      const result = await this.llmClient.generateContent(promptText);
      const latencyMs = Date.now() - startTime;

      const actualTool: string | null = result.functionCall?.name ?? null;
      const toolArgs: Record<string, unknown> = result.functionCall?.args ?? {};
      const responseText = result.text ?? '';

      const spokeInsteadOfCalling = SPOKE_PATTERNS.some((p) => p.test(responseText));
      const expectedNoTool = testCase.expectedTool === '';
      const validTools = [testCase.expectedTool, ...(testCase.allowedTools ?? [])];
      const routingCorrect = expectedNoTool
        ? actualTool === null
        : actualTool !== null && validTools.includes(actualTool);

      const execution = await this.maybeExecuteTool(testCase, executeTools, actualTool, toolArgs);
      const routingPassed = routingCorrect && !spokeInsteadOfCalling;
      const executionPassed = !execution || (execution.validation?.valid ?? true);

      return {
        testId: testCase.id,
        category: testCase.category,
        passed: routingPassed && executionPassed,
        routing: {
          expectedTool: testCase.expectedTool || '(none)',
          actualTool,
          correct: routingCorrect,
          spokeInsteadOfCalling,
        },
        execution,
        latencyMs,
      };
    } catch (error) {
      return {
        testId: testCase.id,
        category: testCase.category,
        passed: false,
        routing: {
          expectedTool: testCase.expectedTool || '(none)',
          actualTool: null,
          correct: false,
          spokeInsteadOfCalling: false,
        },
        latencyMs: Date.now() - startTime,
        error: String(error),
      };
    }
  }

  private async maybeExecuteTool(
    testCase: SyntheticTestCase,
    executeTools: boolean,
    actualTool: string | null,
    toolArgs: Record<string, unknown>
  ): Promise<TestResult['execution']> {
    if (!executeTools || !actualTool) {
      return undefined;
    }
    const executor = this.toolExecutors.get(actualTool);
    if (!executor) {
      return undefined;
    }
    const execStart = Date.now();
    const execResult = await executor.execute(toolArgs);
    const validation = testCase.validateResult?.(execResult) ?? null;

    return {
      called: true,
      result: execResult,
      validation,
      durationMs: Date.now() - execStart,
    };
  }

  generateReport(results: TestResult[]): TestReport {
    return buildTestReport(results);
  }
}

export function selectTests(
  options: SyntheticTestOptions,
  scenarioGroups: Record<SyntheticTestCategory, SyntheticTestCase[]>
): SyntheticTestCase[] {
  const anyCategory = CATEGORY_ORDER.some((cat) => Boolean(options[cat]));
  const runAll = !anyCategory;

  let tests: SyntheticTestCase[] = [];
  for (const cat of CATEGORY_ORDER) {
    if (runAll || options[cat]) {
      tests.push(...scenarioGroups[cat]);
    }
  }

  if (options.critical) {
    tests = tests.filter((t) => t.critical);
  }
  return tests;
}

export async function executeSyntheticSuite(
  options: SyntheticTestOptions,
  config: SuiteConfig
): Promise<number> {
  console.log('\n🧪 Ferni Synthetic E2E Testing');
  console.log('═'.repeat(60));
  console.log('Testing: LLM Routing + Tool Execution + Data Validation\n');

  const tester = new SyntheticE2ETester(config);
  tester.initialize();

  const tests = selectTests(options, config.scenarioGroups);
  console.log(`Running ${tests.length} tests (execute tools: ${options.execute ? 'yes' : 'no'})\n`);

  const results: TestResult[] = [];
  for (const test of tests) {
    process.stdout.write(`  ${test.critical ? '🔴' : '⚪'} ${test.id}... `);
    const result = await tester.runTest(test, options.execute);
    results.push(result);
    printTestOutcome(result, Boolean(options.verbose));
  }

  const report = tester.generateReport(results);
  printReportSummary(report);

  if (options.report) {
    await saveTestReport(report);
  }

  return report.summary.failed > 0 ? 1 : 0;
}
