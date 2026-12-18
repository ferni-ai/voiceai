/**
 * Digital Twin Profile Load, Capture & Save Data Operations
 *
 * @module digital-twin-profile/data
 */

import { t } from '../../i18n/index.js';
import { type CustomAgent, updateCustomAgent } from '../../services/custom-agent.service.js';
import { getTwinProfile, saveTwinProfile } from '../../services/twin-profile.service.js';
import { createLogger } from '../../utils/logger.js';
import { createEmptyProfile, profileState } from './types.js';

const log = createLogger('DigitalTwinProfileUI');

function splitLines(value: string): string[] {
  return value
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s);
}

function splitCommaList(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s);
}

export async function loadExistingProfile(agent: CustomAgent): Promise<void> {
  try {
    const { profile: savedProfile, exists } = await getTwinProfile();
    if (exists && savedProfile) {
      profileState.profile = savedProfile;
      log.info({ completion: savedProfile.completionPercentage }, 'Loaded profile from API');
      return;
    }
  } catch (error) {
    log.warn({ error }, 'Could not load profile from API, falling back to agent data');
  }

  const next = createEmptyProfile();

  if (agent.personality) {
    const p = agent.personality as unknown as Record<string, unknown>;
    if (p.values && Array.isArray(p.values)) next.coreValues = p.values as string[];
    if (p.passions && Array.isArray(p.passions)) next.passions = p.passions as string[];
    if (p.worldview) next.lifePhilosophy = p.worldview as string;
  }

  if (agent.behaviors) {
    const b = agent.behaviors as unknown as Record<string, unknown>;
    if (b.catchphrases && Array.isArray(b.catchphrases)) {
      next.signaturePhrases = (b.catchphrases as string[]).map((phrase, i) => ({
        id: `phrase-${i}`,
        phrase,
        context: '',
      }));
    }
    if (b.greetings && Array.isArray(b.greetings) && b.greetings.length > 0) {
      next.greetingStyle = (b.greetings as string[])[0] ?? '';
    }
    if (b.farewells && Array.isArray(b.farewells) && b.farewells.length > 0) {
      next.farewellStyle = (b.farewells as string[])[0] ?? '';
    }
  }

  profileState.profile = next;
}

function saveBackgroundData(): void {
  const el = profileState.profileModal?.querySelector(
    '#formative-experiences'
  ) as HTMLTextAreaElement | null;
  if (el) profileState.profile.formativeExperiences = splitLines(el.value);
}

function saveMannerismsData(): void {
  const modal = profileState.profileModal;
  const greeting = modal?.querySelector('#greeting-style') as HTMLInputElement | null;
  const farewell = modal?.querySelector('#farewell-style') as HTMLInputElement | null;
  if (greeting) profileState.profile.greetingStyle = greeting.value;
  if (farewell) profileState.profile.farewellStyle = farewell.value;

  const happy = modal?.querySelector('#expr-happy') as HTMLInputElement | null;
  const sad = modal?.querySelector('#expr-sad') as HTMLInputElement | null;
  const excited = modal?.querySelector('#expr-excited') as HTMLInputElement | null;
  const frustrated = modal?.querySelector('#expr-frustrated') as HTMLInputElement | null;
  if (happy) profileState.profile.expressionsWhenHappy = splitCommaList(happy.value);
  if (sad) profileState.profile.expressionsWhenSad = splitCommaList(sad.value);
  if (excited) profileState.profile.expressionsWhenExcited = splitCommaList(excited.value);
  if (frustrated) profileState.profile.expressionsWhenFrustrated = splitCommaList(frustrated.value);
}

function saveCommunicationData(): void {
  const modal = profileState.profileModal;
  const style = profileState.profile.communicationStyle;

  const formalitySlider = modal?.querySelector('#formality-slider') as HTMLInputElement | null;
  if (formalitySlider) {
    const val = parseInt(formalitySlider.value, 10);
    style.formality =
      val === 1
        ? 'very_casual'
        : val === 2
          ? 'casual'
          : val === 3
            ? 'balanced'
            : val === 4
              ? 'formal'
              : 'very_formal';
  }

  const paceSlider = modal?.querySelector('#pace-slider') as HTMLInputElement | null;
  if (paceSlider) {
    const val = parseInt(paceSlider.value, 10);
    style.pace =
      val === 1
        ? 'very_slow'
        : val === 2
          ? 'slow'
          : val === 3
            ? 'moderate'
            : val === 4
              ? 'fast'
              : 'very_fast';
  }

  const verbositySlider = modal?.querySelector('#verbosity-slider') as HTMLInputElement | null;
  if (verbositySlider) {
    const val = parseInt(verbositySlider.value, 10);
    style.verbosity =
      val === 1 ? 'concise' : val === 2 ? 'moderate' : val === 3 ? 'detailed' : 'verbose';
  }

  const storytelling = modal?.querySelector('#toggle-storytelling') as HTMLInputElement | null;
  const metaphors = modal?.querySelector('#toggle-metaphors') as HTMLInputElement | null;
  const questions = modal?.querySelector('#toggle-questions') as HTMLInputElement | null;
  const advice = modal?.querySelector('#toggle-advice') as HTMLInputElement | null;
  if (storytelling) style.storytelling = storytelling.checked;
  if (metaphors) style.usesMetaphors = metaphors.checked;
  if (questions) style.askingQuestions = questions.checked;
  if (advice) style.givingAdvice = advice.checked;
}

function saveValuesData(): void {
  const modal = profileState.profileModal;
  const philosophy = modal?.querySelector('#life-philosophy') as HTMLTextAreaElement | null;
  const whatMatters = modal?.querySelector('#what-matters') as HTMLTextAreaElement | null;
  if (philosophy) profileState.profile.lifePhilosophy = philosophy.value;
  if (whatMatters) profileState.profile.whatMatters = splitLines(whatMatters.value);
}

function saveInterestsData(): void {
  const modal = profileState.profileModal;
  const passions = modal?.querySelector('#passions') as HTMLTextAreaElement | null;
  const hobbies = modal?.querySelector('#hobbies') as HTMLTextAreaElement | null;
  const topics = modal?.querySelector('#favorite-topics') as HTMLTextAreaElement | null;
  const avoid = modal?.querySelector('#avoid-topics') as HTMLTextAreaElement | null;
  if (passions) profileState.profile.passions = splitLines(passions.value);
  if (hobbies) profileState.profile.hobbies = splitLines(hobbies.value);
  if (topics) profileState.profile.favoriteTopics = splitLines(topics.value);
  if (avoid) profileState.profile.thingsToAvoid = splitLines(avoid.value);
}

export function saveCurrentSection(): void {
  switch (profileState.currentSection) {
    case 'background':
      saveBackgroundData();
      break;
    case 'mannerisms':
      saveMannerismsData();
      break;
    case 'communication':
      saveCommunicationData();
      break;
    case 'values':
      saveValuesData();
      break;
    case 'interests':
      saveInterestsData();
      break;
  }
}

export async function saveProfileToAgent(onClose: () => void): Promise<void> {
  const { currentAgent, profile, profileModal } = profileState;
  if (!currentAgent) return;

  const { toast } = await import('../whisper.ui.js');
  const btnNext = profileModal?.querySelector('#btn-next') as HTMLButtonElement | null;
  const originalText = btnNext?.textContent || t('digitalTwinProfile.saveProfile');

  if (btnNext) {
    btnNext.disabled = true;
    btnNext.innerHTML = `
      <span class="loading-spinner"></span>
      ${t('digitalTwinProfile.saving')}
    `;
  }

  try {
    const updates = {
      personality: {
        ...((currentAgent.personality as unknown as Record<string, unknown>) || {}),
        values: profile.coreValues,
        passions: profile.passions,
        worldview: profile.lifePhilosophy,
        joySources: profile.whatMatters,
        communicationStyle: {
          speaksSlowly:
            profile.communicationStyle.pace === 'slow' ||
            profile.communicationStyle.pace === 'very_slow',
          usesPauses: profile.communicationStyle.pace === 'slow',
          asksQuestions: profile.communicationStyle.askingQuestions,
          givesAdvice: profile.communicationStyle.givingAdvice,
          tellsStories: profile.communicationStyle.storytelling,
          usesMetaphors: profile.communicationStyle.usesMetaphors,
          usesEndearments: false,
        },
        traits: {
          warmth: 0.7,
          directness: profile.communicationStyle.formality === 'formal' ? 0.7 : 0.4,
          humor: 0.5,
          formality:
            profile.communicationStyle.formality === 'formal'
              ? 0.8
              : profile.communicationStyle.formality === 'casual'
                ? 0.3
                : 0.5,
          energy: profile.communicationStyle.pace === 'fast' ? 0.8 : 0.5,
          patience: 0.7,
          wisdom: 0.5,
          playfulness: 0.5,
        },
      },
      behaviors: {
        ...((currentAgent.behaviors as unknown as Record<string, unknown>) || {}),
        catchphrases: profile.signaturePhrases.map((p) => p.phrase),
        greetings: profile.greetingStyle ? [profile.greetingStyle] : [],
        farewells: profile.farewellStyle ? [profile.farewellStyle] : [],
        comfortPhrases: profile.expressionsWhenSad,
        celebrationPhrases: [
          ...profile.expressionsWhenHappy,
          ...profile.expressionsWhenExcited,
        ],
        conversationPatterns: {
          frequentTopics: profile.favoriteTopics,
          avoidTopics: profile.thingsToAvoid,
        },
      },
      memories: {
        ...((currentAgent.memories as Record<string, unknown>) || {}),
        lifeEvents: profile.lifeChapters.map((chapter) => ({
          id: chapter.id,
          title: chapter.title,
          date: chapter.years,
          description: chapter.description,
          impact: '',
        })),
        relationships: profile.keyRelationships.map((rel, i) => ({
          id: `rel-${i}`,
          personName: rel.name,
          relationship: rel.relationship,
          description: rel.importance,
        })),
      },
    };

    await Promise.all([
      updateCustomAgent(
        currentAgent.id,
        updates as unknown as Parameters<typeof updateCustomAgent>[1]
      ),
      saveTwinProfile(profile),
    ]);

    toast.success(t('toasts.profileSaved'));
    onClose();
  } catch (error) {
    log.error('Failed to save profile:', error);
    toast.error(t('toasts.couldNotSaveProfile'));
  } finally {
    if (btnNext) {
      btnNext.disabled = false;
      btnNext.textContent = originalText;
    }
  }
}
