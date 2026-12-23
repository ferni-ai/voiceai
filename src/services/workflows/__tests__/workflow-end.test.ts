import { beforeEach, describe, expect, it, vi } from 'vitest';

const completeExecution = vi.fn(() => Promise.resolve());
const reportToOwner = vi.fn(() => Promise.resolve(true));

vi.mock('../../owner-reports/index.js', () => ({ reportToOwner }));

const { endExecution } = await import('../workflow-end.js');

const workflow = { name: 'Morning   lights' };

async function end(triggeredBy: string, error?: string, name = workflow.name) {
  const run = { workflow: { name }, executionId: 'exec-1', triggeredBy };
  await endExecution(completeExecution, 'user-1', run, error);
}

function headline(): string {
  const call = reportToOwner.mock.calls[0] as unknown as [{ headline: string }];
  return call[0].headline;
}

describe('endExecution', () => {
  beforeEach(() => {
    completeExecution.mockClear();
    reportToOwner.mockClear();
  });

  it('records the run and reports an unattended success', async () => {
    await end('Calendar trigger: event_start - Standup');
    expect(completeExecution).toHaveBeenCalledWith('user-1', 'exec-1', 'completed', undefined);
    expect(reportToOwner).toHaveBeenCalledWith({
      userId: 'user-1',
      source: 'workflow',
      sourceId: 'exec-1',
      headline: 'Your "Morning lights" routine ran.',
      needsYou: false,
    });
  });

  it('reports every background trigger', async () => {
    const triggers = [
      'Time trigger: 0 7 * * *',
      'Event trigger: x',
      'Location trigger: enter Home',
    ];
    for (const t of triggers) await end(t);
    expect(reportToOwner).toHaveBeenCalledTimes(triggers.length);
  });

  it('records a failure and reports it as needing them, offering a retry without promising to investigate', async () => {
    await end('Time trigger: 0 7 * * *', 'boom');
    expect(completeExecution).toHaveBeenCalledWith('user-1', 'exec-1', 'failed', 'boom');
    expect(reportToOwner).toHaveBeenCalledWith(expect.objectContaining({ needsYou: true }));
    expect(headline()).toContain("didn't finish");
    expect(headline()).not.toMatch(/look into/i);
  });

  it('stays quiet for runs they started themselves', async () => {
    for (const t of [
      'Phrase trigger: "good morning"',
      'Manual trigger via voice',
      'Manual trigger',
      'Voice trigger: hi',
      '',
    ]) {
      await end(t);
    }
    expect(completeExecution).toHaveBeenCalledTimes(5);
    expect(reportToOwner).not.toHaveBeenCalled();
  });

  it('falls back when the name is blank and cuts long names', async () => {
    await end('Time trigger: x', undefined, '   ');
    expect(headline()).toBe('Your "routine" routine ran.');
    reportToOwner.mockClear();
    await end('Time trigger: x', undefined, 'a'.repeat(200));
    expect(headline().length).toBeLessThan(90);
  });
});
