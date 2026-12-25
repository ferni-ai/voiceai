/**
 * Who a goal tool acts for: the session's user, never a model argument.
 *
 * Goals persist per user (LifeDataStore), so a user id the model could name, or a shared
 * 'default' bucket for callers with none, would let one caller read or write another's
 * goals (#4921). The user is resolved exactly as the tool registry's userId guard does it
 * (trustedUserId): the build ctx's real user first, then the run context's
 * (opts.ctx.userData.userId). A call that names no account gets a per-session anon: id
 * there, which a goal tool refuses.
 */
import { trustedUserId } from '../../registry/user-id-guard.js';
import type { ToolContext } from '../../registry/types.js';
import { namesNoAccount } from '../../../utils/synthetic-user.js';

/** Said when there is no account to keep goals for; nothing is read or stored. */
const NO_ACCOUNT_REPLY = "I can keep track of goals once I know it's you.";

/** Tools built outside the registry (a persona's own tool set) have no build ctx. */
const NO_BUILD_CTX: Pick<ToolContext, 'userId'> = { userId: '' };

/**
 * Wraps a goal tool's execute so it runs for the session's user, or refuses when there's no
 * account. `built` is the ctx the registry built the tool with, when there is one.
 */
export function forCaller<A, R>(
  built: Pick<ToolContext, 'userId'> | undefined,
  run: (userId: string, args: A) => Promise<R>
): (args: A, opts?: unknown) => Promise<R | string> {
  return async (args, opts) => {
    const userId = trustedUserId(built ?? NO_BUILD_CTX, opts);
    if (namesNoAccount(userId)) return NO_ACCOUNT_REPLY;
    return run(userId, args);
  };
}
