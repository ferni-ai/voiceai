/**
 * Durable Firestore Projects Store.
 *
 * Replaces the volatile in-memory `projectStore` Map in tools/domains/projects
 * when DURABLE_WORKFLOW_ENGINE is enabled. Persists user projects in the
 * top-level `user_projects` collection (keyed by `userId`), registered in
 * user-stores.ts for GDPR erasure and user-records-export.ts for portability.
 *
 * @module services/stores/projects-store
 */

import type { Firestore } from '@google-cloud/firestore';
import { safeSet } from '../../utils/safe-firestore.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'projects-store' });

const USER_PROJECTS_COLLECTION = 'user_projects';

interface DurableProjectTask {
  id: string;
  projectId: string;
  title: string;
  description?: string;
  status: 'pending' | 'in_progress' | 'completed' | 'blocked' | 'skipped';
  priority: 'low' | 'normal' | 'high' | 'critical';
  parentTaskId?: string;
  dependencies: string[];
  dueDate?: string;
  completedAt?: string;
  assignedTo?: string;
  estimatedMinutes?: number;
  actualMinutes?: number;
  order: number;
  createdAt: string;
  updatedAt: string;
}

interface DurableProjectMilestone {
  id: string;
  projectId: string;
  name: string;
  description?: string;
  targetDate?: string;
  completedDate?: string;
  taskIds: string[];
  createdAt: string;
}

export interface DurableProjectRecord {
  id: string;
  userId: string;
  name: string;
  description?: string;
  status: 'planning' | 'active' | 'paused' | 'completed' | 'cancelled';
  template?: string;
  startDate?: string;
  targetDate?: string;
  completedDate?: string;
  progress: number;
  tasks: DurableProjectTask[];
  milestones: DurableProjectMilestone[];
  tags: string[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function parseTask(raw: unknown): DurableProjectTask | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.title !== 'string') return null;
  return {
    id: raw.id,
    projectId: typeof raw.projectId === 'string' ? raw.projectId : '',
    title: raw.title,
    ...(typeof raw.description === 'string' ? { description: raw.description } : {}),
    status: (typeof raw.status === 'string'
      ? raw.status
      : 'pending') as DurableProjectTask['status'],
    priority: (typeof raw.priority === 'string'
      ? raw.priority
      : 'normal') as DurableProjectTask['priority'],
    ...(typeof raw.parentTaskId === 'string' ? { parentTaskId: raw.parentTaskId } : {}),
    dependencies: Array.isArray(raw.dependencies)
      ? raw.dependencies.filter((d): d is string => typeof d === 'string')
      : [],
    ...(typeof raw.dueDate === 'string' ? { dueDate: raw.dueDate } : {}),
    ...(typeof raw.completedAt === 'string' ? { completedAt: raw.completedAt } : {}),
    ...(typeof raw.assignedTo === 'string' ? { assignedTo: raw.assignedTo } : {}),
    ...(typeof raw.estimatedMinutes === 'number' ? { estimatedMinutes: raw.estimatedMinutes } : {}),
    ...(typeof raw.actualMinutes === 'number' ? { actualMinutes: raw.actualMinutes } : {}),
    order: typeof raw.order === 'number' ? raw.order : 0,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date(0).toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date(0).toISOString(),
  };
}

function parseMilestone(raw: unknown): DurableProjectMilestone | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string') return null;
  return {
    id: raw.id,
    projectId: typeof raw.projectId === 'string' ? raw.projectId : '',
    name: raw.name,
    ...(typeof raw.description === 'string' ? { description: raw.description } : {}),
    ...(typeof raw.targetDate === 'string' ? { targetDate: raw.targetDate } : {}),
    ...(typeof raw.completedDate === 'string' ? { completedDate: raw.completedDate } : {}),
    taskIds: Array.isArray(raw.taskIds)
      ? raw.taskIds.filter((t): t is string => typeof t === 'string')
      : [],
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date(0).toISOString(),
  };
}

function parseProject(raw: unknown): DurableProjectRecord | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.id !== 'string' ||
    typeof raw.userId !== 'string' ||
    typeof raw.name !== 'string' ||
    typeof raw.status !== 'string'
  ) {
    return null;
  }
  const tasks = Array.isArray(raw.tasks)
    ? raw.tasks.map(parseTask).filter((t): t is DurableProjectTask => t !== null)
    : [];
  const milestones = Array.isArray(raw.milestones)
    ? raw.milestones.map(parseMilestone).filter((m): m is DurableProjectMilestone => m !== null)
    : [];
  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((t): t is string => typeof t === 'string')
    : [];
  return {
    id: raw.id,
    userId: raw.userId,
    name: raw.name,
    ...(typeof raw.description === 'string' ? { description: raw.description } : {}),
    status: raw.status as DurableProjectRecord['status'],
    ...(typeof raw.template === 'string' ? { template: raw.template } : {}),
    ...(typeof raw.startDate === 'string' ? { startDate: raw.startDate } : {}),
    ...(typeof raw.targetDate === 'string' ? { targetDate: raw.targetDate } : {}),
    ...(typeof raw.completedDate === 'string' ? { completedDate: raw.completedDate } : {}),
    progress: typeof raw.progress === 'number' ? raw.progress : 0,
    tasks,
    milestones,
    tags,
    ...(typeof raw.notes === 'string' ? { notes: raw.notes } : {}),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date(0).toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date(0).toISOString(),
  };
}

export class DurableProjectsStore {
  private readonly cache = new Map<string, DurableProjectRecord[]>();

  constructor(private readonly db: Firestore | null) {}

  get hasDb(): boolean {
    return this.db !== null;
  }

  async listForUser(userId: string): Promise<DurableProjectRecord[]> {
    if (!this.db) {
      return [...(this.cache.get(userId) ?? [])];
    }
    const snap = await this.db
      .collection(USER_PROJECTS_COLLECTION)
      .where('userId', '==', userId)
      .get();
    const records = snap.docs
      .map((d) => parseProject(d.data()))
      .filter((r): r is DurableProjectRecord => r !== null);
    this.cache.set(userId, records);
    return [...records];
  }

  async saveUserProjects(userId: string, projects: readonly DurableProjectRecord[]): Promise<void> {
    this.cache.set(userId, [...projects]);
    if (!this.db) return;
    for (const project of projects) {
      const ref = this.db.collection(USER_PROJECTS_COLLECTION).doc(project.id);
      await safeSet(ref, { ...project, userId });
    }
    log.debug({ projectCount: projects.length }, 'Persisted durable user projects');
  }

  clearUserCache(userId: string): void {
    this.cache.delete(userId);
  }
}

let defaultProjectsStore: DurableProjectsStore | null = null;

export function getDurableProjectsStore(db?: Firestore | null): DurableProjectsStore {
  if (db !== undefined) {
    defaultProjectsStore = new DurableProjectsStore(db);
    return defaultProjectsStore;
  }
  if (!defaultProjectsStore) {
    defaultProjectsStore = new DurableProjectsStore(null);
  }
  return defaultProjectsStore;
}

export function clearDurableProjectsCache(userId: string): void {
  defaultProjectsStore?.clearUserCache(userId);
}
