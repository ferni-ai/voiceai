/**
 * Whether a judged commitment is plainly ordinary, so it may show in the app and get a text
 * (JUDGED_ORDINARY_FOLLOW_UPS, #6519). Seth chose this on 2026-12-29, relaxing #2128 for
 * ordinary promises only: "book the dentist Friday" may show; "pay back the $200" or "reset
 * my bank password" never does.
 *
 * Both have to hold. The judge said it is not about money or a credential (an explicit false,
 * in any language), and this fixed rule finds no sign of either: no number past a clock time
 * or a date, no currency, no credential word (commitment-span-guard.ts), and none of the
 * money and account words below. The word list is English; the judge covers other languages.
 * Every other judged commitment stays as it was: raised only on a call.
 *
 * Pure: no I/O.
 *
 * @module services/superhuman/ordinary-commitment
 */

import { canon, hasSecret, namesNumberOrMoney } from './commitment-span-guard.js';

/** Money moving, owed or held, accounts that guard it, and codes or keys. Whole words. */
const MONEY_OR_ACCOUNT = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${[
    'pay|pays|paid|paying|payment|payments|repay|repaid|payback|reimburse',
    'lend|lends|lent|loan|loans|owe|owes|owed|owing|borrow|borrows|borrowed|debt|debts',
    'venmo|zelle|paypal|cash ?app|wire|wiring|transfer|deposit|withdraw|refund|invoice',
    'money|cash|cheque|salary|tax|taxes|rent|mortgage|bill|bills|donate|tip|wallet|irs',
    'bank|banking|account|accounts|login|log in|sign in|username',
    '(?:credit|debit|gift|bank) card|card number|crypto|bitcoin|invest|investing|stocks?',
    'bet|bets|betting|gamble|gambling|lottery',
    // A code or key with no number said: "send Mike the code", "the gate code".
    'code|codes|pin|pins|passcode|password|passwords|combo|combination|key|keys|lockbox|alarm',
  ].join('|')})(?![\\p{L}\\p{N}])`,
  'iu'
);

/** The judge's verdict and the fixed rule, over every field that would be shown. */
export function plainlyOrdinary(
  judgeSaidPlain: boolean,
  fields: ReadonlyArray<string | undefined>
): boolean {
  if (!judgeSaidPlain) return false;
  return fields.every((field) => {
    if (field === undefined || field.trim() === '') return true;
    return !hasSecret(field) && !namesNumberOrMoney(field) && !MONEY_OR_ACCOUNT.test(canon(field));
  });
}
