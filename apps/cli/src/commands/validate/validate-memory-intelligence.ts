/**
 * Memory Intelligence Validation CLI
 *
 * Tests the Memory Intelligence system components:
 * - Timing rules (blocking and triggering conditions)
 * - Phrasing generation (persona voice, warmth)
 * - Response tracking and preference learning
 * - Full pipeline integration
 *
 * Usage:
 *   ferni validate memory-intelligence           # Full validation
 *   ferni validate memory-intelligence timing    # Test timing rules only
 *   ferni validate memory-intelligence phrasing  # Test phrasing generation
 *   ferni validate memory-intelligence learning  # Test preference learning
 *   ferni validate memory-intelligence e2e       # Full pipeline test
 *
 * @module cli/commands/validate/validate-memory-intelligence
 */

// ============================================================================
// COLORS & STYLING
// ============================================================================

const colors = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  magenta: '\x1b[35m',
};

const icons = {
  success: '✓',
  error: '✗',
  warning: '⚠',
  info: 'ℹ',
  brain: '🧠',
  timing: '⏱️',
  voice: '🎙️',
  learning: '📚',
  test: '🧪',
};

const log = {
  info: (msg: string) => console.log(`${colors.cyan}${icons.info}${colors.reset} ${msg}`),
  success: (msg: string) => console.log(`${colors.green}${icons.success}${colors.reset} ${msg}`),
  warn: (msg: string) => console.log(`${colors.yellow}${icons.warning}${colors.reset} ${msg}`),
  error: (msg: string) => console.log(`${colors.red}${icons.error}${colors.reset} ${msg}`),
  step: (msg: string) => console.log(`  ${colors.dim}→${colors.reset} ${msg}`),
  header: (msg: string) =>
    console.log(`\n${colors.bold}${colors.cyan}━━━ ${msg} ━━━${colors.reset}\n`),
};

// ============================================================================
// TYPES
// ============================================================================

interface ValidationResult {
  name: string;
  passed: boolean;
  message: string;
  details?: string;
}

interface ValidationReport {
  section: string;
  results: ValidationResult[];
  summary: {
    total: number;
    passed: number;
    failed: number;
    passRate: number;
  };
}

// ============================================================================
// TIMING VALIDATION
// ============================================================================

async function validateTiming(): Promise<ValidationResult[]> {
  log.header(`${icons.timing} Timing Rules Validation`);

  const results: ValidationResult[] = [];

  try {
    const { TimingEngine } = await import('../../../../../src/intelligence/memory-intelligence/timing/timing-engine.js');
    const { BASE_USER_STATE: baseUserState, createTestMemory, createTurnContext: makeTurnContext } = await import('./memory-intelligence-fixtures.js');
    const engine = new TimingEngine();
    const baseMemory = createTestMemory();

    // Test 1: Blocking rule - Crisis detected
    const crisisDecision = await engine.shouldSurface(baseMemory, makeTurnContext({ userText: 'I feel so hopeless', crisisDetected: true, emotionalIntensity: 0.9, turnCount: 5, turnsSinceLastMemory: 10 }), baseUserState);

    results.push({
      name: 'Blocking: Crisis detection',
      passed: !crisisDecision.shouldSurface,
      message: !crisisDecision.shouldSurface
        ? 'Correctly blocks during crisis'
        : 'Should block during crisis',
      details: `crisisDetected=true → blocked=${!crisisDecision.shouldSurface}`,
    });

    // Test 2: Blocking rule - First 2 turns
    const earlyDecision = await engine.shouldSurface(baseMemory, makeTurnContext({ userText: 'Hey how are you', crisisDetected: false, emotionalIntensity: 0.3, turnCount: 1, turnsSinceLastMemory: 100 }), baseUserState);

    results.push({
      name: 'Blocking: Early turns',
      passed: !earlyDecision.shouldSurface,
      message: !earlyDecision.shouldSurface
        ? 'Correctly blocks in first 2 turns'
        : 'Should block in first 2 turns',
      details: `turnCount=1 → blocked=${!earlyDecision.shouldSurface}`,
    });

    // Test 3: Blocking rule - High emotional intensity
    const highEmotionDecision = await engine.shouldSurface(
      baseMemory,
      makeTurnContext({
        userText: 'I am SO frustrated right now!!!',
        crisisDetected: false,
        emotionalIntensity: 0.95,
        turnCount: 10,
        turnsSinceLastMemory: 5,
      }),
      baseUserState
    );

    results.push({
      name: 'Blocking: High emotional intensity',
      passed: !highEmotionDecision.shouldSurface,
      message: !highEmotionDecision.shouldSurface
        ? 'Correctly blocks during high emotion'
        : 'Should block during high emotion',
      details: `emotionalIntensity=0.95 → blocked=${!highEmotionDecision.shouldSurface}`,
    });

    // Test 4: Blocking rule - Recent memory surfaced
    const recentMemoryDecision = await engine.shouldSurface(
      baseMemory,
      makeTurnContext({
        userText: 'Tell me more',
        crisisDetected: false,
        emotionalIntensity: 0.3,
        turnCount: 10,
        turnsSinceLastMemory: 1,
      }),
      baseUserState
    );

    results.push({
      name: 'Blocking: Recent memory surfaced',
      passed: !recentMemoryDecision.shouldSurface,
      message: !recentMemoryDecision.shouldSurface
        ? 'Correctly blocks when memory recently surfaced'
        : 'Should block when memory recently surfaced',
      details: `turnsSinceLastMemory=1 → blocked=${!recentMemoryDecision.shouldSurface}`,
    });

    // Test 5: Triggering - Topic relevance
    const topicDecision = await engine.shouldSurface(
      baseMemory,
      makeTurnContext({
        userText: 'I want to talk about my career goals',
        crisisDetected: false,
        emotionalIntensity: 0.4,
        turnCount: 8,
        turnsSinceLastMemory: 5,
        detectedTopics: ['career', 'goals'],
      }),
      baseUserState
    );

    results.push({
      name: 'Triggering: Topic relevance',
      passed: topicDecision.confidence > 0.5,
      message: topicDecision.confidence > 0.5
        ? `High confidence (${topicDecision.confidence.toFixed(2)}) on topic match`
        : `Low confidence (${topicDecision.confidence.toFixed(2)}) on topic match`,
      details: `topics=['career', 'goals'] → confidence=${topicDecision.confidence.toFixed(2)}`,
    });

    // Log results
    for (const result of results) {
      if (result.passed) {
        log.success(`${result.name}: ${result.message}`);
      } else {
        log.error(`${result.name}: ${result.message}`);
      }
      if (result.details) {
        log.step(result.details);
      }
    }
  } catch (error) {
    results.push({
      name: 'Timing validation error',
      passed: false,
      message: `Error: ${error instanceof Error ? error.message : String(error)}`,
    });
    log.error(`Timing validation error: ${error}`);
  }

  return results;
}

// ============================================================================
// PHRASING VALIDATION
// ============================================================================

async function validatePhrasing(): Promise<ValidationResult[]> {
  log.header(`${icons.voice} Persona Phrasing Validation`);

  const results: ValidationResult[] = [];

  try {
    const { PhrasingGenerator } = await import(
      '../../../../../src/intelligence/memory-intelligence/phrasing/phrasing-generator.js'
    );

    const generator = new PhrasingGenerator();
    const { createTestMemory } = await import('./memory-intelligence-fixtures.js');
    const testMemory = createTestMemory({
      id: 'test-1',
      content: 'User mentioned they are training for a marathon',
      topics: ['fitness', 'marathon'],
      emotionalWeight: 0.7,
    });

    // Test each persona
    const personas: Array<'ferni' | 'peter' | 'maya' | 'alex' | 'jordan' | 'nayan'> = [
      'ferni',
      'peter',
      'maya',
      'alex',
      'jordan',
      'nayan',
    ];

    for (const personaId of personas) {
      try {
        const result = await generator.generate(testMemory, {
          persona: personaId,
          trustLevel: 'established',
          emotionalState: {
            primary: 'positive',
            intensity: 0.5,
            valence: 0.6,
            isVulnerable: false,
            trajectory: 'stable',
          },
        });

        const hasContent = Boolean(result.phrase && result.phrase.length > 10);
        const avoidsDatabaseSpeak =
          !result.phrase?.includes('database') && !result.phrase?.includes('retrieved');

        results.push({
          name: `Phrasing: ${personaId}`,
          passed: hasContent && avoidsDatabaseSpeak,
          message: hasContent
            ? avoidsDatabaseSpeak
              ? 'Natural phrasing generated'
              : 'Contains database terminology'
            : 'Empty or too short',
          details: result.phrase ? `"${result.phrase.slice(0, 80)}..."` : 'No output',
        });

        if (hasContent && avoidsDatabaseSpeak) {
          log.success(`${personaId}: Natural phrasing generated`);
        } else {
          log.error(`${personaId}: ${!hasContent ? 'Empty output' : 'Contains database speak'}`);
        }
        if (result.phrase) {
          log.step(`"${result.phrase.slice(0, 60)}..."`);
        }
      } catch (err) {
        results.push({
          name: `Phrasing: ${personaId}`,
          passed: false,
          message: `Error: ${err instanceof Error ? err.message : String(err)}`,
        });
        log.error(`${personaId}: Error - ${err}`);
      }
    }
  } catch (error) {
    results.push({
      name: 'Phrasing validation error',
      passed: false,
      message: `Error: ${error instanceof Error ? error.message : String(error)}`,
    });
    log.error(`Phrasing validation error: ${error}`);
  }

  return results;
}

// ============================================================================
// LEARNING VALIDATION
// ============================================================================

async function validateLearning(): Promise<ValidationResult[]> {
  log.header(`${icons.learning} Preference Learning Validation`);

  const results: ValidationResult[] = [];

  try {
    const { ResponseTracker } = await import(
      '../../../../../src/intelligence/memory-intelligence/learning/response-tracker.js'
    );
    const { ProfileBuilder } = await import(
      '../../../../../src/intelligence/memory-intelligence/learning/profile-builder.js'
    );
    const { PreferenceLearner } = await import(
      '../../../../../src/intelligence/memory-intelligence/learning/preference-learner.js'
    );

    // Test response tracker
    const tracker = new ResponseTracker();
    results.push({
      name: 'Response tracker instantiation',
      passed: tracker !== null && tracker !== undefined,
      message: tracker ? 'Available' : 'Failed to create tracker',
    });

    // Test recording surfacing
    tracker.startSession('test-user', 'session-1');
    tracker.recordSurfaced({
      userId: 'test-user',
      memoryId: 'mem-1',
      sessionId: 'session-1',
      memoryType: 'fact',
      trigger: 'topic_connection',
      style: 'warm_recall',
      persona: 'ferni',
      timestamp: new Date(),
    });

    tracker.recordResponse('session-1', ['mem-1'], {
      type: 'engaged',
      intensity: 0.8,
      timestamp: new Date(),
    });

    const surfacedIds = tracker.getSessionSurfacedMemories('session-1');
    const trackedCorrectly = surfacedIds.length > 0;

    results.push({
      name: 'Response tracking',
      passed: trackedCorrectly,
      message: trackedCorrectly
        ? 'Correctly tracks surfacing and response'
        : 'Failed to track response',
      details: `Surfaced: ${surfacedIds.length} memories`,
    });

    if (trackedCorrectly) {
      log.success('Response tracking: Working');
    } else {
      log.error('Response tracking: Failed');
    }

    // Test profile builder
    const { BASE_USER_STATE, createSampleSurfacedRecords, createTestMemory } = await import(
      './memory-intelligence-fixtures.js'
    );
    const builder = new ProfileBuilder();
    const buildResult = await builder.buildProfile({
      userId: 'test-user',
      sessionRecords: createSampleSurfacedRecords(),
    });
    const hasProfile = Boolean(buildResult.profile && buildResult.profile.responsePatterns);

    results.push({
      name: 'Profile building',
      passed: hasProfile,
      message: hasProfile ? 'Profile built successfully' : 'Failed to build profile',
    });
    if (hasProfile) log.success('Profile building: Working');
    else log.error('Profile building: Failed');

    // Test preference learner
    const learner = new PreferenceLearner();
    const prediction = await learner.predictResponse(
      createTestMemory({ id: 'mem-pred-1', content: 'Career growth goal', topics: ['career'], importance: 0.7 }),
      buildResult.profile,
      {
        userState: { ...BASE_USER_STATE, mood: 'positive' },
        emotionalState: { primary: 'calm', intensity: 0.3, valence: 0.5, isVulnerable: false, trajectory: 'stable' },
        turnCount: 10,
        topics: ['career'],
      }
    );

    const validPrediction = prediction.confidence >= 0 && prediction.confidence <= 1;

    results.push({
      name: 'Preference prediction',
      passed: validPrediction,
      message: validPrediction
        ? `Predicted ${prediction.predictedResponse} (confidence ${prediction.confidence.toFixed(2)})`
        : 'Invalid prediction',
      details: prediction.reasoning.join('; '),
    });

    if (validPrediction) {
      log.success(`Preference prediction: ${prediction.predictedResponse} (${prediction.confidence.toFixed(2)})`);
    } else {
      log.error('Preference prediction: Failed');
    }
  } catch (error) {
    results.push({
      name: 'Learning validation error',
      passed: false,
      message: `Error: ${error instanceof Error ? error.message : String(error)}`,
    });
    log.error(`Learning validation error: ${error}`);
  }

  return results;
}

// ============================================================================
// E2E VALIDATION
// ============================================================================

async function validateE2E(): Promise<ValidationResult[]> {
  log.header(`${icons.test} E2E Pipeline Validation`);

  const results: ValidationResult[] = [];

  try {
    const { getMemoryIntelligence } = await import(
      '../../../../../src/intelligence/memory-intelligence/core.js'
    );
    const { getMemoryInjection } = await import(
      '../../../../../src/intelligence/memory-intelligence/turn-processor-integration.js'
    );

    // Test Memory Intelligence initialization
    const mi = getMemoryIntelligence();
    await mi.initialize();

    results.push({
      name: 'Memory Intelligence initialization',
      passed: true,
      message: 'Initialized successfully',
    });
    log.success('Memory Intelligence: Initialized');

    // Test full injection pipeline
    const injection = await getMemoryInjection({
      userId: 'test-e2e-user',
      userText: 'I have been thinking about my career goals',
      sessionId: 'test-session',
      turnCount: 8,
      persona: 'ferni',
      detectedTopics: ['career', 'goals'],
      emotionalIntensity: 0.4,
      trustLevel: 'developing',
      turnsSinceLastMemory: 5,
    });

    results.push({
      name: 'Memory injection pipeline',
      passed: true, // Should not throw
      message: injection
        ? `Injection generated: ${injection.category}`
        : 'No injection (expected for test user)',
    });
    log.success('Memory injection pipeline: Working');
  } catch (error) {
    results.push({
      name: 'E2E validation error',
      passed: false,
      message: `Error: ${error instanceof Error ? error.message : String(error)}`,
    });
    log.error(`E2E validation error: ${error}`);
  }

  return results;
}

// ============================================================================
// MAIN
// ============================================================================

export async function runMemoryIntelligenceValidation(options: {
  mode?: 'timing' | 'phrasing' | 'learning' | 'e2e' | 'all';
  reportFormat?: 'console' | 'json';
} = {}): Promise<ValidationReport[]> {
  const mode = options.mode || 'all';

  console.log(`
${colors.cyan}╔══════════════════════════════════════════════════════════════╗${colors.reset}
${colors.cyan}║${colors.reset}  ${colors.bold}${icons.brain} MEMORY INTELLIGENCE VALIDATION${colors.reset}                         ${colors.cyan}║${colors.reset}
${colors.cyan}╚══════════════════════════════════════════════════════════════╝${colors.reset}
`);

  const reports: ValidationReport[] = [];

  // Run validations based on mode
  if (mode === 'all' || mode === 'timing') {
    const timingResults = await validateTiming();
    reports.push({
      section: 'Timing Rules',
      results: timingResults,
      summary: {
        total: timingResults.length,
        passed: timingResults.filter((r) => r.passed).length,
        failed: timingResults.filter((r) => !r.passed).length,
        passRate:
          timingResults.length > 0
            ? timingResults.filter((r) => r.passed).length / timingResults.length
            : 0,
      },
    });
  }

  if (mode === 'all' || mode === 'phrasing') {
    const phrasingResults = await validatePhrasing();
    reports.push({
      section: 'Persona Phrasing',
      results: phrasingResults,
      summary: {
        total: phrasingResults.length,
        passed: phrasingResults.filter((r) => r.passed).length,
        failed: phrasingResults.filter((r) => !r.passed).length,
        passRate:
          phrasingResults.length > 0
            ? phrasingResults.filter((r) => r.passed).length / phrasingResults.length
            : 0,
      },
    });
  }

  if (mode === 'all' || mode === 'learning') {
    const learningResults = await validateLearning();
    reports.push({
      section: 'Preference Learning',
      results: learningResults,
      summary: {
        total: learningResults.length,
        passed: learningResults.filter((r) => r.passed).length,
        failed: learningResults.filter((r) => !r.passed).length,
        passRate:
          learningResults.length > 0
            ? learningResults.filter((r) => r.passed).length / learningResults.length
            : 0,
      },
    });
  }

  if (mode === 'all' || mode === 'e2e') {
    const e2eResults = await validateE2E();
    reports.push({
      section: 'E2E Pipeline',
      results: e2eResults,
      summary: {
        total: e2eResults.length,
        passed: e2eResults.filter((r) => r.passed).length,
        failed: e2eResults.filter((r) => !r.passed).length,
        passRate:
          e2eResults.length > 0
            ? e2eResults.filter((r) => r.passed).length / e2eResults.length
            : 0,
      },
    });
  }

  // Print summary
  log.header('VALIDATION SUMMARY');

  let totalPassed = 0;
  let totalTests = 0;

  for (const report of reports) {
    totalPassed += report.summary.passed;
    totalTests += report.summary.total;

    const icon = report.summary.passRate >= 0.8 ? icons.success : icons.error;
    const color = report.summary.passRate >= 0.8 ? colors.green : colors.red;

    console.log(
      `  ${color}${icon}${colors.reset} ${report.section}: ${report.summary.passed}/${report.summary.total} (${(report.summary.passRate * 100).toFixed(0)}%)`
    );
  }

  const overallPassRate = totalTests > 0 ? totalPassed / totalTests : 0;
  console.log(`
${colors.bold}Overall:${colors.reset} ${totalPassed}/${totalTests} tests passed (${(overallPassRate * 100).toFixed(0)}%)
`);

  if (options.reportFormat === 'json') {
    console.log(JSON.stringify(reports, null, 2));
  }

  return reports;
}

async function main() {
  const args = process.argv.slice(2);
  const modeArg = args[0] as 'timing' | 'phrasing' | 'learning' | 'e2e' | 'all' | undefined;
  const reports = await runMemoryIntelligenceValidation({
    mode: modeArg || 'all',
    reportFormat: args.includes('--report') && args[args.indexOf('--report') + 1] === 'json' ? 'json' : 'console',
  });
  const totalPassed = reports.reduce((sum, r) => sum + r.summary.passed, 0);
  const totalTests = reports.reduce((sum, r) => sum + r.summary.total, 0);
  const overallPassRate = totalTests > 0 ? totalPassed / totalTests : 0;
  process.exit(overallPassRate >= 0.8 ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    log.error(`Validation failed: ${error.message}`);
    console.error(error);
    process.exit(1);
  });
}
