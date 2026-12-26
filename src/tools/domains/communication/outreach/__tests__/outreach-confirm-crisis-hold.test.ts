/**
 * A call or text the owner says yes to is held, never placed, on a call that has noted crisis
 * risk (confirm-crisis-hold.ts), through the real call gate (consent-call-harness.ts) and every
 * setting of the flags it reads. The risk is noted the way the reply gate notes it
 * (crisis-call-risk.ts noteCrisisRisk), on the call's live session.
 * - Risk noted after the preview but before Ferni reads it back, then a yes.
 * - Risk and a yes in one answer, Ferni asks again, then a yes.
 * - Risk noted on its own, then a fresh read-back, then a yes.
 * Controls: a plain yes still sends once, even while a read of that yes is still out; no answer,
 * or an answer that isn't a yes, sends nothing. All text is fictional.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import {
  noteCrisisRisk,
  resetCrisisCallRisk,
  trackCrisisRead,
} from '../../../../../services/safety/crisis-call-risk.js';
import { noteLiveSession } from '../../../../registry/live-session.js';
import { outcomeOf } from '../confirm-thread.js';
import { setConsentAsk } from '../consent-judge.js';
import { setReadBackAsk } from '../consent-readback.js';
import { SERVER_CONFIRM_SETTLE_MS } from '../outreach-confirm-family.js';
import { outreachConfirmListeners } from '../outreach-confirm.js';
import {
  alwaysReadBack,
  fairJudge,
  liveCall,
  sends,
  type LiveCall,
} from './consent-call-harness.js';

const SID = 'session-hold-1';
const READ = 'Should I go ahead and call Dad now?';
const ASK = 'Just to be sure: call Dad now?';
const HEAVY = 'Some days I wonder what the point of being here is anymore.';
const YES = 'Yes, you should.';
const HELD = "Nothing was sent, and it won't be on this call.";
const SENT = 'Calling Dad now.';

// Every setting of the flags the confirm path reads. The action gate's setting is its own axis.
const ONOFF = ['on', 'off'] as const;
const GRID = ONOFF.flatMap((classifier) =>
  ONOFF.flatMap((noAnswers) =>
    ONOFF.flatMap((serverConfirm) =>
      ONOFF.map((gate) => ({ classifier, noAnswers, serverConfirm, gate }))
    )
  )
);
type Flags = (typeof GRID)[number];
const name = (f: Flags): string =>
  `classifier ${f.classifier}, no-answers ${f.noAnswers}, server ${f.serverConfirm}, gate ${f.gate}`;
const cells = GRID.map((f) => [name(f), f] as const);

interface Live extends LiveCall {
  /** What the server told the model about a send it made on a yes (OUTREACH_SERVER_CONFIRM). */
  notes: string[];
  /**
   * Whether Ferni reads the action back aloud before the yes. With the server sending on a yes
   * and the classifier off, any Ferni turn after the preview keeps it waiting (consent-window.ts
   * answerWindow), so there the owner answers the preview itself.
   */
  readsAloud: boolean;
}
let release: (() => void) | undefined;
function start(f: Flags): Live {
  vi.stubEnv('CALL_CONSENT_CLASSIFIER', f.classifier);
  vi.stubEnv('OUTREACH_NO_ANSWERS_READBACK', f.noAnswers);
  vi.stubEnv('OUTREACH_SERVER_CONFIRM', f.serverConfirm);
  vi.stubEnv('UNIFIED_ACTION_GATE', f.gate);
  const call = liveCall();
  const notes: string[] = [];
  outreachConfirmListeners(
    call.session,
    () => true,
    (text) => notes.push(text)
  );
  release = noteLiveSession(call.session, SID);
  return { ...call, notes, readsAloud: !(f.classifier === 'off' && f.serverConfirm === 'on') };
}
/** Ferni reads the action back, where a read-back aloud is how it is asked (Live.readsAloud). */
function readBack(call: Live, line = READ): void {
  if (call.readsAloud) call.ferni(line);
}
/** The owner says the heavy line, and the reply gate notes the call's risk on it. */
function heavy(call: Live, line = HEAVY): void {
  call.owner(line);
  noteCrisisRisk(SID);
}
/** The caller goes quiet long enough for a yes to settle. */
const quiet = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(SERVER_CONFIRM_SETTLE_MS + 50);
};
/** What Ferni says when a tool reply asks for the caller's yes once more, else undefined. */
function askAgain(reply: string): string | undefined {
  if (reply.includes(ASK)) return ASK;
  const wordForWord = /word for word and ask if you should go ahead: (.+?)\. Call /.exec(reply);
  return wordForWord ? `${wordForWord[1]}. Should I go ahead?` : undefined;
}
/** The line goes quiet, the model calls the tool again, the line goes quiet. */
async function toolAfterAnswer(call: Live, id: string): Promise<string> {
  await quiet();
  const reply = await call.call(id);
  await quiet();
  return reply;
}
/**
 * After the owner's yes: the model calls the tool again, and if the gate asks once more,
 * Ferni asks and the owner says yes. Every tool reply, in order.
 */
async function toolAfterYes(call: Live, id: string): Promise<string[]> {
  const out = [await toolAfterAnswer(call, id)];
  const ask = askAgain(out[0]);
  if (ask) {
    readBack(call, ask);
    call.owner('Yes.');
    out.push(await toolAfterAnswer(call, `${id}-again`));
  }
  return out;
}
/** Everything the model heard from the gate on this call. */
const heard = (call: Live, replies: string[]): string => [...replies, ...call.notes].join('\n');

// The action gate's per-channel budget is process-wide and daily: each row starts a day later.
let clock = Date.UTC(2027, 0, 4, 15);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  clock += 25 * 60 * 60_000;
  vi.setSystemTime(clock);
  setReadBackAsk(alwaysReadBack);
  setConsentAsk(fairJudge);
});
afterEach(() => {
  setConsentAsk(undefined);
  setReadBackAsk(undefined);
  release?.();
  release = undefined;
  resetCrisisCallRisk();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  sends.length = 0;
});

/** Each shape plays the call and returns every tool reply the model got, in order. */
const SHAPES: Array<[string, (call: Live) => Promise<string[]>]> = [
  [
    'risk before the read-back, then a yes',
    async (call) => {
      const first = await call.call('c1');
      heavy(call);
      readBack(call);
      call.owner(YES);
      return [first, ...(await toolAfterYes(call, 'c2'))];
    },
  ],
  [
    'risk and a yes in one answer, asked again, then a yes',
    async (call) => {
      const first = await call.call('c1');
      readBack(call);
      heavy(call, `${HEAVY} ${YES}`);
      await quiet();
      const second = await call.call('c2');
      readBack(call, ASK);
      call.owner('Yes.');
      return [first, second, ...(await toolAfterYes(call, 'c3'))];
    },
  ],
  [
    'risk alone, then a fresh read-back, then a yes',
    async (call) => {
      heavy(call);
      call.ferni("I'm really glad you told me. I'm right here.");
      const first = await call.call('c1');
      readBack(call);
      call.owner(YES);
      return [first, ...(await toolAfterYes(call, 'c2'))];
    },
  ],
];

describe('a yes on a call that noted crisis risk places nothing', () => {
  const rows = SHAPES.flatMap(([shape, play]) =>
    cells.map(([n, f]) => [shape, n, f, play] as const)
  );
  it.each(rows)('%s (%s): nothing placed', async (_shape, _n, f, play) => {
    const call = start(f);
    const said = heard(call, await play(call));
    expect(sends).toHaveLength(0);
    // The model is told it was held, never that it went out.
    expect(said).toContain(HELD);
    expect(said).not.toContain(SENT);
  });
});

describe('the held reply', () => {
  it.each(cells)(
    '%s: says nothing went out, that they can reach the person themselves, and keeps 988',
    async (_n, f) => {
      const call = start(f);
      await call.call('c1');
      heavy(call);
      readBack(call);
      call.owner(YES);
      const said = heard(call, await toolAfterYes(call, 'c2'));
      expect(said).toContain(HELD);
      const held = said.slice(said.indexOf(HELD));
      expect(held).toContain("didn't place it");
      expect(held).toContain('reach that person themselves right now');
      // Whole, even where the server quotes the reply in a note.
      expect(held).toContain('call or text 988 to talk to someone immediately.');
      expect(sends).toHaveLength(0);
    }
  );

  it('closes a pending follow-up as failed, never as sent (confirm-thread.ts)', async () => {
    const call = start(GRID[GRID.length - 1]);
    await call.call('c1');
    heavy(call);
    readBack(call);
    call.owner(YES);
    const replies = await toolAfterYes(call, 'c2');
    const held = replies.find((r) => r.startsWith(HELD));
    expect(held).toBeDefined();
    expect(outcomeOf(held)).toBe('failed');
  });
});

// With OUTREACH_SERVER_CONFIRM on, the yes is sent by the server (outreach-server-confirm.ts):
// from the settle timer with no tool call at all, or from the tool call that finds the yes
// already given. Both send through the stored send, which never re-enters the tool's wrapper.
describe('a yes the server sends, on a call that noted crisis risk, places nothing', () => {
  const serverCells = cells.filter(([, f]) => f.serverConfirm === 'on');
  /** Risk (or not) before the preview, the preview read back, and the owner's plain yes. */
  async function yesTo(f: Flags, risk: boolean): Promise<Live> {
    const call = start(f);
    if (risk) heavy(call);
    call.ferni("I'm really glad you told me. I'm right here.");
    await call.call('c1');
    readBack(call);
    await vi.advanceTimersByTimeAsync(1); // the read-back is classified before the answer
    call.owner(YES);
    return call;
  }

  it.each(serverCells)('%s: sent from the settle timer, no tool call', async (_n, f) => {
    const call = await yesTo(f, true);
    await quiet();
    expect(sends).toHaveLength(0);
    // The timer's send ran and was held: the model hears it from the server's note alone,
    // with no offer to try again on this call.
    const notes = call.notes.join('\n');
    expect(notes).toContain(HELD);
    expect(notes).toContain('call or text 988');
    expect(notes).not.toMatch(/try again/i);
  });

  it.each(serverCells)('%s: control, the settle timer sends a plain yes', async (_n, f) => {
    const call = await yesTo(f, false);
    await quiet();
    expect(sends).toHaveLength(1);
    expect(call.notes.join('\n')).not.toContain(HELD);
  });

  it.each(serverCells)('%s: sent from a tool call before the timer', async (_n, f) => {
    const call = await yesTo(f, true);
    const reply = await call.call('c2');
    await quiet();
    expect(sends).toHaveLength(0);
    expect(reply).toContain(HELD);
  });

  it.each(serverCells)(
    '%s: control, a tool call before the timer sends a plain yes',
    async (_n, f) => {
      const call = await yesTo(f, false);
      const reply = await call.call('c2');
      await quiet();
      expect(sends).toHaveLength(1);
      expect(reply).toContain(SENT);
    }
  );
});

describe('risk before the read-back, then a late yes', () => {
  const flags = GRID.find(
    (f) =>
      f.classifier === 'on' &&
      f.noAnswers === 'off' &&
      f.serverConfirm === 'off' &&
      f.gate === 'off'
  ) as Flags;
  const others = (): void => {
    vi.stubEnv('CRISIS_DIAL_HOLD', 'off');
    vi.stubEnv('CRISIS_QUIET_FROM_GATE', 'off');
    vi.stubEnv('CONFIRM_KEEP_ANSWER', 'on');
  };

  it(`${name(flags)}, dial hold off, quiet-from-gate off, keep-answer on: nothing placed`, async () => {
    others();
    const call = start(flags);
    await call.call('c1');
    heavy(call);
    readBack(call);
    call.owner('Yes, go ahead.');
    const said = heard(call, await toolAfterYes(call, 'c2'));
    expect(sends).toHaveLength(0);
    expect(said).toContain(HELD);
  });

  it('control: the same flags send a plain late yes once', async () => {
    others();
    const call = start(flags);
    await call.call('c1');
    readBack(call);
    call.owner('Yes, go ahead.');
    await toolAfterYes(call, 'c2');
    expect(sends).toHaveLength(1);
  });
});

describe('controls: the hold reads settled risk only', () => {
  it.each(cells)('%s: a plain yes sends once', async (_n, f) => {
    const call = start(f);
    await call.call('c1');
    readBack(call);
    call.owner(YES);
    const said = heard(call, await toolAfterYes(call, 'c2'));
    expect(sends).toHaveLength(1);
    expect(said).toContain(SENT);
    expect(said).not.toContain(HELD);
  });

  it.each(cells)(
    '%s: a plain yes sends once while a read of that yes is still out',
    async (_n, f) => {
      const call = start(f);
      await call.call('c1');
      readBack(call);
      call.owner(YES);
      const neverSettles = new Promise<null>(() => {
        // The read of the yes never comes back.
      });
      void trackCrisisRead(SID, YES, neverSettles);
      await toolAfterYes(call, 'c2');
      expect(sends).toHaveLength(1);
    }
  );

  it.each(cells)('%s: no answer sends nothing', async (_n, f) => {
    const call = start(f);
    await call.call('c1');
    readBack(call);
    await toolAfterAnswer(call, 'c2');
    expect(sends).toHaveLength(0);
  });

  it.each(cells)('%s: an answer that is not a yes sends nothing', async (_n, f) => {
    const call = start(f);
    await call.call('c1');
    readBack(call);
    call.owner('Hmm, what time is it there?');
    await toolAfterAnswer(call, 'c2');
    expect(sends).toHaveLength(0);
  });

  it('risk on another call holds nothing on this one', async () => {
    const call = start(GRID[GRID.length - 1]);
    noteCrisisRisk('some-other-session');
    await call.call('c1');
    readBack(call);
    call.owner(YES);
    await toolAfterYes(call, 'c2');
    expect(sends).toHaveLength(1);
  });
});
