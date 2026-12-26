/**
 * Pure recurring bill, income, and subscription-creep detection engines.
 *
 * @module services/finance/prediction/recurring-detection
 */

import type { Bill, IncomeSource, SubscriptionCreep, TransactionRecord } from './types.js';

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const STREAMING_REGEX = /netflix|hulu|disney|hbo|paramount|peacock|spotify|apple music|youtube/i;

function calculateRecurringConfidence(intervals: number[], expected: number): number {
  if (intervals.length === 0) return 0;
  const variance = intervals.reduce((sum, i) => sum + Math.abs(i - expected), 0) / intervals.length;
  return Math.max(0, 1 - variance / expected);
}

function computeIntervals(dates: Date[]): { intervals: number[]; avgInterval: number } {
  const intervals: number[] = [];
  for (let i = 1; i < dates.length; i++) {
    intervals.push(Math.round((dates[i].getTime() - dates[i - 1].getTime()) / MS_PER_DAY));
  }
  const avgInterval =
    intervals.length > 0 ? intervals.reduce((a, b) => a + b, 0) / intervals.length : 0;
  return { intervals, avgInterval };
}

export function advanceDateByFrequency(base: Date, frequency: Bill['frequency']): Date {
  const next = new Date(base);
  switch (frequency) {
    case 'weekly':
      next.setDate(next.getDate() + 7);
      break;
    case 'biweekly':
      next.setDate(next.getDate() + 14);
      break;
    case 'monthly':
      next.setMonth(next.getMonth() + 1);
      break;
    case 'quarterly':
      next.setMonth(next.getMonth() + 3);
      break;
    case 'annual':
      next.setFullYear(next.getFullYear() + 1);
      break;
  }
  return next;
}

function classifyFrequency(
  intervals: number[],
  avgInterval: number,
  allowQuarterly: boolean
): { frequency: Bill['frequency'] | null; confidence: number } {
  if (avgInterval >= 6 && avgInterval <= 8) {
    return { frequency: 'weekly', confidence: calculateRecurringConfidence(intervals, 7) };
  }
  if (avgInterval >= 13 && avgInterval <= 16) {
    return { frequency: 'biweekly', confidence: calculateRecurringConfidence(intervals, 14) };
  }
  if (avgInterval >= 27 && avgInterval <= 35) {
    return { frequency: 'monthly', confidence: calculateRecurringConfidence(intervals, 30) };
  }
  if (allowQuarterly && avgInterval >= 85 && avgInterval <= 100) {
    return { frequency: 'quarterly', confidence: calculateRecurringConfidence(intervals, 90) };
  }
  return { frequency: null, confidence: 0 };
}

export function analyzeBillsFromTransactions(transactions: TransactionRecord[]): Bill[] {
  const merchantGroups = new Map<string, Array<{ amount: number; date: Date; category: string }>>();

  for (const txn of transactions) {
    if (txn.amount <= 0) continue;
    const key = (txn.merchant_name ?? txn.name).toLowerCase();
    const list = merchantGroups.get(key) ?? [];
    list.push({
      amount: txn.amount,
      date: new Date(txn.date),
      category: txn.category?.[0] ?? 'Other',
    });
    merchantGroups.set(key, list);
  }

  const bills: Bill[] = [];
  for (const [merchant, txns] of merchantGroups.entries()) {
    if (txns.length < 2) continue;
    txns.sort((a, b) => a.date.getTime() - b.date.getTime());

    const { intervals, avgInterval } = computeIntervals(txns.map((t) => t.date));
    const { frequency, confidence } = classifyFrequency(intervals, avgInterval, true);

    if (frequency !== null && confidence >= 0.6) {
      const avgAmount = txns.reduce((sum, t) => sum + t.amount, 0) / txns.length;
      const lastDate = txns[txns.length - 1].date;
      bills.push({
        name: merchant,
        amount: Math.round(avgAmount * 100) / 100,
        dueDate: advanceDateByFrequency(lastDate, frequency),
        frequency,
        category: txns[0].category,
        isRecurring: true,
        confidence,
      });
    }
  }

  return bills;
}

export function analyzeIncomeFromTransactions(transactions: TransactionRecord[]): IncomeSource[] {
  const sourceGroups = new Map<string, Array<{ amount: number; date: Date }>>();

  for (const txn of transactions) {
    if (txn.amount >= 0) continue; // Negative amounts in Plaid = deposits
    const key = (txn.merchant_name ?? txn.name).toLowerCase();
    const list = sourceGroups.get(key) ?? [];
    list.push({ amount: Math.abs(txn.amount), date: new Date(txn.date) });
    sourceGroups.set(key, list);
  }

  const income: IncomeSource[] = [];
  for (const [source, txns] of sourceGroups.entries()) {
    if (txns.length < 2) continue;
    txns.sort((a, b) => a.date.getTime() - b.date.getTime());

    const { intervals, avgInterval } = computeIntervals(txns.map((t) => t.date));
    const { frequency, confidence } = classifyFrequency(intervals, avgInterval, false);

    if (
      (frequency === 'weekly' || frequency === 'biweekly' || frequency === 'monthly') &&
      confidence >= 0.5
    ) {
      const avgAmount = txns.reduce((sum, t) => sum + t.amount, 0) / txns.length;
      const lastDate = txns[txns.length - 1].date;
      income.push({
        name: source,
        amount: Math.round(avgAmount * 100) / 100,
        nextExpected: advanceDateByFrequency(lastDate, frequency),
        frequency,
        confidence,
      });
    }
  }

  return income;
}

export function analyzeSubscriptionCreepFromTransactions(
  transactions: TransactionRecord[],
  now = new Date()
): SubscriptionCreep {
  const merchantGroups = new Map<string, Array<{ amount: number; date: Date }>>();

  for (const txn of transactions) {
    if (txn.amount <= 0 || txn.amount > 200) continue;
    const key = (txn.merchant_name ?? txn.name).toLowerCase();
    const list = merchantGroups.get(key) ?? [];
    list.push({ amount: txn.amount, date: new Date(txn.date) });
    merchantGroups.set(key, list);
  }

  const subscriptions: SubscriptionCreep['subscriptions'] = [];
  const newSubscriptions: SubscriptionCreep['newSubscriptions'] = [];
  const sixtyDaysAgo = new Date(now);
  sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);

  for (const [merchant, txns] of merchantGroups.entries()) {
    if (txns.length < 2) continue;
    txns.sort((a, b) => a.date.getTime() - b.date.getTime());
    const { avgInterval } = computeIntervals(txns.map((t) => t.date));

    if (avgInterval >= 25 && avgInterval <= 35) {
      const avgAmount = txns.reduce((sum, t) => sum + t.amount, 0) / txns.length;
      const firstSeen = txns[0].date;
      const sub = {
        name: merchant,
        amount: Math.round(avgAmount * 100) / 100,
        firstSeen,
        status: 'active' as const,
      };
      subscriptions.push(sub);
      if (firstSeen >= sixtyDaysAgo) {
        newSubscriptions.push(sub);
      }
    }
  }

  const totalMonthly = subscriptions.reduce((sum, s) => sum + s.amount, 0);
  const newTotal = newSubscriptions.reduce((sum, s) => sum + s.amount, 0);
  const previousMonthly = totalMonthly - newTotal;
  const changePercent =
    previousMonthly > 0 ? ((totalMonthly - previousMonthly) / previousMonthly) * 100 : 0;

  const unusedSuggestions: string[] = [];
  const streamingServices = subscriptions.filter((s) => STREAMING_REGEX.test(s.name));
  if (streamingServices.length > 3) {
    unusedSuggestions.push(
      `You have ${streamingServices.length} streaming services - consider rotating them seasonally`
    );
  }

  const potentialSavings =
    streamingServices.length > 3
      ? streamingServices.slice(2).reduce((sum, s) => sum + s.amount, 0)
      : 0;

  return {
    totalMonthly: Math.round(totalMonthly * 100) / 100,
    previousMonthly: Math.round(previousMonthly * 100) / 100,
    changePercent: Math.round(changePercent * 10) / 10,
    subscriptions,
    newSubscriptions,
    potentialSavings: Math.round(potentialSavings * 100) / 100,
    unusedSuggestions,
  };
}
