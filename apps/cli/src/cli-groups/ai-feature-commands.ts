/**
 * AI-powered developer workflow feature commands.
 */

import { handleTools } from './quality-pr-commands.js';

export async function handleAI(args: string[]): Promise<void> {
  const { handleAIGit } = await import('../features/ai/ai-git.js');
  await handleAIGit(args);
}

export async function handleReview(args: string[]): Promise<void> {
  const { handleAIReview } = await import('../features/ai/ai-review.js');
  await handleAIReview(args);
}

export async function handleCopy(args: string[]): Promise<void> {
  const { handleAIContent } = await import('../features/ai/ai-content.js');
  await handleAIContent(args);
}

export async function handleTestGen(args: string[]): Promise<void> {
  const { handleAITest } = await import('../features/ai/ai-test.js');
  await handleAITest(args);
}

export async function handleDocsGen(args: string[]): Promise<void> {
  const { handleDocs } = await import('../features/dev/docs.js');
  await handleDocs(args);
}

export async function handlePerf(args: string[]): Promise<void> {
  const { handlePerf: perfHandler } = await import('../features/ops/perf.js');
  await perfHandler(args);
}

export async function handleSecurity(args: string[]): Promise<void> {
  const { handleSecurity: securityHandler } = await import('../features/ops/security.js');
  await securityHandler(args);
}

export async function handleOnboard(args: string[]): Promise<void> {
  const { handleOnboard: onboardHandler } = await import('../features/ops/onboard.js');
  await onboardHandler(args);
}

export async function handleReleaseAuto(args: string[]): Promise<void> {
  const { handleReleaseAuto: handler } = await import('../features/release/release-auto.js');
  await handler(args);
}

export async function handleDepsAI(args: string[]): Promise<void> {
  const { handleDepsAI: handler } = await import('../features/ai/deps-ai.js');
  await handler(args);
}

export async function handleIncidentCmd(args: string[]): Promise<void> {
  const { handleIncident: handler } = await import('../features/ops/incident.js');
  await handler(args);
}

export async function handleRefactorCmd(args: string[]): Promise<void> {
  const { handleRefactor: handler } = await import('../features/ai/refactor.js');
  await handler(args);
}

export async function handleTranslateCmd(args: string[]): Promise<void> {
  const { handleTranslate: handler } = await import('../features/ai/translate.js');
  await handler(args);
}

export async function handleFlagsCmd(args: string[]): Promise<void> {
  const { handleFlags: handler } = await import('../features/dev/flags.js');
  await handler(args);
}

export async function handleCostsAICmd(args: string[]): Promise<void> {
  const { handleCostsAI: handler } = await import('../features/ai/costs-ai.js');
  await handler(args);
}

export async function handleAPICmd(args: string[]): Promise<void> {
  const { handleAPIContracts: handler } = await import('../features/dev/api-contracts.js');
  await handler(args);
}

export async function handleToolsCmd(args: string[]): Promise<void> {
  const { handleTools: handler } = await import('../commands/tools/tools.js');
  await handler(args);
}
