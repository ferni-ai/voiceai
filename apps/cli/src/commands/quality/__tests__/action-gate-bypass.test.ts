import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  actionGateBypassGate,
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
    const templateCall =
      'const u = `https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`; export { u };';
    const literalCall =
      "const u = 'https://api.twilio.com/2010-04-01/Accounts/AC123/Calls.json'; export { u };";

    expect(
      scanFileForActionGateBypasses(
        ROOT,
        'src/services/example/rogue-caller-1.ts',
        templateCall
      ).map((f) => f.primitive)
    ).toEqual(['url:twilio-messages']);
    expect(
      scanFileForActionGateBypasses(
        ROOT,
        'src/services/example/rogue-caller-2.ts',
        literalCall
      ).map((f) => f.primitive)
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

describe('action-gate-bypass: raw senders re-exported by a barrel', () => {
  const DELIVERY = 'src/services/outreach/delivery';
  const SMS = `mod:${DELIVERY}/sms-delivery.ts`;
  const VIA = "from '../outreach/delivery/index.js';";
  const roots: string[] = [];
  afterEach(() => roots.splice(0).forEach((r) => rmSync(r, { recursive: true, force: true })));

  /** A temp repo: a raw sender, a non-sending module and `files` (paths under src/services/). */
  const repo = (files: Record<string, string>): string => {
    const root = mkdtempSync(join(tmpdir(), 'agb-'));
    roots.push(root);
    const all: Record<string, string> = {
      'outreach/delivery/sms-delivery.ts': 'export async function sendSMS(): Promise<void> {}',
      'outreach/delivery/delivery-tracker.ts':
        'export const queueDelivery = (): void => undefined;',
      ...files,
    };
    for (const [name, text] of Object.entries(all)) {
      mkdirSync(dirname(join(root, 'src/services', name)), { recursive: true });
      writeFileSync(join(root, 'src/services', name), text);
    }
    return root;
  };
  /** The approved delivery barrel re-exporting the raw sender and a non-sending name. */
  const barrel = (): string =>
    repo({
      'outreach/delivery/index.ts': [
        "export { sendSMS, type SMSMessage } from './sms-delivery.js';",
        "export { queueDelivery } from './delivery-tracker.js';",
        'export async function sendGatedSms(): Promise<void> {}',
      ].join('\n'),
    });
  /** A barrel re-exporting, via `export *`, a raw module whose exempt names sit beside its sender. */
  const exemptBarrel = (): string =>
    repo({
      'outreach/delivery/sms-delivery.ts': [
        'export async function sendSMS(): Promise<void> {}',
        'export const isSMSDeliveryAvailable = (): boolean => true;',
        'export const formatSMSMessage = (body: string): string => body;',
      ].join('\n'),
      'outreach/delivery/index.ts': "export * from './sms-delivery.js';",
    });
  const scan = (root: string, text: string): string[] =>
    scanFileForActionGateBypasses(root, 'src/services/example/caller.ts', text).map(
      (f) => f.primitive
    );

  it('A1 a new file sending through the barrel fails the gate, naming the file and raw module', () => {
    const root = barrel();
    const file = 'src/services/example/caller.ts';
    mkdirSync(join(root, 'src/services/example'), { recursive: true });
    writeFileSync(join(root, file), `import { sendSMS } ${VIA}\nvoid sendSMS();`);
    const said: string[] = [];

    expect(actionGateBypassGate(root, [file], [], (t) => said.push(t))).toBe(true);
    expect(said.join('\n')).toContain(`${file}:1 uses ${SMS}`);
  });

  it('A2 a non-sending export of the barrel is not counted; the sender beside it is', () => {
    const root = barrel();
    expect(scan(root, `import { queueDelivery } ${VIA}`)).toEqual([]);
    expect(scan(root, `import { queueDelivery, sendSMS } ${VIA}`)).toEqual([SMS]);
  });

  it('A3 a namespace import of the barrel counts the raw senders it reads, not the others', () => {
    const root = barrel();
    expect(scan(root, `import * as d ${VIA}\nvoid d.queueDelivery();`)).toEqual([]);
    expect(scan(root, `import * as d ${VIA}\nvoid d.sendSMS();`)).toEqual([SMS]);
  });

  it('A4 a type-only import through the barrel is not counted; the same runtime import is', () => {
    const root = barrel();
    expect(scan(root, `import type { sendSMS } ${VIA}`)).toEqual([]);
    expect(scan(root, `import { type SMSMessage } ${VIA}`)).toEqual([]);
    expect(scan(root, `import { sendSMS } ${VIA}`)).toEqual([SMS]);
  });

  it('A5 follows the sender through a second approved file', () => {
    const root = repo({
      'outreach/delivery/index.ts': "export * from '../guarded-text-store.js';",
      'outreach/guarded-text-store.ts': "export { sendSMS } from './delivery/sms-delivery.js';",
    });
    expect(scan(root, `import { sendSMS } ${VIA}`)).toEqual([SMS]);
  });

  it('A6 a re-export cycle between two approved files terminates and still finds the sender', () => {
    const root = repo({
      'outreach/delivery/index.ts': [
        "export * from '../guarded-text-store.js';",
        "export { sendSMS } from './sms-delivery.js';",
      ].join('\n'),
      'outreach/guarded-text-store.ts': "export * from './delivery/index.js';",
    });
    expect(scan(root, `import { sendSMS } ${VIA}`)).toEqual([SMS]);
  });

  const DYNAMIC = "await import('../outreach/delivery/index.js')";

  it('A7 a dynamic import taking only a gated name is not counted; reading the raw name is', () => {
    const root = barrel();
    expect(scan(root, `const { sendGatedSms } = ${DYNAMIC};`)).toEqual([]);
    expect(scan(root, `void (${DYNAMIC}).sendSMS();`)).toEqual([SMS]);
  });

  it('A8 a dynamic import destructuring a raw name counts it; one whose use is unreadable counts all', () => {
    const root = barrel();
    expect(scan(root, `const { sendSMS } = ${DYNAMIC};`)).toEqual([SMS]);
    const opaque = scanFileForActionGateBypasses(
      root,
      'src/services/example/caller.ts',
      `const m = ${DYNAMIC};\nregister(m);`
    );
    expect(opaque.map((f) => [f.primitive, f.via])).toEqual([[SMS, 'fallback']]);
  });

  it('A9 a non-sending name of a raw module listed as exempt is not counted; its sender is', () => {
    const root = exemptBarrel();
    expect(scan(root, `import { isSMSDeliveryAvailable, formatSMSMessage } ${VIA}`)).toEqual([]);
    expect(scan(root, `import { formatSMSMessage, sendSMS } ${VIA}`)).toEqual([SMS]);
  });

  it('A10 a barrel outside the approved files is followed too', () => {
    const root = repo({
      'outreach/helpers/index.ts': [
        "export { sendSMS } from '../delivery/sms-delivery.js';",
        "export { queueDelivery } from '../delivery/delivery-tracker.js';",
      ].join('\n'),
    });
    const helpers = "await import('../outreach/helpers/index.js')";
    expect(scan(root, `const { queueDelivery } = ${helpers};`)).toEqual([]);
    expect(scan(root, `const { sendSMS } = ${helpers};`)).toEqual([SMS]);
  });

  /** A non-approved barrel whose `index.ts` lists `lines`, over `inner.ts` re-exporting the sender. */
  const twoHop = (...lines: string[]): string =>
    repo({
      'outreach/helpers/index.ts': lines.join('\n'),
      'outreach/helpers/inner.ts': [
        "export { sendSMS } from '../delivery/sms-delivery.js';",
        "export { queueDelivery } from '../delivery/delivery-tracker.js';",
        'export async function sendGatedSms(): Promise<void> {}',
      ].join('\n'),
      'outreach/helpers/gated.ts': [
        "export { queueDelivery } from '../delivery/delivery-tracker.js';",
        'export async function sendGatedSms(): Promise<void> {}',
      ].join('\n'),
    });
  const HELPERS = "from '../outreach/helpers/index.js';";

  it('A11 a local export list of an imported sender passes it on; of a gated name, nothing', () => {
    const raw = twoHop("import { sendSMS } from './inner.js';", 'export { sendSMS };');
    expect(scan(raw, `import { sendSMS } ${HELPERS}`)).toEqual([SMS]);
    const gated = twoHop("import { sendGatedSms } from './inner.js';", 'export { sendGatedSms };');
    expect(scan(gated, `import { sendGatedSms } ${HELPERS}`)).toEqual([]);
  });

  it('A12 an imported sender exported under another name is followed by that name', () => {
    const raw = twoHop("import { sendSMS } from './inner.js';", 'export { sendSMS as text };');
    expect(scan(raw, `import { text } ${HELPERS}`)).toEqual([SMS]);
    const gated = twoHop(
      "import { sendGatedSms } from './inner.js';",
      'export { sendGatedSms as text };'
    );
    expect(scan(gated, `import { text } ${HELPERS}`)).toEqual([]);
  });

  it('A13 an imported namespace exported again counts every sender behind it', () => {
    const raw = twoHop("import * as inner from './inner.js';", 'export { inner };');
    expect(scan(raw, `import { inner } ${HELPERS}\nvoid inner.queueDelivery();`)).toEqual([SMS]);
    const gated = twoHop("import * as gated from './gated.js';", 'export { gated };');
    expect(scan(gated, `import { gated } ${HELPERS}\nvoid gated.sendGatedSms();`)).toEqual([]);
  });

  it('A14 a default export of an imported sender is followed through a default import', () => {
    const raw = twoHop("import { sendSMS } from './inner.js';", 'export default sendSMS;');
    expect(scan(raw, `import text ${HELPERS}\nvoid text();`)).toEqual([SMS]);
    const gated = twoHop(
      "import { sendGatedSms } from './inner.js';",
      'export default sendGatedSms;'
    );
    expect(scan(gated, `import text ${HELPERS}\nvoid text();`)).toEqual([]);
  });

  it('A15 a key reached through a re-exported namespace is tagged as a fallback', () => {
    const via = (root: string, text: string): Array<[string, string | undefined]> =>
      scanFileForActionGateBypasses(root, 'src/services/example/caller.ts', text).map((f) => [
        f.primitive,
        f.via,
      ]);
    const local = twoHop("import * as inner from './inner.js';", 'export { inner };');
    expect(via(local, `import { inner } ${HELPERS}`)).toEqual([[SMS, 'fallback']]);
    const from = twoHop("export * as inner from './inner.js';");
    expect(via(from, `import { inner } ${HELPERS}`)).toEqual([[SMS, 'fallback']]);
    const named = twoHop("import { sendSMS } from './inner.js';", 'export { sendSMS };');
    expect(via(named, `import { sendSMS } ${HELPERS}`)).toEqual([[SMS, 'named']]);
  });

  it('A16 a namespace import of the barrel counts only the members it reads', () => {
    const root = exemptBarrel();
    expect(scan(root, `import * as ns ${VIA}\nvoid ns.sendSMS();`)).toEqual([SMS]);
    expect(scan(root, `import * as ns ${VIA}\nvoid ns.formatSMSMessage('hi');`)).toEqual([]);
  });

  it('A17 each exempt name of a raw module stays uncounted through the barrel', () => {
    const root = exemptBarrel();
    expect(scan(root, `import { formatSMSMessage } ${VIA}`)).toEqual([]);
    expect(scan(root, `import { isSMSDeliveryAvailable } ${VIA}`)).toEqual([]);
  });
});
