/**
 * Where the app logger's lines go (safe-logger.ts owns the logger; this module owns its streams).
 *
 * JSON lines on stderr; in the deployed agent's processes, the lines below error on stdout.
 * Module loggers once bound to LiveKit's logger, whose stdout in a job process was then
 * dropped, and their lines were missing from deployed calls (TURN_METRICS, tool counts, turn
 * intelligence): one sink of our own serves the worker and every job.
 *
 * The agent log (Cloud Logging) gives a line its severity from the stream it arrived on, not
 * from its level. On dev, 2026-12-13, every one of our 172,645 stderr lines was ERROR, info
 * included, and every one of 6,889 SDK stdout lines INFO, so real errors were lost in the
 * noise. So the worker and each job child call routeAppLogsByLevel (initializeSdkLogger does):
 * info, warn and debug go to stdout (INFO), error and fatal stay on stderr (ERROR). A job child
 * inherits both streams from the worker (job-runner.ts). Every other process (scripts, CLIs,
 * tests) keeps stderr only, since its stdout may be its output.
 */
import pino from 'pino';

let routeByLevel = false;
const ERROR_LEVEL = 50; // pino's number for error

/**
 * Sends this process's app log lines below error to stdout from here on; error and
 * fatal stay on stderr. Loggers bound earlier follow too: the choice is made at each
 * write. Deployed agent processes only: elsewhere stdout may be a program's output.
 */
export function routeAppLogsByLevel(): void {
  routeByLevel = true;
}

/**
 * An fd, written off the event loop. A pipe write is synchronous on Linux, and
 * a call's logs were the largest CPU owner left on a worker's first call (2.6 s
 * of 18.7 s busy, dev 2026-10-12): every line blocked the loop the VAD and the
 * reply's audio share. SonicBoom writes from libuv and batches what queues up
 * meanwhile; maxWrite stays at PIPE_BUF so a batch can't interleave with a line
 * another writer puts on the same fd. pino flushes it synchronously on exit.
 */
function fdDest(fd: 1 | 2): SonicDest {
  return wrapFd(pino.destination({ dest: fd, sync: false, maxWrite: 4096 }));
}
/** What appStream's caller wraps each fd destination in (safe-logger: its phone redaction). */
let wrapFd = <T>(dest: T): T => dest;
type SonicDest = ReturnType<typeof pino.destination> & { _writing?: boolean };
let errDest: SonicDest | null = null;
let outDest: SonicDest | null = null;

/** Where a line of `level` goes. Tests keep process.stderr and process.stdout, which they spy on. */
function destFor(level: number): { write: (line: string) => unknown } {
  const vitest = Boolean(process.env.VITEST);
  if (routeByLevel && level < ERROR_LEVEL) return vitest ? process.stdout : (outDest ??= fdDest(1));
  return vitest ? process.stderr : (errDest ??= fdDest(2));
}

/**
 * pino's destination: each line to stdout or stderr by its level (pino sets lastLevel first).
 * `wrap` is applied to each fd destination as it opens.
 */
export function appStream(wrap: <T>(dest: T) => T): pino.DestinationStream {
  wrapFd = wrap;
  const router = {
    [Symbol.for('pino.metadata')]: true,
    lastLevel: 0,
    write: (line: string): void => {
      destFor(router.lastLevel).write(line);
    },
    /** Flushes every fd destination opened so far; the first failure, if any, reaches `cb`. */
    flush: (cb: (error?: Error | null) => void): void => {
      const dests = liveDests();
      let left = dests.length;
      let failed: Error | null = null;
      if (left === 0) return void cb();
      for (const dest of dests) {
        dest.flush((error) => {
          failed ??= error ?? null;
          left -= 1;
          if (left === 0) cb(failed);
        });
      }
    },
  };
  return router;
}

/** The fd destinations opened so far (none in tests, which keep process.stdout/stderr). */
export function liveDests(): SonicDest[] {
  return [errDest, outDest].filter((dest): dest is SonicDest => dest !== null);
}

export interface FlushedDest {
  once: (event: 'drain', listener: () => void) => unknown;
  _writing?: boolean; // SonicBoom's, not public: a version without it gets the bounded wait
}

/** Resolves once `dest` has no write in flight, or after waitMs. */
export function drained(dest: FlushedDest, waitMs: number): Promise<void> {
  if (dest._writing === false) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, waitMs);
    dest.once('drain', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}
