import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';

const { plaidSpies } = vi.hoisted(() => ({
  plaidSpies: {
    linkBankAccount: vi.fn(),
    checkBankLinkStatus: vi.fn(),
    unlinkBankAccount: vi.fn(),
    getAccountBalances: vi.fn(),
    getRecentTransactions: vi.fn(),
    getSpendingAnalysis: vi.fn(),
  },
}));

vi.mock('../plaid.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../plaid.js')>();
  return {
    ...actual,
    createPlaidTools: () => {
      const real = actual.createPlaidTools();
      const wrap = <K extends keyof typeof plaidSpies>(key: K, sentinel: string) => ({
        ...real[key],
        execute: async (params: Record<string, unknown>, opts?: unknown) => {
          plaidSpies[key](params, opts);
          return sentinel;
        },
      });
      return {
        ...real,
        linkBankAccount: wrap('linkBankAccount', 'SENTINEL:linkBankAccount'),
        checkBankLinkStatus: wrap('checkBankLinkStatus', 'SENTINEL:checkBankLinkStatus'),
        unlinkBankAccount: wrap('unlinkBankAccount', 'SENTINEL:unlinkBankAccount'),
        getAccountBalances: wrap('getAccountBalances', 'SENTINEL:getAccountBalances'),
        getRecentTransactions: wrap('getRecentTransactions', 'SENTINEL:getRecentTransactions'),
        getSpendingAnalysis: wrap('getSpendingAnalysis', 'SENTINEL:getSpendingAnalysis'),
      };
    },
  };
});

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

function resetPlaidSpies(): void {
  for (const spy of Object.values(plaidSpies)) {
    spy.mockClear();
  }
}

describe('finance multi-mode tools preserve mode schemas and dispatch every mode', () => {
  beforeEach(() => {
    resetPlaidSpies();
  });

  it('routes every mode of bankAccount (default, link, status, unlink) and bankData to its exact legacy executor', async () => {
    const tools = await getToolDefinitions();

    // bankAccount default (no action) -> linkBankAccount only
    const linkDefault = await parseAndRun(tools, 'bankAccount', { deliveryMethod: 'sms' });
    expect(linkDefault).toBe('SENTINEL:linkBankAccount');
    expect(plaidSpies.linkBankAccount).toHaveBeenCalledTimes(1);
    expect(plaidSpies.linkBankAccount.mock.calls[0]?.[0]).toMatchObject({ deliveryMethod: 'sms' });
    expect(plaidSpies.checkBankLinkStatus).not.toHaveBeenCalled();
    expect(plaidSpies.unlinkBankAccount).not.toHaveBeenCalled();

    // bankAccount explicit link -> linkBankAccount only
    resetPlaidSpies();
    const linkExplicit = await parseAndRun(tools, 'bankAccount', {
      action: 'link',
      deliveryMethod: 'email',
    });
    expect(linkExplicit).toBe('SENTINEL:linkBankAccount');
    expect(plaidSpies.linkBankAccount).toHaveBeenCalledTimes(1);
    expect(plaidSpies.linkBankAccount.mock.calls[0]?.[0]).toMatchObject({
      deliveryMethod: 'email',
    });
    expect(plaidSpies.checkBankLinkStatus).not.toHaveBeenCalled();
    expect(plaidSpies.unlinkBankAccount).not.toHaveBeenCalled();

    // bankAccount status -> checkBankLinkStatus only
    resetPlaidSpies();
    const statusOut = await parseAndRun(tools, 'bankAccount', { action: 'status' });
    expect(statusOut).toBe('SENTINEL:checkBankLinkStatus');
    expect(plaidSpies.checkBankLinkStatus).toHaveBeenCalledTimes(1);
    expect(plaidSpies.linkBankAccount).not.toHaveBeenCalled();
    expect(plaidSpies.unlinkBankAccount).not.toHaveBeenCalled();

    // bankAccount unlink -> unlinkBankAccount only with confirm: true
    resetPlaidSpies();
    const unlinkOut = await parseAndRun(tools, 'bankAccount', {
      action: 'unlink',
      confirm: true,
    });
    expect(unlinkOut).toBe('SENTINEL:unlinkBankAccount');
    expect(plaidSpies.unlinkBankAccount).toHaveBeenCalledTimes(1);
    expect(plaidSpies.unlinkBankAccount.mock.calls[0]?.[0]).toMatchObject({ confirm: true });
    expect(plaidSpies.linkBankAccount).not.toHaveBeenCalled();
    expect(plaidSpies.checkBankLinkStatus).not.toHaveBeenCalled();

    // bankData balances -> getAccountBalances only
    resetPlaidSpies();
    expect(await parseAndRun(tools, 'bankData', { action: 'balances' })).toBe(
      'SENTINEL:getAccountBalances'
    );
    expect(plaidSpies.getAccountBalances).toHaveBeenCalledTimes(1);
    expect(plaidSpies.getRecentTransactions).not.toHaveBeenCalled();
    expect(plaidSpies.getSpendingAnalysis).not.toHaveBeenCalled();

    // bankData transactions -> getRecentTransactions only with parsed filter args
    resetPlaidSpies();
    expect(
      await parseAndRun(tools, 'bankData', {
        action: 'transactions',
        merchantFilter: 'Coffee',
        limit: 5,
      })
    ).toBe('SENTINEL:getRecentTransactions');
    expect(plaidSpies.getRecentTransactions).toHaveBeenCalledTimes(1);
    expect(plaidSpies.getRecentTransactions.mock.calls[0]?.[0]).toMatchObject({
      merchantFilter: 'Coffee',
      limit: 5,
    });
    expect(plaidSpies.getAccountBalances).not.toHaveBeenCalled();
    expect(plaidSpies.getSpendingAnalysis).not.toHaveBeenCalled();

    // bankData spending -> getSpendingAnalysis only with parsed period
    resetPlaidSpies();
    expect(await parseAndRun(tools, 'bankData', { action: 'spending', period: 'month' })).toBe(
      'SENTINEL:getSpendingAnalysis'
    );
    expect(plaidSpies.getSpendingAnalysis).toHaveBeenCalledTimes(1);
    expect(plaidSpies.getSpendingAnalysis.mock.calls[0]?.[0]).toMatchObject({ period: 'month' });
    expect(plaidSpies.getAccountBalances).not.toHaveBeenCalled();
    expect(plaidSpies.getRecentTransactions).not.toHaveBeenCalled();
  });

  it('dispatches every mode of investmentCalc, housingCalc, savingsCalc, budgetPlanner, and financeEducation', async () => {
    const tools = await getToolDefinitions();

    // investmentCalc: growth, fees, retirement (each asserts mode-specific wording without $ fallback)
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
    ).toMatch(/fee|expense ratio|cost/i);
    expect(
      await parseAndRun(tools, 'investmentCalc', {
        mode: 'retirement',
        currentAge: 35,
        retirementAge: 65,
        currentSavings: 100_000,
        monthlyContribution: 1000,
      })
    ).toMatch(/age 65|retire/i);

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
    ).toMatch(/afford|maximum home|home price/i);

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
