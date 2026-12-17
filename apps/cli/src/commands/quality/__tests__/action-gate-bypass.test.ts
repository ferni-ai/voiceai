import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  lowerActionGateBypassBaseline,
  newActionGateBypasses,
  scanFileForActionGateBypasses,
  toActionGateBypassBaseline,
} from '../action-gate-bypass.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../..');

describe('action-gate-bypass AST ratchet', () => {
  it('detects direct raw outbound packages, delivery modules, write symbols, SIP calls, and Twilio URLs', () => {
    const sample = [
      "import twilio from 'twilio';",
      "import { createEvent } from '../../services/calendar/calendar-service.js';",
      "import type { CalendarEvent } from '../../services/calendar/calendar-service.js';",
      'const url = `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`;',
      'async function run(client: any) {',
      '  await client.createSipParticipant(room, number);',
      '  return { twilio, createEvent, url };',
      '}',
    ].join('\n');

    const findings = scanFileForActionGateBypasses(
      ROOT,
      'src/services/example/rogue-sender.ts',
      sample
    );
    const primitives = findings.map((f) => f.primitive).sort();
    expect(primitives).toEqual([
      'call:createSipParticipant',
      'pkg:twilio',
      'sym:src/services/calendar/calendar-service.ts#createEvent',
      'url:twilio-messages',
    ]);
  });

  it('detects direct Twilio /Calls.json REST URLs (template and string literals)', () => {
    const templateCall = 'const u = `https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`; export { u };';
    const literalCall = "const u = 'https://api.twilio.com/2010-04-01/Accounts/AC123/Calls.json'; export { u };";

    expect(
      scanFileForActionGateBypasses(ROOT, 'src/services/example/rogue-caller-1.ts', templateCall).map(
        (f) => f.primitive
      )
    ).toEqual(['url:twilio-messages']);
    expect(
      scanFileForActionGateBypasses(ROOT, 'src/services/example/rogue-caller-2.ts', literalCall).map(
        (f) => f.primitive
      )
    ).toEqual(['url:twilio-messages']);
  });

  it('ignores type-only imports and approved gateway implementation files', () => {
    const typeOnly = [
      "import type Twilio from 'twilio';",
      "import type { createEvent } from '../calendar/calendar-service.js';",
      'export type Ref = Twilio | typeof createEvent;',
    ].join('\n');

    expect(
      scanFileForActionGateBypasses(ROOT, 'src/services/example/types-only.ts', typeOnly)
    ).toEqual([]);

    const gatewayCode = "import twilio from 'twilio'; export const client = twilio;";
    expect(
      scanFileForActionGateBypasses(ROOT, 'src/services/external-apis/twilio-sms.ts', gatewayCode)
    ).toEqual([]);
  });

  it('flags new bypasses against the baseline and lowers strictly on --update', () => {
    const base = toActionGateBypassBaseline([
      { file: 'src/a.ts', line: 1, primitive: 'pkg:twilio' },
      { file: 'src/b.ts', line: 2, primitive: 'call:createSipParticipant' },
    ]);

    const withNew = [
      { file: 'src/a.ts', line: 1, primitive: 'pkg:twilio' },
      { file: 'src/c.ts', line: 5, primitive: 'url:twilio-messages' },
    ];

    const added = newActionGateBypasses(base, withNew);
    expect(added).toHaveLength(1);
    expect(added[0]?.file).toBe('src/c.ts');

    const lowered = lowerActionGateBypassBaseline(base, withNew);
    expect(lowered).toEqual({
      totalBypasses: 1,
      files: { 'src/a.ts': ['pkg:twilio'] },
    });
  });
});
