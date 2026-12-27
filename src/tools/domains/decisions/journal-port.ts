/**
 * Pure L3 port for the Decision Journal (`decisions` domain).
 * Zero L1/Firestore or vendor SDK imports; wired by L4/L5 via `setDecisionJournalPort`.
 *
 * @module tools/domains/decisions/journal-port
 */

interface DecisionJournalEntry {
  readonly id: string;
  readonly decision: string;
  readonly category: string;
  readonly rationale: string | null;
  readonly expectedOutcome: string | null;
  readonly confidence: number | null;
  readonly status: 'active' | 'reviewed';
  readonly createdAt: string;
  readonly reviewAt: string;
  readonly outcome: 'good' | 'bad' | 'mixed' | 'unclear' | null;
  readonly lessonsLearned?: string;
  readonly reviewedAt?: string;
}

export interface DecisionJournalPort {
  save(userId: string, entry: DecisionJournalEntry): Promise<boolean>;
  recordOutcome(
    userId: string,
    decisionId: string,
    patch: { outcome?: 'good' | 'bad' | 'mixed' | 'unclear'; lessonsLearned?: string }
  ): Promise<boolean>;
  list(userId: string, limit?: number): Promise<DecisionJournalEntry[]>;
}

const inMemoryFallback = new Map<string, DecisionJournalEntry[]>();

const fallbackPort: DecisionJournalPort = {
  async save(userId, entry) {
    const items = inMemoryFallback.get(userId) ?? [];
    items.unshift(entry);
    inMemoryFallback.set(userId, items.slice(0, 50));
    return true;
  },
  async recordOutcome(userId, decisionId, patch) {
    const items = inMemoryFallback.get(userId) ?? [];
    const idx = items.findIndex((i) => i.id === decisionId);
    if (idx === -1) return false;
    items[idx] = {
      ...items[idx],
      ...(patch.outcome ? { outcome: patch.outcome, status: 'reviewed' as const } : {}),
      ...(patch.lessonsLearned ? { lessonsLearned: patch.lessonsLearned.trim() } : {}),
      reviewedAt: new Date().toISOString(),
    };
    return true;
  },
  async list(userId, limit = 8) {
    return (inMemoryFallback.get(userId) ?? []).slice(0, limit);
  },
};

let activePort: DecisionJournalPort = fallbackPort;

export function setDecisionJournalPort(port: DecisionJournalPort): void {
  activePort = port;
}

export function getDecisionJournalPort(): DecisionJournalPort {
  return activePort;
}
