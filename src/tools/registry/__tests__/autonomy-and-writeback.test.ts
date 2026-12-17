import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  notSentYetReply,
  stillWaitingReply,
} from '../../domains/communication/outreach/outreach-confirm-family.js';
import { classifyToolAutonomy } from '../autonomy-metadata.js';
import { createDomainExport } from '../loader.js';
import { setToolOntologyWritebackPort, withOntologyWriteback } from '../ontology-writeback.js';
import { registeredCreate } from '../registered-create.js';
import type { ToolActionOntologyPayload } from '../../../memory/index.js';

afterEach(() => {
  setToolOntologyWritebackPort(null);
  vi.unstubAllEnvs();
});

describe('Tool Autonomy Metadata & Ontology Writeback Bridge (PR 4)', () => {
  it('classifies tools across L1-L5, T0-T3, reversibility, and ontology domains', () => {
    expect(classifyToolAutonomy({ id: 'getCalendarToday', domain: 'calendar' })).toMatchObject({
      autonomyLevel: 'L1',
      actionTier: 'T0_READ_ONLY',
      reversible: true,
      ontologyDomain: 'dates',
    });
    expect(classifyToolAutonomy({ id: 'addTask', domain: 'productivity' })).toMatchObject({
      autonomyLevel: 'L2',
      actionTier: 'T1_REVERSIBLE_LOCAL',
      reversible: true,
      ontologyDomain: 'work',
    });
    expect(
      classifyToolAutonomy({ id: 'makeRestaurantReservation', domain: 'concierge' })
    ).toMatchObject({
      autonomyLevel: 'L3',
      actionTier: 'T2_EXTERNAL_COMM_OR_WRITE',
      reversible: false,
      ontologyDomain: 'dates',
    });
    expect(classifyToolAutonomy({ id: 'payBill', domain: 'finance' }).actionTier).toBe(
      'T3_IRREVERSIBLE_OR_FINANCIAL'
    );
    expect(classifyToolAutonomy({ id: 'undoLastAction', domain: 'workflows' }).autonomyLevel).toBe(
      'L4'
    );
  });

  it('emits structured ontology writeback payloads on successful writes when ONTOLOGY_CORE=on', async () => {
    const captured: Array<{ userId: string; payload: ToolActionOntologyPayload }> = [];
    setToolOntologyWritebackPort(async (userId, payload) => {
      captured.push({ userId, payload });
    });
    vi.stubEnv('ONTOLOGY_CORE', 'on');

    const def = withOntologyWriteback({
      id: 'logDecision',
      name: 'Log Decision',
      description: 'Log decision',
      domain: 'decisions',
      create: () => ({
        description: 'Log decision',
        execute: async (args: { decision: string; reviewDate?: string }) => ({
          success: true,
          decision: args.decision,
        }),
      }),
    });
    const tool = def.create({ userId: 'u1', agentId: 'ferni', agentDisplayName: 'Ferni' });
    const res = await tool.execute({ decision: 'Hire staff engineer', reviewDate: '2027-01-15' });
    expect(res).toEqual({ success: true, decision: 'Hire staff engineer' });
    expect(captured).toHaveLength(1);
    expect(captured[0].payload).toMatchObject({
      toolName: 'logDecision',
      toolDomain: 'work',
      entityType: 'commitment',
      entityName: 'Hire staff engineer',
      predicate: 'commits_to',
      eventDate: '2027-01-15',
    });
  });

  it('does not write ontology entities for refusals, pending confirmations, or text failure replies', async () => {
    const captured: Array<{ userId: string; payload: ToolActionOntologyPayload }> = [];
    setToolOntologyWritebackPort(async (userId, payload) => {
      captured.push({ userId, payload });
    });
    vi.stubEnv('ONTOLOGY_CORE', 'on');

    const replies: unknown[] = [
      'Nothing was sent: I can only reach out to people for you once I know it is you.',
      notSentYetReply('reachOut', 'text Alex saying "Running late"'),
      stillWaitingReply('text Alex saying "Running late"', 'callOnBehalf'),
      "I couldn't save that contact right now.",
      "Your Slack isn't connected yet.",
      { success: false, error: 'Database unavailable' },
      { needsConfirmation: true },
      '',
    ];
    let idx = 0;
    const def = withOntologyWriteback({
      id: 'saveContact',
      name: 'Save Contact',
      description: 'Save contact',
      domain: 'communication',
      create: () => ({
        description: 'Save contact',
        execute: async () => replies[idx++],
      }),
    });
    const tool = def.create({ userId: 'u1', agentId: 'ferni', agentDisplayName: 'Ferni' });
    for (const _reply of replies) {
      // eslint-disable-next-line no-await-in-loop
      await tool.execute({ name: 'Jordan Lee' });
    }
    expect(captured).toHaveLength(0);

    // Genuine string success still records cleanly.
    const okDef = withOntologyWriteback({
      id: 'saveContact',
      name: 'Save Contact',
      description: 'Save contact',
      domain: 'communication',
      create: () => ({
        description: 'Save contact',
        execute: async () => 'Saved contact Jordan Lee.',
      }),
    });
    const okTool = okDef.create({ userId: 'u1', agentId: 'ferni', agentDisplayName: 'Ferni' });
    await okTool.execute({ name: 'Jordan Lee' });
    expect(captured).toHaveLength(1);
    expect(captured[0].payload.entityName).toBe('Jordan Lee');
  });

  it('runs outbound gate outside ontology writeback through createDomainExport + registeredCreate so refusals, held read-backs, and still-waiting replies never write', async () => {
    const captured: Array<{ userId: string; payload: ToolActionOntologyPayload }> = [];
    setToolOntologyWritebackPort(async (userId, payload) => {
      captured.push({ userId, payload });
    });
    vi.stubEnv('ONTOLOGY_CORE', 'on');
    vi.stubEnv('OUTBOUND_CONFIRM', 'on');

    const innerExec = vi.fn(async () => 'Sent message to Taylor.');
    const domainExport = createDomainExport('communication', [
      {
        id: 'reachOut',
        name: 'Reach Out',
        description: 'Reach out',
        domain: 'communication',
        create: () => ({
          description: 'Reach out',
          execute: innerExec,
        }),
      },
    ]);
    const [gatedDef] = await domainExport.getToolDefinitions();
    const create = registeredCreate(gatedDef);

    // 1. Anonymous caller refused by outbound gate -> inner tool & writeback never run.
    const anonTool = create({
      userId: 'anon:guest-1',
      agentId: 'ferni',
      agentDisplayName: 'Ferni',
    });
    const anonReply = await anonTool.execute({
      contactName: 'Taylor',
      phoneNumber: '+12125550199',
      message: 'Hey',
    });
    expect(String(anonReply)).toContain('Nothing was sent');
    expect(innerExec).not.toHaveBeenCalled();
    expect(captured).toHaveLength(0);

    // 2. Real caller without spoken yes (held read-back) -> gate returns NOT SENT YET, no write.
    const liveOpts = {
      ctx: {
        userData: { userId: 'user-real-1', sessionId: 'sess-wb-1' },
      },
    };
    const memberTool = create({
      userId: 'user-real-1',
      sessionId: 'sess-wb-1',
      agentId: 'ferni',
      agentDisplayName: 'Ferni',
    });
    const firstReply = await memberTool.execute(
      {
        contactName: 'Taylor',
        phoneNumber: '+12125550199',
        preferredChannel: 'text',
        message: 'Hey',
      },
      liveOpts
    );
    expect(String(firstReply)).toMatch(/NOT SENT YET|Nothing was sent/);
    expect(innerExec).not.toHaveBeenCalled();
    expect(captured).toHaveLength(0);

    // 3. Second call while still waiting on caller's yes -> still-waiting reply, no write.
    const secondReply = await memberTool.execute(
      {
        contactName: 'Taylor',
        phoneNumber: '+12125550199',
        preferredChannel: 'text',
        message: 'Hey',
      },
      liveOpts
    );
    expect(String(secondReply)).toMatch(/NOT SENT YET|Nothing was sent/);
    expect(innerExec).not.toHaveBeenCalled();
    expect(captured).toHaveLength(0);
  });
});
