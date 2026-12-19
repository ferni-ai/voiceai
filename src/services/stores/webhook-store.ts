/**
 * Durable Firestore store for Admin Webhooks (`admin_webhooks/{id}`) and
 * delivery logs (`admin_webhook_logs/{logId}` with bounded queries).
 *
 * @module services/stores/webhook-store
 */
import { cleanForFirestore } from '../../utils/firestore-utils.js';
import { getDurableFirestore, isValidFirestoreDocId } from './durable-firestore.js';

export interface StoredWebhookConfig {
  id: string;
  name: string;
  url: string;
  events: string[];
  secret: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  headers?: Record<string, string>;
  retryPolicy?: {
    maxRetries: number;
    backoffMs: number;
  };
}

export interface StoredWebhookDeliveryLog {
  id: string;
  webhookId: string;
  event: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'success' | 'failed';
  responseCode?: number;
  responseBody?: string;
  attempts: number;
  createdAt: string;
  deliveredAt?: string;
  error?: string;
}

const WEBHOOKS_COLLECTION = 'admin_webhooks';
const WEBHOOK_LOGS_COLLECTION = 'admin_webhook_logs';
const MAX_WEBHOOK_LIST = 200;
const MAX_WEBHOOK_LOGS = 100;

const fallbackWebhooks = new Map<string, StoredWebhookConfig>();
const fallbackLogs = new Map<string, StoredWebhookDeliveryLog[]>();

export async function listStoredWebhooks(): Promise<StoredWebhookConfig[]> {
  const db = getDurableFirestore();
  if (!db) return Array.from(fallbackWebhooks.values());
  const snap = await db.collection(WEBHOOKS_COLLECTION).limit(MAX_WEBHOOK_LIST).get();
  return snap.docs.map((d) => d.data() as StoredWebhookConfig);
}

export async function getStoredWebhook(webhookId: string): Promise<StoredWebhookConfig | null> {
  if (!isValidFirestoreDocId(webhookId)) return null;
  const db = getDurableFirestore();
  if (!db) return fallbackWebhooks.get(webhookId) ?? null;
  const snap = await db.collection(WEBHOOKS_COLLECTION).doc(webhookId).get();
  return snap.exists ? (snap.data() as StoredWebhookConfig) : null;
}

export async function saveStoredWebhook(webhook: StoredWebhookConfig): Promise<void> {
  if (!isValidFirestoreDocId(webhook.id)) {
    throw new Error('Invalid webhookId');
  }
  const db = getDurableFirestore();
  if (!db) {
    fallbackWebhooks.set(webhook.id, webhook);
    return;
  }
  await db.collection(WEBHOOKS_COLLECTION).doc(webhook.id).set(cleanForFirestore(webhook));
}

export async function deleteStoredWebhookAndLogs(webhookId: string): Promise<void> {
  if (!isValidFirestoreDocId(webhookId)) return;
  const db = getDurableFirestore();
  if (!db) {
    fallbackWebhooks.delete(webhookId);
    fallbackLogs.delete(webhookId);
    return;
  }
  await db.collection(WEBHOOKS_COLLECTION).doc(webhookId).delete();
  const logsSnap = await db
    .collection(WEBHOOK_LOGS_COLLECTION)
    .where('webhookId', '==', webhookId)
    .limit(MAX_WEBHOOK_LIST)
    .get();
  await Promise.all(logsSnap.docs.map((d) => d.ref.delete()));
}

export async function saveStoredWebhookLog(logEntry: StoredWebhookDeliveryLog): Promise<void> {
  if (!isValidFirestoreDocId(logEntry.id) || !isValidFirestoreDocId(logEntry.webhookId)) {
    throw new Error('Invalid webhook log identifier');
  }
  const db = getDurableFirestore();
  if (!db) {
    const logs = fallbackLogs.get(logEntry.webhookId) ?? [];
    const idx = logs.findIndex((l) => l.id === logEntry.id);
    if (idx >= 0) logs[idx] = logEntry;
    else logs.push(logEntry);
    fallbackLogs.set(logEntry.webhookId, logs);
    return;
  }
  await db.collection(WEBHOOK_LOGS_COLLECTION).doc(logEntry.id).set(cleanForFirestore(logEntry));
}

export async function listStoredWebhookLogs(
  webhookId: string
): Promise<StoredWebhookDeliveryLog[]> {
  if (!isValidFirestoreDocId(webhookId)) return [];
  const db = getDurableFirestore();
  if (!db) {
    const logs = fallbackLogs.get(webhookId) ?? [];
    return [...logs]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, MAX_WEBHOOK_LOGS);
  }
  const snap = await db
    .collection(WEBHOOK_LOGS_COLLECTION)
    .where('webhookId', '==', webhookId)
    .limit(MAX_WEBHOOK_LOGS * 2)
    .get();
  return snap.docs
    .map((d) => d.data() as StoredWebhookDeliveryLog)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, MAX_WEBHOOK_LOGS);
}
