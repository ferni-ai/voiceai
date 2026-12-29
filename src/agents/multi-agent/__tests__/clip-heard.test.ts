import { afterEach, describe, expect, it } from 'vitest';

import { onTurnTiming, type TurnTimingKind } from '../../../speech/output-control/turn-timing.js';
import { clipHeard } from '../clip-heard.js';

let off: () => void = () => {};
afterEach(() => off());

function listen(): Array<[string, TurnTimingKind, number]> {
  const seen: Array<[string, TurnTimingKind, number]> = [];
  off = onTurnTiming((sid, kind, ms) => seen.push([sid, kind, ms]));
  return seen;
}

describe('clipHeard', () => {
  it('reports a tool acknowledgement as ackClip, so the receipt fills audio.ackClipMs', () => {
    const seen = listen();
    expect(clipHeard('RM_1', () => 40)(true, 'ackClip')).toBe(true);
    expect(seen).toEqual([['RM_1', 'ackClip', 40]]);
  });

  it('reports an opening clip as openerAudio, as before', () => {
    const seen = listen();
    clipHeard('RM_1', () => 25)(true);
    expect(seen).toEqual([['RM_1', 'openerAudio', 25]]);
  });

  it('reports nothing for a clip that did not play, and passes false through', () => {
    const seen = listen();
    expect(clipHeard('RM_1', () => 25)(false, 'ackClip')).toBe(false);
    expect(seen).toEqual([]);
  });
});
