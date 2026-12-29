/**
 * `ferni users` and `ferni waitlist`: thin wrappers over scripts/*.ts that read
 * or change prod Firestore / Firebase Auth.
 *
 * Three rules, all tested in __tests__/users-admin.test.ts:
 *  - No shell. Every script runs as `npx tsx <script> <args...>` with an
 *    argument array, so an email like `a@b.com; touch /tmp/x` stays one argv
 *    element instead of becoming a second command.
 *  - Deletions are dry runs unless the caller passes --execute AND types the
 *    project id. The scripts check the same id again (scripts/destructive-gate.ts).
 *  - A script's exit code is the command's: when a script refuses or fails, the
 *    command exits nonzero too.
 */

import { spawnSync, type SpawnSyncReturns } from 'child_process';
import { join } from 'path';

export type RunFn = (
  cmd: string,
  args: readonly string[],
  opts: { stdio: 'inherit'; env?: NodeJS.ProcessEnv }
) => Pick<SpawnSyncReturns<Buffer>, 'status'>;

export interface UsersAdminDeps {
  scriptsDir: string;
  /** Asks a question on the terminal and resolves with the answer. */
  ask: (question: string) => Promise<string>;
  run?: RunFn;
  projectId?: string;
}

const defaultRun: RunFn = (cmd, args, opts) => spawnSync(cmd, [...args], opts);

function flagValue(args: readonly string[], name: string, fallback: string): string {
  return args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) || fallback;
}

/**
 * `env` is added to this process's environment for the script only. A script that exits
 * nonzero sets this process's exit code to the same value (1 when a signal killed it).
 */
function runScript(
  deps: UsersAdminDeps,
  script: string,
  args: readonly string[],
  env?: Record<string, string>
): void {
  const run = deps.run ?? defaultRun;
  const { status } = run('npx', ['tsx', join(deps.scriptsDir, script), ...args], {
    stdio: 'inherit',
    ...(env && { env: { ...process.env, ...env } }),
  });
  if (status !== 0) process.exitCode = status ?? 1;
}

/**
 * Runs a deleting script: a dry run unless `--execute` is given and the user
 * types the project id. Returns false when the user did not confirm.
 */
async function runDestructive(
  deps: UsersAdminDeps,
  script: string,
  args: readonly string[],
  scriptArgs: readonly string[] = []
): Promise<boolean> {
  const projectId = deps.projectId ?? 'johnb-2025';
  if (!args.includes('--execute')) {
    console.log(`Dry run. Re-run with --execute to delete (asks you to type the project id).\n`);
    runScript(deps, script, [...scriptArgs, '--dry-run']);
    return true;
  }
  const typed = (await deps.ask(`This DELETES data in ${projectId}. Type the project id: `)).trim();
  if (typed !== projectId) {
    console.log('\nProject id did not match. Nothing was deleted.');
    return false;
  }
  runScript(deps, script, [...scriptArgs, '--execute', `--confirm-project=${typed}`]);
  return true;
}

function requireArg(value: string | undefined, usage: string): value is string {
  if (!value) console.error(`Missing argument. Usage: ${usage}`);
  return !!value;
}

export async function handleUsers(args: string[], deps: UsersAdminDeps): Promise<void> {
  const [subcommand = 'status', target] = args;
  switch (subcommand) {
    case 'list':
      return runScript(deps, 'list-all-users.ts', [`--limit=${flagValue(args, 'limit', '50')}`]);
    case 'show':
      if (requireArg(target, 'ferni users show <email>')) {
        runScript(deps, 'check-my-data.ts', [`--email=${target}`]);
      }
      return;
    case 'dump':
      if (requireArg(target, 'ferni users dump <userId>')) {
        // The script reads its target from FERNI_USER_ID and refuses any id not in
        // MEMORY_EVAL_ALLOWED_UIDS (scripts/lib/allowed-uid.mjs).
        runScript(deps, 'full-user-dump.ts', [], { FERNI_USER_ID: target });
      }
      return;
    case 'grant':
      if (requireArg(target, 'ferni users grant <email>')) {
        runScript(deps, 'grant-access.ts', [`--email=${target}`]);
      }
      return;
    case 'find-rich':
      return runScript(deps, 'find-rich-users.ts', []);
    case 'cleanup':
      await runDestructive(deps, 'cleanup-anonymous-users.ts', args);
      return;
    case 'delete-stale':
      await runDestructive(deps, 'delete-stale-profiles.ts', args);
      return;
    case 'undo-dnc':
      if (requireArg(target, 'ferni users undo-dnc <userId> [--execute]')) {
        await runDestructive(deps, 'undo-own-dnc.ts', args, [`--user=${target}`]);
      }
      return;
    default:
      console.log(`User Management Commands:

  ferni users list [--limit=N]       List users
  ferni users show <email>           Show user details
  ferni users dump <userId>          Full user data dump (userId must be in MEMORY_EVAL_ALLOWED_UIDS)
  ferni users grant <email>          Grant access to a user
  ferni users find-rich              Find users with rich data
  ferni users cleanup [--execute]    Delete anonymous Auth users (dry run by default)
  ferni users delete-stale [--execute]  Delete empty anonymous profiles (dry run by default)
  ferni users undo-dnc <userId> [--execute]  Let Ferni call the user's own verified number again (dry run by default)`);
  }
}

export async function handleWaitlist(args: string[], deps: UsersAdminDeps): Promise<void> {
  const [subcommand = 'status', target] = args;
  const script = 'waitlist-admin.ts';
  const project = ['--project', deps.projectId ?? 'johnb-2025'];
  switch (subcommand) {
    case 'list':
      return runScript(deps, script, ['list', ...project, `--limit=${flagValue(args, 'limit', '20')}`, `--status=${flagValue(args, 'status', 'pending')}`]); // prettier-ignore
    case 'approve':
      if (requireArg(target, 'ferni waitlist approve <email> [--apply]')) {
        runScript(deps, script, ['approve', target, ...project, ...(args.includes('--apply') ? ['--apply'] : [])]); // prettier-ignore
      }
      return;
    case 'unsubscribe':
      if (requireArg(target, 'ferni waitlist unsubscribe <email> [--apply]')) {
        runScript(deps, script, ['unsubscribe', target, ...project, ...(args.includes('--apply') ? ['--apply'] : [])]); // prettier-ignore
      }
      return;
    case 'stats':
    case 'status':
      return runScript(deps, script, ['stats', ...project]);
    case 'export':
      return runScript(deps, script, ['export', ...project, `--output=${flagValue(args, 'output', 'waitlist-export.csv')}`]); // prettier-ignore
    default:
      console.log(`Waitlist Commands (read prod Firestore; approve and unsubscribe are dry runs without --apply):

  ferni waitlist list [--limit=N] [--status=S|all]  List entries, emails masked (default: pending)
  ferni waitlist approve <email> [--apply]          Approve; they get in on their next sign-in
  ferni waitlist unsubscribe <email> [--apply]      Record a reply asking to stop; no more invites
  ferni waitlist stats                              Counts by status and source
  ferni waitlist export [--output=F]                Export the waitlist to CSV`);
  }
}
