/**
 * The engine end to end (stores and actions faked): how a run is recorded and
 * whether its owner hears about it (DONE_REPORTS wiring, workflow-end.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  startExecution: vi.fn(() => Promise.resolve({ id: 'exec-1' })),
  completeExecution: vi.fn(() => Promise.resolve()),
  updateExecutionAction: vi.fn(() => Promise.resolve()),
  getActiveWorkflows: vi.fn(() => Promise.resolve([])),
}));
vi.mock('../../stores/workflow-store.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...store,
}));
const action = vi.hoisted(() => ({
  result: { success: true } as { success: boolean; error?: string },
}));
vi.mock('../action-executor.js', () => ({
  executeAction: vi.fn(() => Promise.resolve(action.result)),
}));
const reportToOwner = vi.hoisted(() => vi.fn(() => Promise.resolve(true)));
vi.mock('../../owner-reports/index.js', () => ({ reportToOwner }));

const { WorkflowEngine } = await import('../workflow-engine.js');
type Workflow = Parameters<InstanceType<typeof WorkflowEngine>['executeWorkflow']>[0];

const workflow = (onError: 'stop' | 'continue' = 'stop') =>
  ({
    id: 'wf-1',
    userId: 'user-1',
    name: 'Standup prep',
    status: 'active',
    trigger: { type: 'calendar' },
    conditions: [],
    actions: [{ id: 'a1', type: 'send_notification', params: {}, onError }],
    variables: {},
    tags: [],
  }) as unknown as Workflow;

describe('WorkflowEngine run end (DONE_REPORTS wiring)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    action.result = { success: true };
  });

  it('a calendar run that finishes is recorded completed and reported', async () => {
    await new WorkflowEngine('user-1').executeWorkflow(
      workflow(),
      'Calendar trigger: event_start - Standup'
    );
    expect(store.completeExecution).toHaveBeenCalledWith(
      'user-1',
      'exec-1',
      'completed',
      undefined
    );
    expect(reportToOwner).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceId: 'exec-1',
        needsYou: false,
        headline: 'Your "Standup prep" routine ran.',
      })
    );
  });

  it('an action that fails and stops the run is recorded failed and reported as needing them', async () => {
    action.result = { success: false, error: 'no push token' };
    await new WorkflowEngine('user-1').executeWorkflow(
      workflow('stop'),
      'Calendar trigger: event_start - Standup'
    );
    expect(store.completeExecution).toHaveBeenCalledWith(
      'user-1',
      'exec-1',
      'failed',
      expect.stringContaining('no push token')
    );
    expect(reportToOwner).toHaveBeenCalledWith(expect.objectContaining({ needsYou: true }));
  });

  it('a run they started with a phrase is recorded but not reported', async () => {
    await new WorkflowEngine('user-1').executeWorkflow(workflow(), 'Phrase trigger: "standup"');
    expect(store.completeExecution).toHaveBeenCalledWith(
      'user-1',
      'exec-1',
      'completed',
      undefined
    );
    expect(reportToOwner).not.toHaveBeenCalled();
  });
});
