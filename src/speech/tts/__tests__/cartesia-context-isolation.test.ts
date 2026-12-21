import { afterEach, describe, expect, it } from 'vitest';

import {
  clearAllContexts,
  clearSessionContextId,
  getCartesiaContextOptions,
  getSessionContextId,
  setSessionContextId,
} from '../cartesia-context-patch.js';

describe('cartesia-context-patch concurrent session isolation', () => {
  afterEach(() => {
    clearAllContexts();
  });

  it('keeps context IDs isolated across concurrent sessions and refuses ambiguous lookups', () => {
    setSessionContextId('sess-a', 'ctx-alpha');
    setSessionContextId('sess-b', 'ctx-beta');

    expect(getSessionContextId('sess-a')).toBe('ctx-alpha');
    expect(getSessionContextId('sess-b')).toBe('ctx-beta');
    expect(getCartesiaContextOptions('sess-a')).toEqual({
      contextId: 'ctx-alpha',
      continueContext: true,
    });

    // Omitting sessionId when multiple calls are active returns null rather than leaking sess-b
    expect(getSessionContextId()).toBeNull();
    expect(getCartesiaContextOptions()).toBeUndefined();

    // Clearing without sessionId does not delete another caller's context
    clearSessionContextId();
    expect(getSessionContextId('sess-a')).toBe('ctx-alpha');
    expect(getSessionContextId('sess-b')).toBe('ctx-beta');

    // Explicit clear only removes the targeted session
    clearSessionContextId('sess-a');
    expect(getSessionContextId('sess-a')).toBeNull();
    expect(getSessionContextId('sess-b')).toBe('ctx-beta');
  });
});
