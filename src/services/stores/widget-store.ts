/**
 * Durable Firestore store for embeddable widgets (`embed_widgets/{widgetId}`).
 *
 * @module services/stores/widget-store
 */
import { cleanForFirestore } from '../../utils/firestore-utils.js';
import { getDurableFirestore, isValidFirestoreDocId } from './durable-firestore.js';

const WIDGETS_COLLECTION = 'embed_widgets';
const MAX_WIDGET_LIST = 100;

interface WidgetRecord {
  widgetId: string;
  ownerId: string;
}

const fallbackWidgets = new Map<string, WidgetRecord>();

export async function loadStoredWidget<T extends WidgetRecord>(
  widgetId: string
): Promise<T | null> {
  if (!isValidFirestoreDocId(widgetId)) return null;
  const db = getDurableFirestore();
  if (!db) return (fallbackWidgets.get(widgetId) as T | undefined) ?? null;
  const snap = await db.collection(WIDGETS_COLLECTION).doc(widgetId).get();
  return snap.exists ? (snap.data() as T) : null;
}

export async function saveStoredWidget<T extends WidgetRecord>(config: T): Promise<void> {
  if (!isValidFirestoreDocId(config.widgetId)) {
    throw new Error('Invalid widgetId');
  }
  const db = getDurableFirestore();
  if (!db) {
    fallbackWidgets.set(config.widgetId, config);
    return;
  }
  await db.collection(WIDGETS_COLLECTION).doc(config.widgetId).set(cleanForFirestore(config));
}

export async function listStoredOwnerWidgets<T extends WidgetRecord>(
  ownerId: string
): Promise<T[]> {
  const db = getDurableFirestore();
  if (!db) {
    return Array.from(fallbackWidgets.values()).filter((c) => c.ownerId === ownerId) as T[];
  }
  const snap = await db
    .collection(WIDGETS_COLLECTION)
    .where('ownerId', '==', ownerId)
    .limit(MAX_WIDGET_LIST)
    .get();
  return snap.docs.map((d) => d.data() as T);
}

export async function deleteStoredWidget(widgetId: string): Promise<void> {
  if (!isValidFirestoreDocId(widgetId)) return;
  fallbackWidgets.delete(widgetId);
  const db = getDurableFirestore();
  if (!db) return;
  await db.collection(WIDGETS_COLLECTION).doc(widgetId).delete();
}
