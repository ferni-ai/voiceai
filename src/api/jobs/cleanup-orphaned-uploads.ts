/**
 * Cleanup Orphaned GCS Uploads Job
 *
 * Removes voice uploads that were never associated with an agent
 * or where the agent was deleted.
 *
 * Runs as a scheduled job via Cloud Scheduler.
 */

import { Storage, type Bucket, type File } from '@google-cloud/storage';
import type { Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore } from '../../utils/firebase-admin-app.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'CleanupOrphanedUploads' });

const BUCKET_NAME = process.env.CUSTOM_AGENT_BUCKET || 'voiceai-custom-agents';
const USERS_COLLECTION = 'bogle_users';
const CUSTOM_AGENTS_SUBCOLLECTION = 'custom_agents';
const ORPHAN_THRESHOLD_MS = 24 * 60 * 60 * 1000; // 24 hours
const PREVIEW_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_FILES_PER_RUN = 100;

const VOICE_SAMPLE_PATH_REGEX = /(?:^|\/)(voice-samples\/([^/]+)\/([^/]+)\/(.+))$/;

export interface CleanupResult {
  checked: number;
  deleted: number;
  errors: number;
  orphanedFiles: string[];
}

export interface CleanupOrphanedUploadsOptions {
  storage?: Storage;
  db?: Firestore;
  bucketName?: string;
  now?: () => number;
}

interface ParsedVoiceSamplePath {
  filePath: string;
  userId: string;
  agentId: string;
  relativePath: string;
}

interface AgentReferenceRecord {
  exists: boolean;
  data: Record<string, unknown> | undefined;
}

interface FileMetadata {
  timeCreated?: string;
}

function getStorage(): Storage {
  return new Storage();
}

function getDb(): Firestore {
  return getAdminFirestore();
}

function isPlaceholderObject(fileName: string): boolean {
  return fileName.endsWith('/') || fileName.endsWith('/.keep');
}

function parseVoiceSamplePath(pathOrUri: string): ParsedVoiceSamplePath | null {
  const match = VOICE_SAMPLE_PATH_REGEX.exec(pathOrUri);
  if (!match) {
    return null;
  }

  const filePath = match[1];
  const userId = match[2];
  const agentId = match[3];
  const relativePath = match[4];

  if (!filePath || !userId || !agentId || !relativePath || relativePath.endsWith('/')) {
    return null;
  }

  return { filePath, userId, agentId, relativePath };
}

function safeDecodeUriComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getAgentVoiceReferences(agentData: Record<string, unknown> | undefined): string[] {
  if (!agentData) {
    return [];
  }

  const voice = isPlainRecord(agentData.voice) ? agentData.voice : undefined;
  const candidates: unknown[] = [
    voice?.audioSampleUrl,
    voice?.audioUrl,
    voice?.gcsUri,
    voice?.voiceSampleUrl,
    voice?.sampleUrl,
    voice?.gcsPath,
    voice?.storageUrl,
    voice?.gcsFilePath,
    agentData.voiceSampleUrl,
    agentData.audioSampleUrl,
    agentData.audioUrl,
  ];

  return candidates.filter(
    (value): value is string => typeof value === 'string' && value.trim().length > 0
  );
}

function matchesAnyCandidate(values: readonly string[], targets: readonly string[]): boolean {
  return values.some((value) => targets.includes(value));
}

function endsWithAnySuffix(values: readonly string[], suffix: string): boolean {
  return values.some((value) => value.endsWith(suffix));
}

function matchesVoiceReference(reference: string, filePath: string, gcsUri: string): boolean {
  const trimmed = reference.trim();
  const normalizedFilePath = filePath.replace(/^\/+/, '');
  const baseName = normalizedFilePath.split('/').pop() ?? '';
  if (!trimmed || !baseName) {
    return false;
  }

  const withoutQuery = trimmed.split(/[?#]/)[0] ?? '';
  const decoded = safeDecodeUriComponent(withoutQuery);
  const forms = [trimmed, withoutQuery, decoded];

  if (matchesAnyCandidate(forms, [gcsUri, normalizedFilePath, baseName])) {
    return true;
  }

  if (endsWithAnySuffix([withoutQuery, decoded], `/${normalizedFilePath}`)) {
    return true;
  }

  // Only fall back to bare filename suffix matching when the reference does not name another voice-samples path
  if (
    !decoded.includes('voice-samples/') &&
    endsWithAnySuffix([withoutQuery, decoded], `/${baseName}`)
  ) {
    return true;
  }

  if (decoded.startsWith('upload://')) {
    const uploadId = decoded.slice('upload://'.length);
    return uploadId.length > 0 && baseName.includes(uploadId);
  }

  return false;
}

/**
 * Fetch an agent document from `bogle_users/{userId}/custom_agents/{agentId}`.
 * Fails closed by throwing on any Firestore error or malformed snapshot.
 */
async function fetchAgentReferenceDoc(
  db: Firestore,
  userId: string,
  agentId: string
): Promise<AgentReferenceRecord> {
  const snapshot = await db
    .collection(USERS_COLLECTION)
    .doc(userId)
    .collection(CUSTOM_AGENTS_SUBCOLLECTION)
    .doc(agentId)
    .get();

  if (!isPlainRecord(snapshot) || typeof snapshot.exists !== 'boolean') {
    throw new Error(
      `Unexpected Firestore snapshot checking ${USERS_COLLECTION}/${userId}/${CUSTOM_AGENTS_SUBCOLLECTION}/${agentId}`
    );
  }

  if (!snapshot.exists) {
    return { exists: false, data: undefined };
  }

  const data: unknown = snapshot.data();
  if (!isPlainRecord(data)) {
    throw new Error(
      `Unexpected Firestore document payload for ${USERS_COLLECTION}/${userId}/${CUSTOM_AGENTS_SUBCOLLECTION}/${agentId}`
    );
  }

  return { exists: true, data };
}

/**
 * Check if a voice upload is associated with an active custom agent in `bogle_users`.
 * Throws if querying Firestore fails so callers fail closed and abort deletion.
 */
export async function isUploadActive(db: Firestore, gcsUri: string): Promise<boolean> {
  const parsed = parseVoiceSamplePath(gcsUri);
  if (!parsed) {
    return false;
  }

  const agentRecord = await fetchAgentReferenceDoc(db, parsed.userId, parsed.agentId);
  if (!agentRecord.exists) {
    return false;
  }

  const references = getAgentVoiceReferences(agentRecord.data);
  return references.some((ref) => matchesVoiceReference(ref, parsed.filePath, gcsUri));
}

function parseCreatedTimeMs(metadata: FileMetadata): number | null {
  if (!metadata.timeCreated) {
    return null;
  }

  const parsedMs = Date.parse(metadata.timeCreated);
  return Number.isNaN(parsedMs) ? null : parsedMs;
}

function isTempFileExpired(metadata: FileMetadata, nowMs: number): boolean {
  if (!metadata.timeCreated) {
    return true;
  }

  const createdMs = Date.parse(metadata.timeCreated);
  if (Number.isNaN(createdMs)) {
    return false;
  }

  return nowMs - createdMs > ORPHAN_THRESHOLD_MS;
}

async function fetchMetadataBatch(
  files: File[],
  label: string,
  result: CleanupResult
): Promise<Array<{ file: File; metadata: FileMetadata }>> {
  const settled = await Promise.allSettled(
    files.map(async (file) => {
      const [metadata] = await file.getMetadata();
      return { file, metadata: metadata as FileMetadata };
    })
  );

  const loaded: Array<{ file: File; metadata: FileMetadata }> = [];
  settled.forEach((outcome, index) => {
    if (outcome.status === 'fulfilled') {
      loaded.push(outcome.value);
      return;
    }

    result.errors++;
    const fileName = files[index]?.name ?? 'unknown';
    log.warn({ error: String(outcome.reason), file: fileName }, `Failed to read ${label} metadata`);
  });

  return loaded;
}

async function deleteFilesBatch(
  files: File[],
  label: string,
  result: CleanupResult
): Promise<void> {
  const settled = await Promise.allSettled(
    files.map(async (file) => {
      await file.delete();
      return file.name;
    })
  );

  settled.forEach((outcome, index) => {
    const fileName = files[index]?.name ?? 'unknown';
    if (outcome.status === 'fulfilled') {
      result.deleted++;
      result.orphanedFiles.push(outcome.value);
      log.debug({ file: outcome.value }, `Deleted ${label}`);
      return;
    }

    result.errors++;
    log.warn({ error: String(outcome.reason), file: fileName }, `Failed to delete ${label}`);
  });
}

async function findOrphanedVoiceSamples(
  bucket: Bucket,
  db: Firestore,
  bucketName: string,
  nowMs: number,
  result: CleanupResult
): Promise<File[]> {
  const [rawFiles] = await bucket.getFiles({
    prefix: 'voice-samples/',
    maxResults: MAX_FILES_PER_RUN,
  });

  const voiceFiles = rawFiles.filter((file) => !isPlaceholderObject(file.name));
  result.checked += voiceFiles.length;

  const loaded = await fetchMetadataBatch(voiceFiles, 'voice sample', result);
  const agedCandidates = loaded.filter(({ metadata }) => {
    const createdMs = parseCreatedTimeMs(metadata);
    return createdMs !== null && nowMs - createdMs >= ORPHAN_THRESHOLD_MS;
  });

  if (agedCandidates.length === 0) {
    return [];
  }

  // Resolve every referenced custom agent BEFORE deleting any GCS object so any Firestore
  // query failure aborts deletion cleanly (fail closed).
  const uniqueAgents = new Map<string, { userId: string; agentId: string }>();
  const parsedByFile = new Map<File, ParsedVoiceSamplePath | null>();

  for (const { file } of agedCandidates) {
    const gcsUri = `gs://${bucketName}/${file.name}`;
    const parsed = parseVoiceSamplePath(gcsUri);
    parsedByFile.set(file, parsed);
    if (parsed) {
      uniqueAgents.set(`${parsed.userId}/${parsed.agentId}`, {
        userId: parsed.userId,
        agentId: parsed.agentId,
      });
    }
  }

  const agentRecords = new Map<string, AgentReferenceRecord>();
  await Promise.all(
    Array.from(uniqueAgents.entries()).map(async ([key, { userId, agentId }]) => {
      const record = await fetchAgentReferenceDoc(db, userId, agentId);
      agentRecords.set(key, record);
    })
  );

  const orphans: File[] = [];
  for (const { file } of agedCandidates) {
    const parsed = parsedByFile.get(file) ?? null;
    if (!parsed) {
      orphans.push(file);
      continue;
    }

    const record = agentRecords.get(`${parsed.userId}/${parsed.agentId}`);
    if (!record || !record.exists) {
      orphans.push(file);
      continue;
    }

    const gcsUri = `gs://${bucketName}/${file.name}`;
    const references = getAgentVoiceReferences(record.data);
    const isActive = references.some((ref) => matchesVoiceReference(ref, parsed.filePath, gcsUri));
    if (!isActive) {
      orphans.push(file);
    }
  }

  return orphans;
}

async function cleanupTempFiles(
  bucket: Bucket,
  nowMs: number,
  result: CleanupResult
): Promise<void> {
  const [rawFiles] = await bucket.getFiles({
    prefix: 'temp/',
    maxResults: MAX_FILES_PER_RUN,
  });

  const tempFiles = rawFiles.filter((file) => !isPlaceholderObject(file.name));
  result.checked += tempFiles.length;

  const loaded = await fetchMetadataBatch(tempFiles, 'temp file', result);
  const expired = loaded
    .filter(({ metadata }) => isTempFileExpired(metadata, nowMs))
    .map(({ file }) => file);

  await deleteFilesBatch(expired, 'expired temp file', result);
}

async function cleanupPreviewFiles(
  bucket: Bucket,
  nowMs: number,
  result: CleanupResult
): Promise<void> {
  const [rawFiles] = await bucket.getFiles({
    prefix: 'voice-previews/',
    maxResults: MAX_FILES_PER_RUN,
  });

  const previewFiles = rawFiles.filter((file) => !isPlaceholderObject(file.name));
  result.checked += previewFiles.length;

  const loaded = await fetchMetadataBatch(previewFiles, 'preview file', result);
  const expired = loaded
    .filter(({ metadata }) => {
      const createdMs = parseCreatedTimeMs(metadata);
      return createdMs !== null && nowMs - createdMs > PREVIEW_MAX_AGE_MS;
    })
    .map(({ file }) => file);

  await deleteFilesBatch(expired, 'expired preview', result);
}

/**
 * Run the cleanup job
 */
export async function cleanupOrphanedUploads(
  options: CleanupOrphanedUploadsOptions = {}
): Promise<CleanupResult> {
  const result: CleanupResult = {
    checked: 0,
    deleted: 0,
    errors: 0,
    orphanedFiles: [],
  };

  try {
    const storage = options.storage ?? getStorage();
    const db = options.db ?? getDb();
    const bucketName = options.bucketName ?? BUCKET_NAME;
    const nowMs = (options.now ?? Date.now)();
    const bucket = storage.bucket(bucketName);

    log.info({ bucket: bucketName }, 'Starting orphaned uploads cleanup');

    // 1. Verify active voice-sample references first so Firestore errors abort before any deletion
    const orphanedVoiceSamples = await findOrphanedVoiceSamples(
      bucket,
      db,
      bucketName,
      nowMs,
      result
    );
    await deleteFilesBatch(orphanedVoiceSamples, 'orphaned voice sample', result);

    // 2. Clean up expired temp/ directory objects
    await cleanupTempFiles(bucket, nowMs, result);

    // 3. Clean up expired voice-previews/ cache objects
    await cleanupPreviewFiles(bucket, nowMs, result);

    log.info(
      {
        checked: result.checked,
        deleted: result.deleted,
        errors: result.errors,
      },
      'Orphaned uploads cleanup complete'
    );

    return result;
  } catch (error) {
    log.error({ error: String(error) }, 'Cleanup job failed');
    throw error;
  }
}

/**
 * HTTP handler for scheduled job
 */
export async function handleCleanupOrphanedUploads(res: {
  writeHead: (status: number, headers?: Record<string, string>) => void;
  end: (data?: string) => void;
}): Promise<void> {
  try {
    const result = await cleanupOrphanedUploads();

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        success: true,
        ...result,
      })
    );
  } catch (error) {
    log.error({ error: String(error) }, 'Cleanup job handler failed');

    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        success: false,
        error: 'Cleanup job failed',
      })
    );
  }
}
