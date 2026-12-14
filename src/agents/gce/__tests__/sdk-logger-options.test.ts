import { loggerOptions } from '@livekit/agents';
import { describe, expect, it, vi } from 'vitest';
import { routeAppLogsByLevel } from '../../../utils/safe-logger-streams.js';
import { initializeSdkLogger } from '../sdk-logger-options.js';

// Routing for real would move this process's own log lines to stdout.
vi.mock('../../../utils/safe-logger-streams.js', () => ({ routeAppLogsByLevel: vi.fn() }));

/** The options the SDK logger was started with, as the SDK itself records them. */
function startedWith(env: Record<string, string>): unknown {
  initializeSdkLogger(env);
  return loggerOptions();
}

describe('initializeSdkLogger', () => {
  it('writes JSON records when deployed', () => {
    expect(startedWith({ NODE_ENV: 'production' })).toEqual({ pretty: false, level: 'info' });
  });

  it('pretty-prints for local development', () => {
    expect(startedWith({ NODE_ENV: 'development' })).toMatchObject({ pretty: true });
    expect(startedWith({})).toMatchObject({ pretty: true });
  });

  it('routes our app log lines by level (stdout below error), as both processes start', () => {
    vi.mocked(routeAppLogsByLevel).mockClear();
    initializeSdkLogger({ NODE_ENV: 'production' });
    expect(routeAppLogsByLevel).toHaveBeenCalledTimes(1);
  });

  it('takes the level from LOG_LEVEL', () => {
    expect(startedWith({ NODE_ENV: 'production', LOG_LEVEL: 'debug' })).toMatchObject({
      level: 'debug',
    });
  });
});
