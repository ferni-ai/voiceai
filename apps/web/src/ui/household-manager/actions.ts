/**
 * Household Manager User Actions
 *
 * Orchestrates household loading, creation, member add/remove flows, and
 * settings persistence with toast feedback.
 *
 * @module household-manager/actions
 */

import { t } from '../../i18n/index.js';
import { toast } from '../whisper.ui.js';
import {
  addMemberApi,
  createHouseholdApi,
  fetchHousehold,
  persistHouseholdSettings,
  removeMemberApi,
} from './api.js';
import { householdLog, householdState } from './state.js';
import type { Household, HouseholdMember } from './types.js';

export async function loadHousehold(renderContent: () => void): Promise<void> {
  householdState.isLoading = true;
  renderContent();

  householdState.household = await fetchHousehold();

  householdState.isLoading = false;
  renderContent();
}

export async function handleCreateHousehold(renderContent: () => void): Promise<void> {
  const nameInput = document.getElementById('household-name') as HTMLInputElement;
  const name = nameInput?.value.trim();

  if (!name) {
    nameInput?.focus();
    toast.warning(t('toasts.addANameFirst'));
    return;
  }

  householdState.isLoading = true;
  renderContent();

  householdState.household = await createHouseholdApi(name);

  householdState.isLoading = false;
  householdState.currentView = 'main';
  renderContent();

  if (householdState.household) {
    householdLog.info('Household created:', householdState.household.name);
    toast.success(t('toasts.householdCreated', { name: householdState.household.name }));
  } else {
    toast.error("Couldn't create that. Try again?");
  }
}

export async function handleAddMember(renderContent: () => void): Promise<void> {
  const nameInput = document.getElementById('member-name') as HTMLInputElement;
  const roleSelect = document.getElementById('member-role') as HTMLSelectElement;

  const displayName = nameInput?.value.trim();
  const role = roleSelect?.value as HouseholdMember['role'];

  if (!displayName) {
    nameInput?.focus();
    toast.warning(t('toasts.addANameFirst'));
    return;
  }

  const addBtn = document.querySelector('[data-action="add-member"]') as HTMLButtonElement;
  if (addBtn) {
    addBtn.disabled = true;
    addBtn.textContent = t('common.adding');
  }

  const userId = `member_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const result = await addMemberApi(userId, displayName, role);

  if (result.member && householdState.household) {
    householdState.household.members.push(result.member);
    renderContent();
    householdState.callbacks.onMemberAdded?.(result.member);
    householdLog.info('Member added:', displayName);

    if (result.needsVoiceEnrollment) {
      toast.success(t('toasts.householdMemberAddedNeedsVoice', { name: displayName }));
    } else {
      toast.success(t('toasts.householdMemberAdded', { name: displayName }));
    }
  } else {
    toast.error(result.error ?? "Couldn't add them. Try again?");
    householdLog.warn('Failed to add member:', result.error);
  }

  if (addBtn) {
    addBtn.disabled = false;
    addBtn.textContent = t('household.addToHousehold');
  }
}

export async function handleRemoveMember(userId: string, renderContent: () => void): Promise<void> {
  const memberName = householdState.memberToRemove?.displayName ?? 'Member';
  const success = await removeMemberApi(userId);

  if (success && householdState.household) {
    householdState.household.members = householdState.household.members.filter(
      (m) => m.userId !== userId
    );
    householdState.callbacks.onMemberRemoved?.(userId);
    householdLog.info('Member removed:', userId);
    toast.success(t('toasts.householdMemberRemoved', { name: memberName }));
  } else {
    toast.error("Couldn't remove them. Try again?");
  }

  householdState.memberToRemove = null;
  householdState.currentView = 'main';
  renderContent();
}

export async function handleSettingChange(
  setting: keyof Household['settings'],
  value: boolean
): Promise<void> {
  if (!householdState.household) return;

  householdState.household.settings[setting] = value;
  householdState.callbacks.onSettingsChanged?.(householdState.household.settings);
  householdLog.debug('Setting changed:', setting, value);

  const status = await persistHouseholdSettings(householdState.household.settings.autoIdentify);
  if (status === 'unauthenticated') {
    toast.error('Sign in to save household settings.');
  } else if (status === 'failed') {
    toast.error("Couldn't save that setting. Try again?");
  }
}
