/**
 * Group Coaching API Actions
 *
 * Backend API operations for loading, creating, joining, and starting
 * group coaching sessions.
 *
 * @module group-coaching/actions
 */

import { apiGet, apiPost } from '../../utils/api.js';
import { t } from '../../i18n/index.js';
import { createLogger } from '../../utils/logger.js';
import type { GroupSession, GroupSessionType } from './types.js';

const log = createLogger('GroupCoaching');

export type LoadSessionsResult =
  | { ok: true; sessions: GroupSession[] }
  | { ok: false; error: string };

export async function fetchGroupSessions(): Promise<LoadSessionsResult> {
  try {
    const response = await apiGet<{ success: boolean; sessions: GroupSession[] }>(
      '/api/group/sessions'
    );
    if (response.data?.success) {
      return { ok: true, sessions: response.data.sessions };
    }
    return { ok: false, error: t('groupCoaching.errors.loadFailed') };
  } catch {
    return { ok: true, sessions: [] };
  }
}

export async function createGroupSession(
  type: GroupSessionType
): Promise<{ session: GroupSession; joinLink: string } | null> {
  try {
    const response = await apiPost<{ success: boolean; session: GroupSession; joinLink: string }>(
      '/api/group/sessions',
      { type }
    );
    if (response.data?.success) {
      return { session: response.data.session, joinLink: response.data.joinLink };
    }
    return null;
  } catch (error) {
    log.error('Failed to create session:', error);
    return null;
  }
}

export async function joinGroupSession(sessionId: string): Promise<GroupSession | null> {
  try {
    const displayName = prompt(t('groupCoaching.promptName')) || t('groupCoaching.guest');
    const response = await apiPost<{ success: boolean; session?: GroupSession }>(
      `/api/group/sessions/${sessionId}/join`,
      { displayName }
    );
    if (response.data?.success && response.data.session) {
      return response.data.session;
    }
    return null;
  } catch (error) {
    log.error('Failed to join session:', error);
    return null;
  }
}

export async function startGroupSession(sessionId: string): Promise<GroupSession | null> {
  try {
    const response = await apiPost<{ success: boolean; session: GroupSession }>(
      `/api/group/sessions/${sessionId}/start`,
      {}
    );
    if (response.data?.success) {
      return response.data.session;
    }
    return null;
  } catch (error) {
    log.error('Failed to start session:', error);
    return null;
  }
}
