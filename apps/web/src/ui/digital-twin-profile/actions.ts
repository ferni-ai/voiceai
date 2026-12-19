/**
 * Digital Twin Profile Modal Click Action Dispatcher
 *
 * @module digital-twin-profile/actions
 */

import { soundUI } from '../sound.ui.js';
import { saveCurrentSection } from './data.js';
import { profileState } from './types.js';

export interface ProfileActionCallbacks {
  onClose: () => void;
  onNext: () => void;
  onBack: () => void;
  onRender: () => void;
}

function mutateAndRender(fn: () => void, onRender: () => void): void {
  fn();
  onRender();
  soundUI.play('click');
}

export function handleProfileModalClick(e: Event, cb: ProfileActionCallbacks): void {
  const target = e.target as HTMLElement;
  const { profile } = profileState;

  if (target.closest('[data-action="close"]')) {
    cb.onClose();
    return;
  }
  if (target.closest('[data-action="next"]')) {
    saveCurrentSection();
    cb.onNext();
    return;
  }
  if (target.closest('[data-action="back"]')) {
    saveCurrentSection();
    cb.onBack();
    return;
  }
  if (target.closest('[data-action="add-chapter"]')) {
    mutateAndRender(
      () =>
        profile.lifeChapters.push({
          id: `chapter-${Date.now()}`,
          title: '',
          years: '',
          description: '',
          keyMoments: [],
        }),
      cb.onRender
    );
    return;
  }
  if (target.closest('[data-action="add-relationship"]')) {
    mutateAndRender(
      () => profile.keyRelationships.push({ name: '', relationship: '', importance: '' }),
      cb.onRender
    );
    return;
  }
  if (target.closest('[data-action="add-phrase"]')) {
    mutateAndRender(
      () =>
        profile.signaturePhrases.push({ id: `phrase-${Date.now()}`, phrase: '', context: '' }),
      cb.onRender
    );
    return;
  }
  if (target.closest('[data-action="add-custom-value"]')) {
    const input = profileState.profileModal?.querySelector(
      '#custom-value'
    ) as HTMLInputElement | null;
    if (input?.value.trim()) {
      const value = input.value.trim();
      input.value = '';
      mutateAndRender(() => profile.coreValues.push(value), cb.onRender);
    }
    return;
  }

  const removeChapter = target.closest<HTMLElement>('[data-action="remove-chapter"]');
  if (removeChapter) {
    mutateAndRender(
      () => profile.lifeChapters.splice(parseInt(removeChapter.dataset.index || '0', 10), 1),
      cb.onRender
    );
    return;
  }
  const removeRel = target.closest<HTMLElement>('[data-action="remove-relationship"]');
  if (removeRel) {
    mutateAndRender(
      () => profile.keyRelationships.splice(parseInt(removeRel.dataset.index || '0', 10), 1),
      cb.onRender
    );
    return;
  }
  const removePhrase = target.closest<HTMLElement>('[data-action="remove-phrase"]');
  if (removePhrase) {
    mutateAndRender(
      () => profile.signaturePhrases.splice(parseInt(removePhrase.dataset.index || '0', 10), 1),
      cb.onRender
    );
    return;
  }

  const valueChip = target.closest<HTMLElement>('.value-chip');
  if (valueChip) {
    const value = valueChip.dataset.value || '';
    mutateAndRender(() => {
      const idx = profile.coreValues.indexOf(value);
      if (idx >= 0) profile.coreValues.splice(idx, 1);
      else profile.coreValues.push(value);
    }, cb.onRender);
  }
}
