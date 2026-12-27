/**
 * Enrollment workflow orchestration (status check, recording loop, profile delete)
 * for Voice Enrollment UI.
 *
 * @module ui/voice-enrollment/flow
 */

import { t } from '../../i18n/index.js';
import { getVoiceAuthService } from '../../services/voice-auth.service.js';
import { toast } from '../whisper.ui.js';
import type { EnrollmentFlowDeps } from './types.js';
import { renderProgressDots } from './views.js';

export async function runStatusCheck(deps: EnrollmentFlowDeps): Promise<void> {
  const voiceAuth = getVoiceAuthService();

  try {
    const status = await voiceAuth.getStatus();
    if (!status.available || !status.features.enrollment) {
      deps.setState('not_available');
      return;
    }

    const profile = await voiceAuth.getProfile();
    if (profile.enrolled && !profile.needsReenrollment) {
      deps.setState('already_enrolled', profile);
      return;
    }
    deps.setState('ready', profile.needsReenrollment === true);
  } catch (error) {
    deps.log.error('Failed to check status:', error);
    deps.setState('error', "Couldn't connect to voice system. Try again?");
  }
}

export async function runEnrollmentFlow(deps: EnrollmentFlowDeps): Promise<void> {
  const voiceAuth = getVoiceAuthService();

  try {
    const result = await voiceAuth.startEnrollment(5);
    if (!result.success) {
      deps.setState('error', result.error ?? 'Failed to start enrollment');
      return;
    }

    const requiredSamples = result.requiredSamples ?? 5;
    deps.setProgress({ collected: 0, required: requiredSamples, quality: 0, status: 'collecting' });

    let refusals = 0;
    for (let i = 0; i < requiredSamples; i++) {
      deps.setState('recording', { sampleIndex: i, total: requiredSamples });
      const sampleResult = await voiceAuth.recordEnrollmentSample(3, (elapsed, level) => {
        updateRecordingIndicators(deps, elapsed, level, 3);
      });

      if (!sampleResult.success) {
        if (++refusals >= 3) {
          void voiceAuth.cancelEnrollment();
          deps.setState('error', "I couldn't learn your voice just now. Try again later?");
          return;
        }
        toast.warning(sampleResult.message ?? "Didn't catch that. One more time?");
        i--;
        continue;
      }
      refusals = 0;
      const nextProgress = sampleResult.progress ?? deps.getProgress();
      deps.setProgress(nextProgress);
      const dotsContainer = deps.getModal()?.querySelector('#progress-dots');
      if (dotsContainer && nextProgress) {
        dotsContainer.innerHTML = renderProgressDots(nextProgress.collected, nextProgress.required);
      }

      if (i < requiredSamples - 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, 500));
      }
    }

    deps.setState('processing');
    const completeResult = await voiceAuth.completeEnrollment();

    if (!completeResult.success) {
      deps.setState('error', completeResult.error ?? 'Failed to complete enrollment');
      return;
    }

    deps.setState('complete');
    toast.success("Got it! I'll know your voice now.");

    if (completeResult.profile) {
      deps.getOptions().onComplete?.({
        enrolled: true,
        qualityScore: completeResult.profile.qualityScore,
        sampleCount: completeResult.profile.sampleCount,
      });
    }
  } catch (error) {
    deps.log.error('Enrollment failed:', error);
    deps.setState('error', 'Something went wrong. Try again?');
  }
}

function updateRecordingIndicators(
  deps: EnrollmentFlowDeps,
  elapsed: number,
  level: number,
  duration: number
): void {
  deps.setAudioLevel(level);
  const modal = deps.getModal();

  const timer = modal?.querySelector('#timer');
  if (timer) {
    const remaining = Math.max(0, duration - elapsed);
    timer.textContent = `${remaining.toFixed(1)}s`;
  }

  const levelIndicator = modal?.querySelector('#audio-level') as HTMLElement;
  if (levelIndicator) {
    const scale = 1 + level * 0.3;
    levelIndicator.style.transform = `scale(${scale})`;
    levelIndicator.style.opacity = String(0.3 + level * 0.7);
  }

  const micCircle = modal?.querySelector('.voice-enrollment-mic-circle') as HTMLElement;
  if (micCircle) {
    const scale = 1 + level * 0.1;
    micCircle.style.transform = `scale(${scale})`;
  }
}

export async function runDeleteProfile(deps: EnrollmentFlowDeps): Promise<void> {
  const voiceAuth = getVoiceAuthService();

  if (!confirm('Are you sure you want to delete your voiceprint? You can re-enroll anytime.')) {
    return;
  }

  const success = await voiceAuth.deleteProfile();
  if (success) {
    toast.success(t('toasts.voiceProfileCleared'));
    deps.setState('ready');
  } else {
    toast.error("Couldn't delete that. Try again?");
  }
}
