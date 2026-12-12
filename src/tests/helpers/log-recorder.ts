/**
 * A logger that records every call, for a `vi.mock` factory of `utils/safe-logger.js`, and a
 * check that no recorded line carries a person's name (#4978).
 *
 * Use inside the factory (it cannot see a top-level import, the factory is hoisted):
 *   const { recordingLogger } = await import('<path>/tests/helpers/log-recorder.js');
 *   const logger = recordingLogger(h.lines);
 *   return { ...(await importOriginal<object>()), createLogger: () => logger, getLogger: () => logger };
 */

export interface LoggedLine {
  level: string;
  fields: unknown;
  msg: unknown;
}

type Record = (fields: unknown, msg?: unknown) => void;
export interface RecordingLogger {
  trace: Record;
  debug: Record;
  info: Record;
  warn: Record;
  error: Record;
  fatal: Record;
  child: () => RecordingLogger;
}

export function recordingLogger(lines: LoggedLine[]): RecordingLogger {
  const at =
    (level: string): Record =>
    (fields, msg) => {
      lines.push({ level, fields, msg });
    };
  const logger: RecordingLogger = {
    trace: at('trace'),
    debug: at('debug'),
    info: at('info'),
    warn: at('warn'),
    error: at('error'),
    fatal: at('fatal'),
    child: () => logger,
  };
  return logger;
}

/** The recorded lines that carry any of `names`, in their fields or their message. */
export function linesNaming(lines: LoggedLine[], names: string[]): LoggedLine[] {
  return lines.filter((line) => {
    const text = JSON.stringify([line.fields, line.msg]).toLowerCase();
    return names.some((name) => text.includes(name.toLowerCase()));
  });
}

/** The fields of the first line logged with `msg`; undefined when no such line was logged. */
export function fieldsOf(lines: LoggedLine[], msg: string): unknown {
  return lines.find((line) => line.msg === msg)?.fields;
}
