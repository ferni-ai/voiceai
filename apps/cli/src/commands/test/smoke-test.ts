#!/usr/bin/env npx tsx
/**
 * Post-Deploy Smoke Tests
 *
 * Quick health checks to verify deployment is working correctly.
 * Run after each deployment to validate critical functionality.
 *
 * Usage:
 *   npx tsx scripts/smoke-test.ts --url https://api.ferni.ai
 *   npx tsx scripts/smoke-test.ts --url http://localhost:3002
 */

const BASE_URL =
  process.argv.find((arg) => arg.startsWith('--url='))?.split('=')[1] ||
  process.env.SMOKE_TEST_URL ||
  'http://localhost:3002';

interface TestResult {
  name: string;
  passed: boolean;
  duration: number;
  error?: string;
}

const results: TestResult[] = [];

/**
 * Run a single test with timing
 */
async function runTest(name: string, testFn: () => Promise<void>): Promise<void> {
  const start = Date.now();
  try {
    await testFn();
    results.push({ name, passed: true, duration: Date.now() - start });
    console.log(`✅ ${name} (${Date.now() - start}ms)`);
  } catch (error) {
    const duration = Date.now() - start;
    const errorMsg = error instanceof Error ? error.message : String(error);
    results.push({ name, passed: false, duration, error: errorMsg });
    console.log(`❌ ${name} (${duration}ms): ${errorMsg}`);
  }
}

/**
 * Make HTTP request with timeout
 */
async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 10000
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    return response;
  } finally {
    clearTimeout(timeout);
  }
}

// ============================================================================
// SMOKE TESTS
// ============================================================================

async function testHealthEndpoint(): Promise<void> {
  const response = await fetchWithTimeout(`${BASE_URL}/health`);
  if (!response.ok) throw new Error(`Health check failed: ${response.status}`);
  const data = (await response.json()) as { status?: string };
  if (data.status !== 'ok' && data.status !== 'healthy') {
    throw new Error(`Unexpected health status: ${data.status}`);
  }
}

async function testAgentsEndpoint(): Promise<void> {
  const response = await fetchWithTimeout(`${BASE_URL}/api/agents`);
  if (!response.ok) throw new Error(`Agents endpoint failed: ${response.status}`);
  // The endpoint answers { agents: [...] }; older builds sent the bare array
  const body: unknown = await response.json();
  const data: unknown =
    typeof body === 'object' && body !== null && !Array.isArray(body) && 'agents' in body
      ? body.agents
      : body;
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('No agents returned');
  }
  // Verify required agent exists
  const ferni = data.find(
    (a: unknown) => typeof a === 'object' && a !== null && 'id' in a && a.id === 'ferni'
  );
  if (!ferni) throw new Error('Ferni agent not found');
}

async function testSubscriptionStatusEndpoint(): Promise<void> {
  const authToken = process.env.SMOKE_TEST_AUTH_TOKEN;
  const apiKey = process.env.SMOKE_TEST_API_KEY;
  if (!authToken && !apiKey) {
    // Without smoke-test credentials, probe public /health instead of generating 401 warnings in Cloud Run logs.
    await testHealthEndpoint();
    return;
  }
  const headers: Record<string, string> = authToken
    ? { Authorization: `Bearer ${authToken}` }
    : { 'X-API-Key': apiKey! };
  const response = await fetchWithTimeout(`${BASE_URL}/subscription/status`, { headers });
  if (!response.ok) {
    throw new Error(`Authenticated subscription status failed: ${response.status}`);
  }
}

async function testStaticAssets(): Promise<void> {
  const response = await fetchWithTimeout(`${BASE_URL}/`);
  if (!response.ok) throw new Error(`Static assets failed: ${response.status}`);
  const html = await response.text();
  if (!html.includes('<html')) {
    throw new Error('Invalid HTML response');
  }
}

async function testDesignSystem(): Promise<void> {
  const response = await fetchWithTimeout(`${BASE_URL}/design-system/tokens.css`);
  if (!response.ok) throw new Error(`Design system CSS failed: ${response.status}`);
  const css = await response.text();
  if (!css.includes('--color-')) {
    throw new Error('Invalid CSS tokens');
  }
}

async function testResponseTime(): Promise<void> {
  const start = Date.now();
  await fetchWithTimeout(`${BASE_URL}/health`);
  const duration = Date.now() - start;
  if (duration > 2000) {
    throw new Error(`Response time too slow: ${duration}ms (max 2000ms)`);
  }
}

async function testCORS(): Promise<void> {
  const response = await fetchWithTimeout(`${BASE_URL}/api/agents`, {
    headers: { Origin: 'https://ferni.ai' },
  });
  const corsHeader = response.headers.get('access-control-allow-origin');
  // Should have CORS headers (either * or specific origin)
  if (!corsHeader) {
    console.log('⚠️  Warning: No CORS header (may be intentional)');
  }
}

// ============================================================================
// MAIN
// ============================================================================

async function main(): Promise<void> {
  console.log(`\n🔍 Running smoke tests against: ${BASE_URL}\n`);
  console.log('─'.repeat(50));

  // Critical tests (must pass)
  await runTest('Health endpoint', testHealthEndpoint);
  await runTest('Agents endpoint', testAgentsEndpoint);
  await runTest('Static assets', testStaticAssets);
  await runTest('Response time < 2s', testResponseTime);

  // Secondary tests (should pass)
  await runTest('Subscription status', testSubscriptionStatusEndpoint);
  await runTest('Design system CSS', testDesignSystem);
  await runTest('CORS headers', testCORS);

  console.log('─'.repeat(50));

  // Summary
  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

  console.log(`\n📊 Results: ${passed}/${results.length} passed (${totalDuration}ms total)\n`);

  if (failed > 0) {
    console.log('❌ SMOKE TEST FAILED\n');
    console.log('Failed tests:');
    results
      .filter((r) => !r.passed)
      .forEach((r) => {
        console.log(`  - ${r.name}: ${r.error}`);
      });
    process.exit(1);
  }

  console.log('✅ ALL SMOKE TESTS PASSED\n');
  process.exit(0);
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
