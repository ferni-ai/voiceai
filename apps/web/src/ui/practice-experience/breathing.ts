/**
 * Practice Experience Guided Breathing Exercise
 *
 * Manages timed 4-4-6 inhale/hold/exhale cycles and countdown updates.
 *
 * @module practice-experience/breathing
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { practiceRefs, practiceState } from './state.js';

export function startBreathingExercise(durationSeconds: number): void {
  practiceState.isBreathing = true;
  let remaining = durationSeconds;

  const circle = practiceRefs.container?.querySelector('#breathing-circle');
  const instruction = practiceRefs.container?.querySelector('#breathing-instruction');
  const timer = practiceRefs.container?.querySelector('#breathing-timer');

  const breathCycle = () => {
    const phases = [
      { phase: 'inhale', duration: 4000 },
      { phase: 'hold', duration: 4000 },
      { phase: 'exhale', duration: 6000 },
    ];

    let phaseIndex = 0;

    const runPhase = () => {
      if (!practiceState.isBreathing || remaining <= 0) {
        stopBreathing();
        return;
      }

      const currentPhase = phases[phaseIndex];
      if (!currentPhase) return;
      const { phase, duration } = currentPhase;
      practiceState.breathPhase = phase as 'inhale' | 'hold' | 'exhale';

      circle?.classList.remove('inhale', 'hold', 'exhale');
      circle?.classList.add(phase);
      if (instruction) instruction.textContent = t(`practiceExperience.breathing.${phase}`);

      remaining -= duration / 1000;
      if (timer) {
        timer.textContent = tp(
          'practiceExperience.breathing.secondsLeft',
          Math.max(0, Math.ceil(remaining))
        );
      }

      phaseIndex = (phaseIndex + 1) % phases.length;
      practiceRefs.breathingInterval = window.setTimeout(runPhase, duration);
    };

    runPhase();
  };

  breathCycle();
}

export function stopBreathing(): void {
  practiceState.isBreathing = false;
  practiceState.breathPhase = 'rest';
  if (practiceRefs.breathingInterval) {
    clearTimeout(practiceRefs.breathingInterval);
    practiceRefs.breathingInterval = null;
  }
}
