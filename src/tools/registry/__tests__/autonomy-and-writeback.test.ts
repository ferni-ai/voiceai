import { afterEach, describe, expect, it, vi } from 'vitest';
import { classifyToolAutonomy } from '../autonomy-metadata.js';
import { setToolOntologyWritebackPort, withOntologyWriteback } from '../ontology-writeback.js';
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
});
