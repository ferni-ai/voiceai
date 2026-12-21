import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * MULTIMODAL_RISK_TRAJECTORY is strictly monotone (escalate-only) over detectCrisis:
 * it fuses fragmented STT bursts, multi-turn IPTS drift, and vocal distress prosody without
 * ever lowering any severity, subject, indicator, or crisis script.
 */
export const MULTIMODAL_RISK_TRAJECTORY: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  MULTIMODAL_RISK_TRAJECTORY: [
    {
      file: 'src/services/safety/__tests__/multimodal-risk-trajectory.test.ts',
      rows: ['wires into live startTurnCrisis pipeline when MULTIMODAL_RISK_TRAJECTORY=on'],
    },
  ],
};

export default MULTIMODAL_RISK_TRAJECTORY;
