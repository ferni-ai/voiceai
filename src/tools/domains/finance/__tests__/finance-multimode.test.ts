import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { getToolDefinitions } from '../index.js';

interface ExecutableTool {
  parameters: z.ZodTypeAny;
  execute: (args: Record<string, unknown>, opts?: unknown) => Promise<unknown>;
}

const CTX = {
  userId: 'user-finance-1',
  agentId: 'jack-bogle',
  agentDisplayName: 'Jack',
} as never;

async function parseAndRun(
  tools: Awaited<ReturnType<typeof getToolDefinitions>>,
  id: string,
  rawArgs: Record<string, unknown>
): Promise<string> {
  const def = tools.find((d) => d.id === id);
  if (!def) throw new Error(`Tool ${id} not found`);
  const tool = def.create(CTX) as unknown as ExecutableTool;
  const parsed = tool.parameters.safeParse(rawArgs);
  expect(parsed.success, `${id} schema rejected ${JSON.stringify(rawArgs)}`).toBe(true);
  if (!parsed.success) throw parsed.error;
  // Pass the Zod-stripped parsed.data, exactly as LiveKit 1.11.1 does on live calls.
  return String(await tool.execute(parsed.data as Record<string, unknown>));
}

describe('finance multi-mode tools preserve mode schemas and dispatch every mode', () => {
  it('reaches every mode of bankAccount (link, status, unlink) and bankData through tool.parameters', async () => {
    const tools = await getToolDefinitions();

    // bankAccount: link (default & explicit), status, unlink all pass schema validation
    const linkDefault = await parseAndRun(tools, 'bankAccount', { deliveryMethod: 'sms' });
    expect(linkDefault.length).toBeGreaterThan(0);
    expect(linkDefault).not.toContain('I need a bit more detail');

    const linkExplicit = await parseAndRun(tools, 'bankAccount', {
      action: 'link',
      deliveryMethod: 'email',
    });
    expect(linkExplicit.length).toBeGreaterThan(0);

    const statusOut = await parseAndRun(tools, 'bankAccount', { action: 'status' });
    expect(statusOut.length).toBeGreaterThan(0);

    const unlinkOut = await parseAndRun(tools, 'bankAccount', {
      action: 'unlink',
      confirm: true,
    });
    expect(unlinkOut.length).toBeGreaterThan(0);

    // bankData: balances, transactions, spending
    for (const args of [
      { action: 'balances' },
      { action: 'transactions', merchantFilter: 'Coffee', limit: 5 },
      { action: 'spending', period: 'month' },
    ]) {
      // eslint-disable-next-line no-await-in-loop
      const out = await parseAndRun(tools, 'bankData', args);
      expect(out.length).toBeGreaterThan(0);
    }
  });

  it('dispatches every mode of investmentCalc, housingCalc, savingsCalc, budgetPlanner, and financeEducation', async () => {
    const tools = await getToolDefinitions();

    // investmentCalc: growth, fees, retirement
    expect(
      await parseAndRun(tools, 'investmentCalc', {
        mode: 'growth',
        principal: 10_000,
        annualReturn: 7,
        years: 20,
      })
    ).toContain('compounding');
    expect(
      await parseAndRun(tools, 'investmentCalc', {
        mode: 'fees',
        investment: 50_000,
        years: 25,
      })
    ).toMatch(/fee|cost|\$/i);
    expect(
      await parseAndRun(tools, 'investmentCalc', {
        mode: 'retirement',
        currentAge: 35,
        retirementAge: 65,
        currentSavings: 100_000,
        monthlyContribution: 1000,
      })
    ).toMatch(/65|\$/);

    // housingCalc: mortgage, affordability
    expect(
      await parseAndRun(tools, 'housingCalc', {
        mode: 'mortgage',
        homePrice: 500_000,
        interestRate: 6.5,
      })
    ).toContain('Monthly payment');
    expect(
      await parseAndRun(tools, 'housingCalc', {
        mode: 'affordability',
        annualIncome: 150_000,
        monthlyDebts: 500,
        downPayment: 80_000,
        interestRate: 6.5,
      })
    ).toMatch(/afford|\$/i);

    // savingsCalc: emergency, rate, double
    expect(
      await parseAndRun(tools, 'savingsCalc', {
        mode: 'emergency',
        monthlyExpenses: 4000,
        monthsCoverage: 6,
      })
    ).toContain('24,000');
    expect(
      await parseAndRun(tools, 'savingsCalc', {
        mode: 'rate',
        monthlyIncome: 8000,
        monthlySavings: 2000,
      })
    ).toContain('25%');
    expect(
      await parseAndRun(tools, 'savingsCalc', {
        mode: 'double',
        annualReturn: 8,
      })
    ).toContain('Rule of 72');

    // budgetPlanner: budget, security
    expect(
      await parseAndRun(tools, 'budgetPlanner', {
        mode: 'budget',
        monthlyIncome: 6000,
      })
    ).toContain('50/30/20');
    expect(
      await parseAndRun(tools, 'budgetPlanner', {
        mode: 'security',
        annualExpenses: 60_000,
      })
    ).toContain('1,500,000');

    // financeEducation: banking, mortgage, retirement, investing
    expect(
      await parseAndRun(tools, 'financeEducation', { topic: 'banking', concept: 'hysa' })
    ).toMatch(/high-yield|savings|apy/i);
    expect(
      await parseAndRun(tools, 'financeEducation', { topic: 'mortgage', concept: 'pmi' })
    ).toMatch(/pmi|mortgage insurance/i);
    expect(
      await parseAndRun(tools, 'financeEducation', { topic: 'retirement', accountType: 'roth_ira' })
    ).toMatch(/roth/i);
    expect(
      await parseAndRun(tools, 'financeEducation', { topic: 'investing', principle: 'cost' })
    ).toMatch(/cost|fee/i);
  });
});
