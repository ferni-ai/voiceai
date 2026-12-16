/**
 * Outreach Testing Handlers
 *
 * Handles all proactive outreach testing actions from the dev panel.
 * These test the full outreach flow: channels, triggers, and history.
 */

import { apiGet, apiPost } from '../../../utils/api.js';
import { createLogger } from '../../../utils/logger.js';

const log = createLogger('DevPanel:Outreach');

/** What GET /api/user/contact sends for the signed-in user (src/api/user-routes.ts). */
interface ContactResponse {
  contactInfo?: { phone?: string; email?: string; verifiedPhone?: string | null } | null;
}

/**
 * The signed-in user's outreach channels, as a status line and whether it is an error.
 * It used to GET /api/outreach/contact, which only takes POST, so every check read
 * "No contact info configured" whatever was saved.
 */
async function checkContactConfig(): Promise<[string, boolean]> {
  const res = await apiGet<ContactResponse>('/api/user/contact');
  if (!res.ok) {
    log.warn({ status: res.status, error: res.error }, 'Contact check failed');
    const detail = res.status > 0 ? `HTTP ${res.status}` : 'network error';
    return [`Contact check unavailable (${detail})`, true];
  }
  const contactInfo = res.data?.contactInfo;
  const phone = contactInfo?.verifiedPhone ?? contactInfo?.phone;
  const parts: string[] = [];
  if (phone) parts.push(`Phone: ${phone}${contactInfo?.verifiedPhone ? ' (verified)' : ''}`);
  if (contactInfo?.email) parts.push(`Email: ${contactInfo.email}`);
  return parts.length ? [parts.join(' | '), false] : ['No phone or email saved', true];
}

/**
 * Handle an outreach action from the dev panel
 *
 * @param action - The action identifier from the button's data attribute
 * @param getUserId - Function to get the current user ID
 */
export async function handleOutreachAction(action: string, getUserId: () => string): Promise<void> {
  const statusEl = document.getElementById('outreach-status-value');
  const setStatus = (text: string, isError = false) => {
    if (statusEl) {
      statusEl.textContent = text;
      statusEl.style.color = isError ? 'var(--color-error)' : 'var(--color-success)';
    }
  };

  interface OutreachSendBody {
    success?: boolean;
    error?: string;
  }

  const userId = getUserId();

  log.info({ action }, 'Outreach action triggered');
  setStatus('Processing...');

  try {
    switch (action) {
      // Check channel config first
      case 'check-config': {
        setStatus('Checking config...');
        setStatus(...(await checkContactConfig()));
        break;
      }

      // Test channels
      case 'test-sms': {
        setStatus('Sending test SMS...');
        const smsRes = await apiPost<OutreachSendBody>('/api/outreach/test/send', {
          userId,
          channel: 'sms',
          message: 'Hey! This is a test message from Ferni dev panel.',
        });
        const smsSuccess = smsRes.ok && (smsRes.data?.success ?? true);
        if (smsSuccess) {
          setStatus('SMS sent!');
        } else {
          const errMsg = smsRes.data?.error || smsRes.error || 'SMS failed';
          const hint = errMsg.includes('phone') ? ' (Set phone first)' : '';
          setStatus(`${errMsg}${hint}`, true);
        }
        break;
      }

      case 'test-email': {
        setStatus('Sending test email...');
        const emailRes = await apiPost<OutreachSendBody>('/api/outreach/test/send', {
          userId,
          channel: 'email',
          subject: 'Test from Ferni',
          message:
            'Hey! This is a test email from the Ferni dev panel. Just making sure everything is connected!',
        });
        const emailSuccess = emailRes.ok && (emailRes.data?.success ?? true);
        if (emailSuccess) {
          setStatus('Email sent!');
        } else {
          const errMsg = emailRes.data?.error || emailRes.error || 'Email failed';
          const hint = errMsg.includes('email') ? ' (Set email first)' : '';
          setStatus(`${errMsg}${hint}`, true);
        }
        break;
      }

      case 'test-call': {
        setStatus('Making test call...');
        const callRes = await apiPost<OutreachSendBody>('/api/outreach/test/send', {
          userId,
          channel: 'call',
          message:
            'Hey! This is Ferni calling from the dev panel. Just a quick test to make sure calls are working!',
        });
        const callSuccess = callRes.ok && (callRes.data?.success ?? true);
        if (callSuccess) {
          setStatus('Call initiated!');
        } else {
          const errMsg = callRes.data?.error || callRes.error || 'Call failed';
          const hint = errMsg.includes('phone') ? ' (Set phone first)' : '';
          setStatus(`${errMsg}${hint}`, true);
        }
        break;
      }

      // Trigger types
      case 'trigger-commitment': {
        const commitRes = await apiPost('/api/outreach/trigger', {
          userId,
          type: 'commitment_check',
          priority: 'medium',
          reason: 'Dev panel test - commitment check',
          commitment: 'your morning workout',
        });
        setStatus(commitRes.ok ? 'Commitment trigger created!' : 'Failed', !commitRes.ok);
        break;
      }

      case 'trigger-emotional': {
        const emotionRes = await apiPost('/api/outreach/trigger', {
          userId,
          type: 'emotional_support',
          priority: 'high',
          reason: 'Dev panel test - emotional support',
        });
        setStatus(emotionRes.ok ? 'Emotional trigger created!' : 'Failed', !emotionRes.ok);
        break;
      }

      case 'trigger-celebration': {
        const celebRes = await apiPost('/api/outreach/trigger', {
          userId,
          type: 'celebration',
          priority: 'medium',
          reason: 'Dev panel test - celebration',
          milestone: 'completing an amazing day',
        });
        setStatus(celebRes.ok ? 'Celebration trigger created!' : 'Failed', !celebRes.ok);
        break;
      }

      case 'trigger-thinking': {
        const toyRes = await apiPost('/api/outreach/thinking-of-you', {
          userId,
          trigger: 'random_kindness',
          reason: 'Dev panel test',
        });
        setStatus(toyRes.ok ? 'Thinking-of-you triggered!' : 'Failed', !toyRes.ok);
        break;
      }

      // View data
      case 'view-pending': {
        const pendingRes = await apiGet<{ count?: number }>(
          `/api/outreach/pending?userId=${encodeURIComponent(userId)}`
        );
        if (!pendingRes.ok) {
          setStatus(`Failed (HTTP ${pendingRes.status})`, true);
          break;
        }
        const pendingData = pendingRes.data ?? {};
        log.info({ pending: pendingData }, 'Pending outreach');
        // eslint-disable-next-line no-console
        console.log('[Pending Outreach]', pendingData);
        setStatus(`${pendingData.count || 0} pending (see console)`);
        break;
      }

      case 'view-history': {
        const historyRes = await apiGet<{ count?: number }>(
          `/api/outreach/history?userId=${encodeURIComponent(userId)}&limit=10`
        );
        if (!historyRes.ok) {
          setStatus(`Failed (HTTP ${historyRes.status})`, true);
          break;
        }
        const historyData = historyRes.data ?? {};
        log.info({ history: historyData }, 'Outreach history');
        // eslint-disable-next-line no-console
        console.log('[Outreach History]', historyData);
        setStatus(`${historyData.count || 0} in history (see console)`);
        break;
      }

      case 'view-context': {
        const contextRes = await apiGet<unknown>(
          `/api/outreach/context?userId=${encodeURIComponent(userId)}`
        );
        if (!contextRes.ok) {
          setStatus(`Failed (HTTP ${contextRes.status})`, true);
          break;
        }
        log.info({ context: contextRes.data }, 'User context');
        // eslint-disable-next-line no-console
        console.log('[User Context]', contextRes.data);
        setStatus('Context loaded (see console)');
        break;
      }

      case 'view-timing': {
        const timingRes = await apiGet<unknown>(
          `/api/outreach/timing?userId=${encodeURIComponent(userId)}`
        );
        if (!timingRes.ok) {
          setStatus(`Failed (HTTP ${timingRes.status})`, true);
          break;
        }
        log.info({ timing: timingRes.data }, 'Timing patterns');
        // eslint-disable-next-line no-console
        console.log('[Timing Patterns]', timingRes.data);
        setStatus('Timing loaded (see console)');
        break;
      }

      default:
        log.warn({ action }, 'Unknown outreach action');
        setStatus('Unknown action', true);
    }
  } catch (error) {
    log.error({ error, action }, 'Outreach action failed');
    setStatus(`Error: ${error instanceof Error ? error.message : 'Unknown'}`, true);
  }
}
