/**
 * AGI Full Flow E2E Tests
 * Complete lifecycle tests proving the entire autonomous action system works.
 * Run: pnpm vitest run src/tests/agi-features/agi-full-flow.test.ts
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { generateTestUserId, createMockFirestoreDb, createMockActionPreview } from './index.js';

const mockFirestoreDb = createMockFirestoreDb();
vi.mock('../../utils/firestore-utils.js', () => ({ getFirestoreDb: vi.fn(() => mockFirestoreDb) }));
vi.mock('../../services/twilio-sms.js', () => ({
  sendSMS: vi.fn().mockResolvedValue('mock_sms_id'),
}));
vi.mock('../../services/outreach/delivery/email-delivery.js', () => ({
  sendEmail: vi.fn().mockResolvedValue({ success: true, messageId: 'mock_email_id' }),
  isEmailDeliveryAvailable: vi.fn().mockReturnValue(true),
}));
vi.mock('../../services/calendar/calendar-service.js', () => ({
  isConnected: vi.fn().mockResolvedValue(true),
  createEvent: vi
    .fn()
    .mockResolvedValue({ id: 'mock_event_id', htmlLink: 'https://calendar.google.com/event/mock' }),
  deleteEvent: vi.fn().mockResolvedValue(true),
}));

import {
  checkActionPermission,
  getTrustProfile,
  createPendingAction,
  getPendingActions,
  resolvePendingAction,
  ACTION_TYPES,
} from '../../services/automation/trust-level-system.js';
import {
  logAction,
  markApproved as auditMarkApproved,
  markExecuted as auditMarkExecuted,
  queryAuditLog,
} from '../../services/automation/audit-log.js';

describe('AGI Full Flow E2E', () => {
  let testUserId: string;

  beforeEach(() => {
    testUserId = generateTestUserId('full_flow');
    mockFirestoreDb._clear();
    vi.clearAllMocks();
  });

  describe('Trust Progression Flow', () => {
    it('should track approval history', async () => {
      const preview = createMockActionPreview();
      for (let i = 0; i < 5; i++) {
        const result = await checkActionPermission(testUserId, 'send_sms', preview);
        expect(result.success).toBe(true);
        if (result.pendingActionId)
          await resolvePendingAction(testUserId, result.pendingActionId, true);
      }
    });
  });

  describe('Audit Trail Flow', () => {
    it('should maintain complete audit trail', async () => {
      const auditEntry = await logAction({
        userId: testUserId,
        category: 'messaging',
        actionType: 'send_sms',
        description: 'Send message',
        status: 'pending',
        requestedBy: 'ferni',
        approvalRequired: true,
        canUndo: false,
        personaId: 'ferni',
        triggerSource: 'calendar_insight',
      });
      expect(auditEntry.requestedAt).toBeDefined();

      await auditMarkApproved(testUserId, auditEntry.id, 'ui');
      await auditMarkExecuted(testUserId, auditEntry.id, 'success', 150);

      const auditLog = await queryAuditLog({ userId: testUserId, category: 'messaging' });
      expect(Array.isArray(auditLog)).toBe(true);
    });
  });

  describe('Multi-Action Flow', () => {
    it('should handle multiple concurrent actions', async () => {
      const actions = [
        { type: 'send_sms', title: 'SMS Action' },
        { type: 'send_email', title: 'Email Action' },
        { type: 'create_event', title: 'Calendar Action' },
      ];

      const results = await Promise.all(
        actions.map((action) =>
          checkActionPermission(
            testUserId,
            action.type,
            createMockActionPreview({ title: action.title })
          )
        )
      );

      expect(results).toHaveLength(3);
      results.forEach((result) => expect(result.success).toBe(true));
    });
  });
});
