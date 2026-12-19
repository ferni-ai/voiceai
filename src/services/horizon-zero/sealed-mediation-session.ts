/**
 * Horizon-Zero H3: Two-Party Sealed-Submission Mediation Sessions
 *
 * Isolates bilateral mediation across two separately authenticated participants:
 *   1. Party A creates a session naming Party B, shared issues, and candidates.
 *   2. Party A and Party B each submit ONLY their own bounded preference profile
 *      (reservationUtility + issueWeights) under their own verified user ID.
 *   3. Any non-participant caller is rejected (403 forbidden).
 *   4. Once both profiles arrive, the coordinator computes exact ZOPA, Pareto
 *      frontier, Nash, and Kalai-Smorodinsky outcomes and immediately wipes
 *      both raw profiles from memory.
 *
 * Scope note: enforces server-side party isolation with transient in-memory
 * state wiped on settlement (not client-side cryptographic MPC).
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 * @module services/horizon-zero/sealed-mediation-session
 */

import { randomBytes } from 'node:crypto';

export interface SealedPartyProfile {
  readonly reservationUtility: number;
  readonly issueWeights: Readonly<Record<string, number>>;
}

export interface SealedCandidate {
  readonly id: string;
  readonly partyAScores: Readonly<Record<string, number>>;
  readonly partyBScores: Readonly<Record<string, number>>;
}

interface SealedMediationOutcome {
  readonly zopaExists: boolean;
  readonly paretoProposalIds: readonly string[];
  readonly nashProposalId: string | null;
  readonly kalaiSmorodinskyProposalId: string | null;
  readonly recommendedProposalId: string | null;
}

interface SealedSessionState {
  readonly sessionId: string;
  readonly partyAUserId: string;
  readonly partyBUserId: string;
  readonly issues: readonly string[];
  readonly candidates: readonly SealedCandidate[];
  readonly createdAtMs: number;
  partyAProfile: SealedPartyProfile | null;
  partyBProfile: SealedPartyProfile | null;
  partyASubmitted: boolean;
  partyBSubmitted: boolean;
  outcome: SealedMediationOutcome | null;
}

interface SealedSessionView {
  readonly sessionId: string;
  readonly status: 'awaiting_submissions' | 'awaiting_counterparty' | 'settled';
  readonly submittedPartiesCount: number;
  readonly outcome: SealedMediationOutcome | null;
}

const EPS = 1e-9;
const MAX_SESSIONS = 256;
const SESSION_TTL_MS = 15 * 60 * 1000;

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

function normalizeWeights(
  issues: readonly string[],
  raw: Readonly<Record<string, number>>
): number[] {
  const vals = issues.map((k) => clamp01(raw[k] ?? 0));
  const sum = vals.reduce((a, b) => a + b, 0);
  if (sum <= EPS) return issues.map(() => (issues.length > 0 ? 1 / issues.length : 0));
  return vals.map((v) => v / sum);
}

function utilityOf(
  issues: readonly string[],
  w: readonly number[],
  scores: Readonly<Record<string, number>>
): number {
  let acc = 0;
  for (let i = 0; i < issues.length; i += 1) {
    const k = issues[i];
    if (k !== undefined) acc += (w[i] ?? 0) * clamp01(scores[k] ?? 0);
  }
  return acc;
}

function settleOutcome(
  issues: readonly string[],
  candidates: readonly SealedCandidate[],
  pA: SealedPartyProfile,
  pB: SealedPartyProfile
): SealedMediationOutcome {
  const wA = normalizeWeights(issues, pA.issueWeights);
  const wB = normalizeWeights(issues, pB.issueWeights);
  const dA = clamp01(pA.reservationUtility);
  const dB = clamp01(pB.reservationUtility);

  const zopa = candidates
    .map((c) => ({
      id: c.id,
      uA: utilityOf(issues, wA, c.partyAScores),
      uB: utilityOf(issues, wB, c.partyBScores),
    }))
    .filter((s) => s.uA > dA + EPS && s.uB > dB + EPS);

  if (zopa.length === 0) {
    return {
      zopaExists: false,
      paretoProposalIds: [],
      nashProposalId: null,
      kalaiSmorodinskyProposalId: null,
      recommendedProposalId: null,
    };
  }

  const pareto = zopa.filter(
    (c) =>
      !zopa.some(
        (o) =>
          o.id !== c.id &&
          o.uA >= c.uA - EPS &&
          o.uB >= c.uB - EPS &&
          (o.uA > c.uA + EPS || o.uB > c.uB + EPS)
      )
  );

  let nash = pareto[0] ?? null;
  let bestProd = -1;
  let maxA = dA;
  let maxB = dB;
  for (const c of pareto) {
    const prod = (c.uA - dA) * (c.uB - dB);
    if (prod > bestProd + EPS) {
      bestProd = prod;
      nash = c;
    }
    if (c.uA > maxA) maxA = c.uA;
    if (c.uB > maxB) maxB = c.uB;
  }

  const spanA = Math.max(EPS, maxA - dA);
  const spanB = Math.max(EPS, maxB - dB);
  let ks = nash;
  let bestMin = -1;
  let bestSum = -1;
  for (const c of pareto) {
    const rA = (c.uA - dA) / spanA;
    const rB = (c.uB - dB) / spanB;
    const m = Math.min(rA, rB);
    const s = rA + rB;
    if (m > bestMin + EPS || (Math.abs(m - bestMin) <= EPS && s > bestSum + EPS)) {
      bestMin = m;
      bestSum = s;
      ks = c;
    }
  }

  return {
    zopaExists: true,
    paretoProposalIds: pareto.map((c) => c.id),
    nashProposalId: nash?.id ?? null,
    kalaiSmorodinskyProposalId: ks?.id ?? null,
    recommendedProposalId: (ks ?? nash)?.id ?? null,
  };
}

export class SealedMediationCoordinator {
  private readonly sessions = new Map<string, SealedSessionState>();

  private pruneExpired(nowMs: number): void {
    for (const [id, s] of this.sessions.entries()) {
      if (nowMs - s.createdAtMs > SESSION_TTL_MS) this.sessions.delete(id);
    }
    while (this.sessions.size >= MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value;
      if (oldest === undefined) break;
      this.sessions.delete(oldest);
    }
  }

  createSession(
    partyAUserId: string,
    partyBUserId: string,
    issues: readonly string[],
    candidates: readonly SealedCandidate[],
    nowMs = Date.now()
  ): SealedSessionView {
    if (!partyAUserId || !partyBUserId || partyAUserId === partyBUserId) {
      throw new Error('Two distinct participant user IDs are required');
    }
    this.pruneExpired(nowMs);
    const sessionId = randomBytes(16).toString('hex');
    this.sessions.set(sessionId, {
      sessionId,
      partyAUserId,
      partyBUserId,
      issues: [...issues],
      candidates: [...candidates],
      createdAtMs: nowMs,
      partyAProfile: null,
      partyBProfile: null,
      partyASubmitted: false,
      partyBSubmitted: false,
      outcome: null,
    });
    return { sessionId, status: 'awaiting_submissions', submittedPartiesCount: 0, outcome: null };
  }

  submitProfile(
    sessionId: string,
    callerUserId: string,
    profile: SealedPartyProfile,
    nowMs = Date.now()
  ): { ok: true; view: SealedSessionView } | { ok: false; code: 403 | 404 | 409 } {
    this.pruneExpired(nowMs);
    const session = this.sessions.get(sessionId);
    if (!session) return { ok: false, code: 404 };
    const isA = callerUserId === session.partyAUserId;
    const isB = callerUserId === session.partyBUserId;
    if (!isA && !isB) return { ok: false, code: 403 };
    if (session.outcome) return { ok: false, code: 409 };

    if (isA) {
      session.partyAProfile = profile;
      session.partyASubmitted = true;
    } else {
      session.partyBProfile = profile;
      session.partyBSubmitted = true;
    }

    if (session.partyAProfile && session.partyBProfile) {
      session.outcome = settleOutcome(
        session.issues,
        session.candidates,
        session.partyAProfile,
        session.partyBProfile
      );
      // Immediately wipe raw private preference profiles from memory upon settlement
      session.partyAProfile = null;
      session.partyBProfile = null;
      return {
        ok: true,
        view: { sessionId, status: 'settled', submittedPartiesCount: 2, outcome: session.outcome },
      };
    }

    return {
      ok: true,
      view: { sessionId, status: 'awaiting_counterparty', submittedPartiesCount: 1, outcome: null },
    };
  }

  getStatus(
    sessionId: string,
    callerUserId: string,
    nowMs = Date.now()
  ): { ok: true; view: SealedSessionView } | { ok: false; code: 403 | 404 } {
    this.pruneExpired(nowMs);
    const session = this.sessions.get(sessionId);
    if (!session) return { ok: false, code: 404 };
    if (callerUserId !== session.partyAUserId && callerUserId !== session.partyBUserId) {
      return { ok: false, code: 403 };
    }
    const count = (session.partyASubmitted ? 1 : 0) + (session.partyBSubmitted ? 1 : 0);
    return {
      ok: true,
      view: {
        sessionId,
        status: session.outcome
          ? 'settled'
          : count === 1
            ? 'awaiting_counterparty'
            : 'awaiting_submissions',
        submittedPartiesCount: count,
        outcome: session.outcome,
      },
    };
  }
}

export const defaultSealedMediationCoordinator = new SealedMediationCoordinator();
