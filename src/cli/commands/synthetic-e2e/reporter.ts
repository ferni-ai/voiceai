/**
 * Report generation, console printing, and persistence for Synthetic E2E testing.
 *
 * @module cli/commands/synthetic-e2e/reporter
 */

import type { TestReport, TestResult } from './types.js';

export function buildTestReport(results: TestResult[]): TestReport {
  const byCategory: Record<string, { passed: number; failed: number }> = {};

  for (const result of results) {
    const stats = byCategory[result.category] ?? { passed: 0, failed: 0 };
    if (result.passed) {
      stats.passed++;
    } else {
      stats.failed++;
    }
    byCategory[result.category] = stats;
  }

  const recommendations: string[] = [];

  const weatherFails = results.filter((r) => r.category === 'weather' && !r.passed);
  if (weatherFails.length > 0) {
    recommendations.push(
      '⛅ Weather tool has failures - check API integration and location parsing'
    );
  }

  const musicFails = results.filter((r) => r.category === 'music' && !r.passed);
  if (musicFails.length > 0) {
    recommendations.push('🎵 Music tool has failures - verify playMusic is being called correctly');
  }

  const spokeFails = results.filter((r) => r.routing.spokeInsteadOfCalling);
  if (spokeFails.length > 0) {
    recommendations.push(
      `🗣️ ${spokeFails.length} test(s) where LLM spoke instead of calling tool - strengthen "ACT DON'T ANNOUNCE"`
    );
  }

  const backchannelFails = results.filter((r) => r.category === 'backchannel' && !r.passed);
  if (backchannelFails.length > 0) {
    recommendations.push(
      '💬 Backchannel tests failing - LLM is calling tools when it should just respond'
    );
  }

  return {
    timestamp: new Date().toISOString(),
    environment: 'local',
    summary: {
      total: results.length,
      passed: results.filter((r) => r.passed).length,
      failed: results.filter((r) => !r.passed).length,
      byCategory,
    },
    results,
    recommendations,
  };
}

export function printTestOutcome(result: TestResult, verbose: boolean): void {
  if (result.passed) {
    console.log(`✅ PASS (${result.latencyMs}ms)`);
    if (verbose && result.execution) {
      console.log(`     Tool: ${result.routing.actualTool}`);
      console.log(`     Result: ${JSON.stringify(result.execution.result).slice(0, 100)}...`);
    }
    return;
  }

  console.log(`❌ FAIL`);
  console.log(`     Expected: ${result.routing.expectedTool}`);
  console.log(`     Got: ${result.routing.actualTool || '(none)'}`);
  if (result.routing.spokeInsteadOfCalling) {
    console.log(`     ⚠️  Spoke instead of calling tool!`);
  }
  if (result.execution?.validation && !result.execution.validation.valid) {
    console.log(`     Validation: ${result.execution.validation.message}`);
  }
  if (result.error) {
    console.log(`     Error: ${result.error}`);
  }
}

export function printReportSummary(report: TestReport): void {
  console.log(`\n${'═'.repeat(60)}`);
  console.log('📊 SUMMARY');
  console.log('═'.repeat(60));
  console.log(
    `Total: ${report.summary.total} | ✅ Passed: ${report.summary.passed} | ❌ Failed: ${report.summary.failed}`
  );

  console.log('\nBy Category:');
  for (const [cat, stats] of Object.entries(report.summary.byCategory)) {
    const icon = stats.failed === 0 ? '✅' : '❌';
    console.log(`  ${icon} ${cat}: ${stats.passed}/${stats.passed + stats.failed} passed`);
  }

  if (report.recommendations.length > 0) {
    console.log('\n📋 RECOMMENDATIONS:');
    for (const rec of report.recommendations) {
      console.log(`  ${rec}`);
    }
  }
}

export async function saveTestReport(report: TestReport): Promise<void> {
  const fs = await import('fs/promises');
  const reportPath = `./test-reports/synthetic-e2e-${Date.now()}.json`;
  await fs.mkdir('./test-reports', { recursive: true });
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2));
  console.log(`\n📄 Report saved: ${reportPath}`);
}
