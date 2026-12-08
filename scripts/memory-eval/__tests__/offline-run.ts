/**
 * For rows that run a memory-eval CLI in a child process: a time bound, an environment with no
 * model credentials, and an import that refuses the network and says how often it was tried.
 */

// spawnSync blocks the worker, so vitest's own timeout can't stop a hung CLI: SIGKILL at 60 s.
export const bounded = { timeout: 60_000, killSignal: 'SIGKILL', encoding: 'utf8' } as const;

/**
 * Refuses every network connection and lookup, and says on exit how many were tried. A connect to
 * a local socket file (tsx's own IPC between its processes) is not the network and goes through.
 */
export const TRAP = `data:text/javascript,${encodeURIComponent(`
import net from 'node:net';
import dns from 'node:dns';
let tries = 0;
const refuse = () => { tries += 1; throw new Error('no network in an offline run'); };
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const path = typeof first === 'string' && Number.isNaN(Number(first)) ? first : first?.path;
  return path ? connect.apply(this, args) : refuse();
};
dns.lookup = refuse;
dns.promises.lookup = refuse;
process.on('exit', () => process.stderr.write('network tries: ' + tries + '\\n'));
`)}`;

/** The environment of a run with no model credentials and supersession unset. */
export function offlineEnv(over: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...over };
  for (const key of [
    'OPENAI_API_KEY',
    'GOOGLE_CLOUD_PROJECT',
    'USE_VERTEX_AI',
    'FACT_SUPERSESSION',
  ])
    delete env[key];
  return env;
}
