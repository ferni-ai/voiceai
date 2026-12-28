/**
 * Household Manager API Client
 *
 * HTTP helpers for loading, creating, updating settings, and adding/removing
 * members of a household.
 *
 * @module household-manager/api
 */

import { apiDelete, apiGet, apiPost, getApiHeadersAsync, getUserId } from '../../utils/api.js';
import { householdLog } from './state.js';
import type { AddMemberResult, Household, HouseholdMember } from './types.js';

export async function fetchHousehold(): Promise<Household | null> {
  try {
    const response = await apiGet<Household>('/api/voice/household');

    if (response.status === 404) {
      return null;
    }

    if (!response.ok || !response.data) {
      return null;
    }

    return response.data;
  } catch (error) {
    householdLog.error('Failed to fetch household:', error);
    return null;
  }
}

export async function createHouseholdApi(name: string): Promise<Household | null> {
  try {
    const response = await apiPost<{ household?: Household }>('/api/voice/household', { name });

    if (!response.ok || !response.data) {
      return null;
    }

    return response.data.household ?? null;
  } catch (error) {
    householdLog.error('Failed to create household:', error);
    return null;
  }
}

export async function addMemberApi(
  memberId: string,
  displayName: string,
  role: HouseholdMember['role']
): Promise<AddMemberResult> {
  try {
    const response = await apiPost<{
      member?: HouseholdMember;
      needsVoiceEnrollment?: boolean;
      error?: string;
    }>('/api/voice/household/members', {
      userId: memberId,
      displayName,
      role,
    });

    if (!response.ok) {
      return {
        error: response.error ?? 'Failed to add member',
      };
    }

    return {
      member: response.data?.member,
      needsVoiceEnrollment: response.data?.needsVoiceEnrollment,
    };
  } catch (error) {
    householdLog.error('Failed to add member:', error);
    return {
      error: 'Network error - please try again',
    };
  }
}

export async function removeMemberApi(memberId: string): Promise<boolean> {
  try {
    const response = await apiDelete(`/api/voice/household/members/${memberId}`);
    return response.ok;
  } catch (error) {
    householdLog.error('Failed to remove member:', error);
    return false;
  }
}

export async function persistHouseholdSettings(
  autoIdentify: boolean
): Promise<'ok' | 'unauthenticated' | 'failed'> {
  try {
    const userId = getUserId();
    if (!userId) {
      return 'unauthenticated';
    }

    const backendSettings = {
      voiceIdentification: autoIdentify,
    };

    const headers = await getApiHeadersAsync();
    const response = await fetch(`/api/household/${userId}/settings`, {
      method: 'PATCH',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(backendSettings),
    });

    if (!response.ok) {
      householdLog.warn('Failed to persist setting:', { status: response.status });
      return 'failed';
    }
    return 'ok';
  } catch (err) {
    householdLog.warn('Error persisting setting:', err);
    return 'failed';
  }
}
