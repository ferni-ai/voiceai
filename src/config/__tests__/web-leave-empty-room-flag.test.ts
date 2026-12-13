/**
 * WEB_LEAVE_EMPTY_ROOM is the registry entry for the web call leaving a room Ferni has
 * left (apps/web/src/config/leave-empty-room-flag.ts, #5210). The web app reads
 * VITE_WEB_LEAVE_EMPTY_ROOM, not the registry, so nothing else fails if this entry is
 * deleted or changed. This pins it: off, owned by voice, an experiment with an expiry.
 */
import { describe, expect, it } from 'vitest';
import { FLAG_MANIFEST } from '../flag-manifest.js';

describe('WEB_LEAVE_EMPTY_ROOM registry entry', () => {
  it('is registered off, owned by voice, as an experiment tracked by #5210 with an expiry', () => {
    expect(FLAG_MANIFEST).toHaveProperty('WEB_LEAVE_EMPTY_ROOM');
    expect(FLAG_MANIFEST.WEB_LEAVE_EMPTY_ROOM).toMatchObject({
      default: 'off',
      owner: 'voice',
      kind: 'experiment',
      expires: '2027-03-13',
      issue: '#5210',
    });
  });
});
