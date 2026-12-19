/**
 * Beyond-2030 B4: Borbely Two-Process Circadian & Ultradian Cognitive Oscillator
 *
 * Models biological cognitive readiness across a 16-hour waking day using:
 *   1. Process-S (homeostatic sleep pressure): S(t) = 1 - (1 - S0) * exp(-t / 18.2)
 *   2. Process-C (circadian pacemaker): two-harmonic sinusoidal drive anchored at CBT_min
 *   3. 90-minute Basic Rest-Activity Cycle (BRAC) ultradian focus wave
 *   4. Human bright-light Phase-Response Curve (PRC) estimating circadian advance/delay
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/beyond-2030/circadian-oscillator
 */

export interface LightExposureAnchor {
  readonly hour: number;
  readonly durationHours: number;
  readonly intensity01: number;
}

export interface CircadianOscillatorInput {
  readonly wakeHour: number;
  readonly sleepDebtHours: number;
  readonly cbtMinHour?: number;
  readonly lightExposure?: LightExposureAnchor;
}

interface CognitiveWindow {
  readonly startHour: number;
  readonly endHour: number;
  readonly alertness: number;
}

interface CircadianSlot {
  readonly hour: number;
  readonly processS: number;
  readonly processC: number;
  readonly alertness: number;
}

export interface CircadianOscillatorReport {
  readonly baselineCbtMinHour: number;
  readonly phaseShiftHours: number;
  readonly shiftedCbtMinHour: number;
  readonly meanWakingAlertness: number;
  readonly peakNegotiationWindow: CognitiveWindow;
  readonly creativeIncubationWindow: CognitiveWindow;
  readonly sleepGateHour: number;
  readonly cognitiveReadiness: 'high_stakes_ready' | 'moderate_focus' | 'recovery_priority';
  readonly scheduleDirective: string;
  readonly timeline: readonly CircadianSlot[];
}

const TAU_WAKE_HOURS = 18.2;
const TWO_PI = 2 * Math.PI;

function mod24(h: number): number {
  return ((h % 24) + 24) % 24;
}

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function computePrcShift(cbtMinHour: number, light?: LightExposureAnchor): number {
  if (!light) return 0;
  const intensity = clamp(light.intensity01, 0, 1);
  const duration = clamp(light.durationHours, 0, 3);
  if (intensity <= 0 || duration <= 0) return 0;
  const relHours = mod24(light.hour - cbtMinHour);
  const effectiveDur = Math.min(2, duration);
  return -1.5 * intensity * effectiveDur * Math.sin((TWO_PI * relHours) / 24);
}

function evaluateSlot(
  wakeHour: number,
  hoursAwake: number,
  s0: number,
  shiftedCbtMin: number
): CircadianSlot {
  const hour = mod24(wakeHour + hoursAwake);
  const processS = clamp(1 - (1 - s0) * Math.exp(-hoursAwake / TAU_WAKE_HOURS), 0, 1);
  const phaseRad = (TWO_PI * mod24(hour - shiftedCbtMin)) / 24;
  const processC = clamp(0.5 + 0.36 * (-Math.cos(phaseRad) + 0.18 * Math.sin(2 * phaseRad)), 0, 1);
  const ultradian = 0.06 * Math.sin((TWO_PI * hoursAwake) / 1.5);
  const alertness = clamp(0.52 + 0.72 * (processC - processS) + ultradian, 0, 1);
  return {
    hour: round3(hour),
    processS: round3(processS),
    processC: round3(processC),
    alertness: round3(alertness),
  };
}

/**
 * Computes the 16-hour waking circadian/homeostatic/ultradian alertness curve,
 * bright-light PRC shift, peak negotiation window, creative trough, and sleep gate.
 */
export function evaluateCircadianOscillator(
  input: CircadianOscillatorInput
): CircadianOscillatorReport {
  const wakeHour = mod24(input.wakeHour);
  const sleepDebt = clamp(input.sleepDebtHours, 0, 12);
  const baselineCbtMin = mod24(input.cbtMinHour ?? wakeHour - 2.5);
  const phaseShift = computePrcShift(baselineCbtMin, input.lightExposure);
  const shiftedCbtMin = mod24(baselineCbtMin + phaseShift);
  const s0 = clamp(0.12 + 0.085 * sleepDebt, 0.12, 0.72);

  const timeline: CircadianSlot[] = [];
  for (let step = 1; step <= 32; step += 1) {
    timeline.push(evaluateSlot(wakeHour, step * 0.5, s0, shiftedCbtMin));
  }

  let peakSlot = timeline[0] ?? evaluateSlot(wakeHour, 0.5, s0, shiftedCbtMin);
  let troughSlot = timeline[12] ?? peakSlot;
  let sleepGateHour = mod24(wakeHour + 16);
  let sleepGateFound = false;
  let alertnessSum = 0;

  for (let i = 0; i < timeline.length; i += 1) {
    const slot = timeline[i];
    if (!slot) continue;
    const hoursAwake = (i + 1) * 0.5;
    alertnessSum += slot.alertness;
    if (hoursAwake <= 12 && slot.alertness > peakSlot.alertness) {
      peakSlot = slot;
    }
    if (hoursAwake >= 5 && hoursAwake <= 11 && slot.alertness < troughSlot.alertness) {
      troughSlot = slot;
    }
    if (!sleepGateFound && hoursAwake >= 10 && slot.processS - slot.processC >= 0.25) {
      sleepGateHour = slot.hour;
      sleepGateFound = true;
    }
  }

  const meanAlertness = round3(alertnessSum / timeline.length);
  const cognitiveReadiness: CircadianOscillatorReport['cognitiveReadiness'] =
    sleepDebt >= 4 || peakSlot.alertness < 0.52
      ? 'recovery_priority'
      : peakSlot.alertness >= 0.68 && sleepDebt < 2
        ? 'high_stakes_ready'
        : 'moderate_focus';

  const scheduleDirective =
    cognitiveReadiness === 'recovery_priority'
      ? `Elevated sleep debt (${round3(sleepDebt)}h) suppresses prefrontal peak; protect recovery and defer high-stakes negotiations.`
      : `Schedule high-stakes decisions near ${peakSlot.hour}h (alertness ${peakSlot.alertness}) and creative synthesis near ${troughSlot.hour}h; wind down by ${sleepGateHour}h.`;

  return {
    baselineCbtMinHour: round3(baselineCbtMin),
    phaseShiftHours: round3(phaseShift),
    shiftedCbtMinHour: round3(shiftedCbtMin),
    meanWakingAlertness: meanAlertness,
    peakNegotiationWindow: {
      startHour: peakSlot.hour,
      endHour: round3(mod24(peakSlot.hour + 1.5)),
      alertness: peakSlot.alertness,
    },
    creativeIncubationWindow: {
      startHour: troughSlot.hour,
      endHour: round3(mod24(troughSlot.hour + 1)),
      alertness: troughSlot.alertness,
    },
    sleepGateHour: round3(sleepGateHour),
    cognitiveReadiness,
    scheduleDirective,
    timeline,
  };
}
