/**
 * Verifies voice agent health server port precedence and Firestore emulator
 * collision avoidance (firebase.json / start-signed-in-stack.sh bind port 8080).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const listenSpy = vi.fn();

vi.mock('http', () => ({
  createServer: vi.fn(() => ({
    listen: listenSpy,
    on: vi.fn(),
    close: vi.fn(),
  })),
}));

vi.mock('ws', () => ({
  WebSocketServer: vi.fn(() => ({
    on: vi.fn(),
    close: vi.fn(),
    clients: new Set(),
  })),
}));

describe('startHealthCheckServer port resolution', () => {
  const saved: Record<string, string | undefined> = {};
  const keys = ['VOICE_AGENT_HEALTH_PORT', 'PORT', 'FIRESTORE_EMULATOR_HOST'] as const;

  beforeEach(() => {
    listenSpy.mockReset();
    for (const k of keys) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
  });

  afterEach(() => {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it('defaults to 8080 when neither port env nor FIRESTORE_EMULATOR_HOST is set', async () => {
    const { startHealthCheckServer } = await import('../health-server.js');
    startHealthCheckServer('voice-agent-test');
    expect(listenSpy).toHaveBeenCalledWith(8080, '0.0.0.0', expect.any(Function));
  });

  it('defaults to 8081 when FIRESTORE_EMULATOR_HOST is set to avoid port 8080 collision', async () => {
    process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    const { startHealthCheckServer } = await import('../health-server.js');
    startHealthCheckServer('voice-agent-test');
    expect(listenSpy).toHaveBeenCalledWith(8081, '0.0.0.0', expect.any(Function));
  });

  it('honors PORT when explicitly set even if FIRESTORE_EMULATOR_HOST is set', async () => {
    process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    process.env.PORT = '9091';
    const { startHealthCheckServer } = await import('../health-server.js');
    startHealthCheckServer('voice-agent-test');
    expect(listenSpy).toHaveBeenCalledWith(9091, '0.0.0.0', expect.any(Function));
  });

  it('gives VOICE_AGENT_HEALTH_PORT highest precedence over PORT and FIRESTORE_EMULATOR_HOST', async () => {
    process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    process.env.PORT = '8080';
    process.env.VOICE_AGENT_HEALTH_PORT = '8089';
    const { startHealthCheckServer } = await import('../health-server.js');
    startHealthCheckServer('voice-agent-test');
    expect(listenSpy).toHaveBeenCalledWith(8089, '0.0.0.0', expect.any(Function));
  });
});
