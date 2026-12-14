/**
 * Run by app-log-streams.test.ts as its own process. APP_LOG_SETUP=sdk starts logging the way
 * the worker and the job child do (initializeSdkLogger); none skips that, as a script does. A
 * logger bound before the setup logs once more after it. Then one line per level, and the exit
 * through flushLogs. Text is invented.
 */
export {};

const { createLogger, flushLogs } = await import('../../../utils/safe-logger.js');

const early = createLogger({ module: 'StreamEarly' });
early.info('bound before setup');

if (process.env.APP_LOG_SETUP === 'sdk') {
  const { initializeSdkLogger } = await import('../sdk-logger-options.js');
  initializeSdkLogger();
}

const rows = createLogger({ module: 'StreamRows' });
rows.info({ n: 1 }, 'row info');
rows.warn({ n: 2 }, 'row warn');
rows.error({ n: 3 }, 'row error');
early.info('early after setup');

await flushLogs();
process.exit(0);
