import type { FlagSpec } from '../flag-spec.js';

// on: recallFromMemory asked about a call Ferni was asked to make ("did you call my dad?", "what did she say?") answers with callStatus's own answer from the call records, never the memory summary (tools/domains/memory/recall-call-records.ts), and the narration guard reads that answer as a call result (agents/personas/call-narration.ts). Dev nightly 2026-12-18: Ferni ran recallFromMemory for such a question and told calls that never happened. Off: recallFromMemory as before.
export const CALL_ASK_READS_RECORDS = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-03-19',
  issue: '#5573',
} as const satisfies FlagSpec;
