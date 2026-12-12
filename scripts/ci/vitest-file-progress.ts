/**
 * Vitest reporter for the unit shards: a line when each test file starts and when it ends,
 * written to stdout as it happens, and every few minutes the files still running.
 *
 * Why (#4724): unit shard 1/4 sometimes runs to the job's time limit, and GitHub keeps no log
 * for a job cancelled that way. The default reporter prints a file only when it ends, so a file
 * that never ends never shows. With these lines in the live log, the last "still running" line
 * before a cancel names the file.
 *
 * It only writes; it changes no test, order or timeout.
 *
 * @module scripts/ci/vitest-file-progress
 */
import { relative } from 'path';
import type { Reporter, TestModule } from 'vitest/node';

/** How often the files still running are listed. */
export const OPEN_EVERY_MS = 5 * 60_000;

export interface ProgressDeps {
  write: (line: string) => void;
  now: () => number;
  every: (fn: () => void, ms: number) => { unref?: () => unknown };
  stop: (handle: unknown) => void;
  root: string;
}

const realDeps = (): ProgressDeps => ({
  write: (line) => void process.stdout.write(`${line}\n`),
  now: Date.now,
  every: (fn, ms) => setInterval(fn, ms),
  stop: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
  root: process.cwd(),
});

export default class FileProgressReporter implements Reporter {
  private readonly deps: ProgressDeps;
  private readonly open = new Map<string, number>();
  private timer: unknown;

  constructor(deps: Partial<ProgressDeps> = {}) {
    this.deps = { ...realDeps(), ...deps };
  }

  onTestRunStart(): void {
    const handle = this.deps.every(() => this.listOpen(), OPEN_EVERY_MS);
    handle.unref?.(); // never what keeps a finished run alive
    this.timer = handle;
  }

  onTestModuleStart(module: TestModule): void {
    this.open.set(this.path(module), this.deps.now());
    this.deps.write(`[file] start ${this.path(module)}`);
  }

  onTestModuleEnd(module: TestModule): void {
    const path = this.path(module);
    const ms = this.deps.now() - (this.open.get(path) ?? this.deps.now());
    this.open.delete(path);
    this.deps.write(`[file] end ${path} ${ms} ms ${module.state()}`);
  }

  onTestRunEnd(): void {
    if (this.timer !== undefined) this.deps.stop(this.timer);
    this.timer = undefined;
    this.listOpen();
  }

  /** The files started and not ended, oldest first, with how long each has run. */
  listOpen(): void {
    const at = this.deps.now();
    for (const [path, since] of [...this.open].sort((a, b) => a[1] - b[1]))
      this.deps.write(`[file] still running ${path} ${Math.round((at - since) / 1000)} s`);
  }

  private path(module: TestModule): string {
    return relative(this.deps.root, module.moduleId);
  }
}
