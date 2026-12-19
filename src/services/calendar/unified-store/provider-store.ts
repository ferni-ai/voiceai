/**
 * Provider Connection Persistence & Cache Controller for Unified Calendar Store.
 *
 * @module calendar/unified-store/provider-store
 */

import type { CalendarProvider, ProviderConnection, StoredProviderConnection } from '../types.js';
import { storedToProvider } from './event-helpers.js';

interface ProviderDocLike {
  data: () => unknown;
}

interface ProviderCollectionLike {
  get: () => Promise<{ docs: ProviderDocLike[] }>;
  doc: (id: string) => {
    set: (data: unknown) => Promise<unknown>;
    delete: () => Promise<unknown>;
  };
}

export interface ProviderFirestoreLike {
  collection: (path: string) => ProviderCollectionLike;
}

export interface ProviderStoreDeps {
  readonly getFirestore: () => Promise<ProviderFirestoreLike | null>;
  readonly cleanForWrite: (data: unknown) => unknown;
  readonly ensureLoaded: (userId: string) => Promise<void>;
  readonly logInfo: (meta: Record<string, unknown>, msg: string) => void;
  readonly logError: (meta: Record<string, unknown>, msg: string) => void;
}

const PROVIDERS_COLLECTION = 'calendar_providers';
const providerCache = new Map<string, Map<CalendarProvider, ProviderConnection>>();

function getUserProvidersCollection(userId: string): string {
  return `users/${userId}/${PROVIDERS_COLLECTION}`;
}

export function resetCachedProviders(
  userId: string,
  initial?: Map<CalendarProvider, ProviderConnection>
): void {
  if (initial !== undefined) {
    providerCache.set(userId, initial);
  } else {
    providerCache.delete(userId);
  }
}

export async function loadProvidersFromFirestore(
  userId: string,
  firestore: ProviderFirestoreLike
): Promise<Map<CalendarProvider, ProviderConnection>> {
  const snapshot = await firestore.collection(getUserProvidersCollection(userId)).get();
  const providers = new Map<CalendarProvider, ProviderConnection>();
  for (const doc of snapshot.docs) {
    const stored = doc.data() as StoredProviderConnection;
    providers.set(stored.provider, storedToProvider(stored));
  }
  providerCache.set(userId, providers);
  return providers;
}

export async function listProviderConnections(
  userId: string,
  deps: ProviderStoreDeps
): Promise<ProviderConnection[]> {
  await deps.ensureLoaded(userId);
  return Array.from(
    (providerCache.get(userId) ?? new Map<CalendarProvider, ProviderConnection>()).values()
  );
}

export async function findProviderConnection(
  userId: string,
  provider: CalendarProvider,
  deps: ProviderStoreDeps
): Promise<ProviderConnection | null> {
  await deps.ensureLoaded(userId);
  return providerCache.get(userId)?.get(provider) ?? null;
}

export async function saveProviderConnection(
  userId: string,
  connection: ProviderConnection,
  deps: ProviderStoreDeps
): Promise<void> {
  await deps.ensureLoaded(userId);
  const providers = providerCache.get(userId) ?? new Map<CalendarProvider, ProviderConnection>();
  providers.set(connection.provider, connection);
  providerCache.set(userId, providers);

  const firestore = await deps.getFirestore();
  if (firestore !== null) {
    try {
      const stored: StoredProviderConnection = {
        ...connection,
        lastSyncedAt: connection.lastSyncedAt?.toISOString(),
      };
      await firestore
        .collection(getUserProvidersCollection(userId))
        .doc(connection.provider)
        .set(deps.cleanForWrite(stored));
    } catch (error) {
      deps.logError(
        { error: String(error), provider: connection.provider },
        'Failed to persist provider connection'
      );
    }
  }
  deps.logInfo(
    { userId, provider: connection.provider, connected: connection.connected },
    'Updated provider connection'
  );
}

export async function deleteProviderConnectionRecord(
  userId: string,
  provider: CalendarProvider,
  deps: ProviderStoreDeps
): Promise<void> {
  await deps.ensureLoaded(userId);
  providerCache.get(userId)?.delete(provider);

  const firestore = await deps.getFirestore();
  if (firestore !== null) {
    try {
      await firestore.collection(getUserProvidersCollection(userId)).doc(provider).delete();
    } catch (error) {
      deps.logError({ error: String(error), provider }, 'Failed to delete provider connection');
    }
  }
  deps.logInfo({ userId, provider }, 'Removed provider connection');
}
