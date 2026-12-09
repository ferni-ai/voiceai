/**
 * Who a goal tool acts for: the caller in the tool run context, never a model argument.
 *
 * Goals persist per user (LifeDataStore), so a user id the model could name, or a shared
 * 'default' bucket for callers with none, would let one caller read or write another's
 * goals (#4921). The run context carries the session's user the same way the habits,
 * ambient-mode and calendar tools read it (ctx.userData.userId).
 */
import { namesNoAccount } from '../../../utils/synthetic-user.js';

/** Said when there is no account to keep goals for; nothing is read or stored. */
const NO_ACCOUNT_REPLY = "I can keep track of goals once I know it's you.";

type RunOptions = { ctx?: { userData?: unknown } } | undefined;

/** Wraps a goal tool's execute so it runs for the caller, or refuses when there's no account. */
export function forCaller<A, R>(
  run: (userId: string, args: A) => Promise<R>
): (args: A, opts?: RunOptions) => Promise<R | string> {
  return async (args, opts) => {
    const userId = (opts?.ctx?.userData as { userId?: unknown } | undefined)?.userId;
    if (typeof userId !== 'string' || namesNoAccount(userId)) return NO_ACCOUNT_REPLY;
    return run(userId, args);
  };
}
