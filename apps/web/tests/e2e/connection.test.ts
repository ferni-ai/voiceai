/**
 * E2E Contract Tests — Connection Service & State Lifecycle (real production modules).
 *
 * Exercises `connectionService` (`src/services/connection.service.ts`) and `appState`
 * (`src/state/app.state.ts`) directly rather than mock-only local doubles.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectionService } from '../../src/services/connection.service.js';
import { appState, setConnectionState } from '../../src/state/app.state.js';

describe('Connection Service E2E Contracts', () => {
  beforeEach(() => {
    setConnectionState('disconnected');
  });

  afterEach(async () => {
    await connectionService.disconnect();
    setConnectionState('disconnected');
    vi.restoreAllMocks();
  });

  it('starts disconnected with no room and handles idempotent disconnect cleanly', async () => {
    expect(connectionService.isConnected()).toBe(false);
    expect(connectionService.getRoom()).toBeNull();
    expect(appState.get('connection')).toBe('disconnected');

    await expect(connectionService.disconnect()).resolves.toBeUndefined();
    expect(connectionService.isConnected()).toBe(false);
  });

  it('fails closed cleanly when token fetch fails without leaving a dangling room', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network offline'));

    const connected = await connectionService.connect();
    expect(connected).toBe(false);
    expect(connectionService.isConnected()).toBe(false);
    expect(connectionService.getRoom()).toBeNull();
    expect(connectionService.getLastFailure()).not.toBeNull();
  });

  it('aborts an in-flight connect cleanly via AbortSignal', async () => {
    const controller = new AbortController();
    controller.abort();

    const connected = await connectionService.connect({ signal: controller.signal });
    expect(connected).toBe(false);
    expect(connectionService.getRoom()).toBeNull();
  });
});
