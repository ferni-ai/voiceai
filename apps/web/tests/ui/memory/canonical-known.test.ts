import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actionsFor, actOn, sectionsOf, type KnownItem } from '../../../src/ui/memory/known.js';
import { renderKnownView } from '../../../src/ui/memory/known-view.ui.js';

const api = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
}));
vi.mock('../../../src/utils/api.js', () => api);
vi.mock('../../../src/i18n/index.js', () => ({
  t: (key: string) => key,
  formatDate: () => 'Oct 10',
}));

describe('Web Memory View canonical claims and actions', () => {
  beforeEach(() => {
    api.apiPost.mockReset();
    api.apiGet.mockReset();
  });

  it('offers confirm, correct, retract, hard_forget for unconfirmed canonical claims and omits confirm once confirmed', () => {
    const unconfirmed: KnownItem = {
      id: 'c1',
      kind: 'claim',
      text: 'Prefers pour-over coffee',
      source: 'told',
      provenance: {
        origin: 'caller_said',
        confidence: 0.78,
        validFrom: '2026-10-10T00:00:00Z',
        validTo: null,
        evidenceSpan: {
          speaker: 'caller',
          sessionId: 's1',
          utteredAt: '2026-10-10T00:00:00Z',
          kind: 'evidence',
        },
        status: 'hypothesized',
      },
    };
    expect(actionsFor(unconfirmed)).toEqual(['confirm', 'correct', 'retract', 'hard_forget']);

    const confirmed: KnownItem = {
      ...unconfirmed,
      fromYou: true,
      provenance: { ...unconfirmed.provenance!, origin: 'user_confirmed', status: 'confirmed' },
    };
    expect(actionsFor(confirmed)).toEqual(['correct', 'retract', 'hard_forget']);

    const prediction: KnownItem = {
      id: 'p1',
      kind: 'prediction',
      text: 'Sam Rivera may walk Biscuit on Sunday morning',
      source: 'noticed',
      provenance: {
        origin: 'inferred',
        confidence: 0.8,
        validFrom: '2026-10-15T00:00:00Z',
        validTo: null,
        evidenceSpan: null,
        status: 'hypothesized',
        predictionKind: 'anticipation',
        horizon: 'short_term',
      },
    };
    expect(actionsFor(prediction)).toEqual(['confirm', 'retract', 'hard_forget']);
    expect(sectionsOf({ predictions: [prediction] })).toHaveLength(1);
  });

  it('posts canonical confirm, retract, and hard_forget actions to /api/memories/known/:kind/:id', async () => {
    api.apiPost.mockResolvedValue({ ok: true, status: 200, data: { success: true } });
    expect(await actOn({ kind: 'claim', id: 'c1' }, 'confirm')).toBe('done');
    expect(api.apiPost).toHaveBeenLastCalledWith('/api/memories/known/claim/c1', {
      action: 'confirm',
    });

    expect(await actOn({ kind: 'claim', id: 'c1' }, 'retract')).toBe('done');
    expect(api.apiPost).toHaveBeenLastCalledWith('/api/memories/known/claim/c1', {
      action: 'retract',
    });

    expect(await actOn({ kind: 'claim', id: 'c1' }, 'hard_forget')).toBe('done');
    expect(api.apiPost).toHaveBeenLastCalledWith('/api/memories/known/claim/c1', {
      action: 'hard_forget',
    });
  });

  it('renders canonical claim rows with all four action controls', () => {
    const view = renderKnownView(
      {
        lifeNow: [
          {
            id: 'c1',
            kind: 'claim',
            text: 'Sam Rivera adopted Biscuit',
            source: 'told',
            provenance: {
              origin: 'caller_said',
              confidence: 0.85,
              validFrom: '2026-10-10T00:00:00Z',
              validTo: null,
              evidenceSpan: null,
              status: 'asserted',
            },
          },
        ],
      },
      { act: vi.fn(), retry: vi.fn() }
    );
    const buttons = [...view.querySelectorAll('.ferni-known__action')].map((b) => b.textContent);
    expect(buttons).toEqual([
      'common.confirm',
      'ferniKnows.correctButton',
      'memoryView.thatsWrong',
      'memoryView.forget',
    ]);
  });
});
