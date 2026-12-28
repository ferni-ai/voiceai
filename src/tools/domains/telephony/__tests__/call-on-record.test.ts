/**
 * callOnRecord (call-status-tool.ts): whether the owner's records hold a call to the
 * person named, so "what did my doctor say?" is answered from the records only when
 * Ferni called the doctor (CALL_ASK_READS_RECORDS, verifier on #6140).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { outreachConfirmListeners } from '../../communication/outreach/outreach-confirm.js';
import {
  callOnRecord,
  setCallRecallPort,
  type CallRecallPort,
  type RecalledCall,
} from '../call-status-tool.js';

vi.mock('../call-on-behalf.js', () => ({ findContact: vi.fn(async () => null) }));

const UID = 'testOwnerUid0000000000000000';
const DONE: RecalledCall = { state: 'done', name: 'Sam', at: 1, detail: 'All set.' };

function port(recall: CallRecallPort['recall']): CallRecallPort {
  return {
    enabled: () => true,
    mayRecall: (u): u is string => u === UID,
    queryWords: (t) => t.toLowerCase().split(/\s+/),
    recall,
    line: () => '',
    blocksNewCall: () => false,
    windowMs: 30 * 86_400_000,
  };
}

function ownerSession(): object {
  const session = { agentState: 'listening' };
  outreachConfirmListeners(session, () => true);
  return session;
}

afterEach(() => setCallRecallPort(undefined));

describe('callOnRecord', () => {
  it('a call to them on record: true', async () => {
    setCallRecallPort(port(async () => DONE));
    expect(await callOnRecord(UID, 'Sam', ownerSession())).toBe(true);
  });

  it.each([
    ['no call', async () => undefined],
    ['records unread', async () => 'unread' as const],
    ['records throw', async () => Promise.reject(new Error('down'))],
    ['only a call about them, to someone else', async () => ({ ...DONE, about: 'the knee' })],
    ['several calls the words fit', async () => ({ ...DONE, state: 'which' as const })],
  ])('%s: false', async (_why, recall: CallRecallPort['recall']) => {
    setCallRecallPort(port(recall));
    expect(await callOnRecord(UID, 'doctor', ownerSession())).toBe(false);
  });

  it('not proven the owner, another uid or nothing installed: false, records never read', async () => {
    const recall = vi.fn(async () => DONE);
    setCallRecallPort(port(recall));
    expect(await callOnRecord(UID, 'Sam', {})).toBe(false);
    expect(await callOnRecord('someoneElse', 'Sam', ownerSession())).toBe(false);
    expect(recall).not.toHaveBeenCalled();
    setCallRecallPort(undefined);
    expect(await callOnRecord(UID, 'Sam', ownerSession())).toBe(false);
  });
});
