/**
 * DORA Metrics Firestore Persistence Tests
 *
 * Verifies deployments and incidents persist to Firestore (`dora_deployments`,
 * `dora_incidents`) instead of ephemeral container disk, hydrate newest-first via
 * descending orderBy, and guard against stale hydrate() resurrecting data after reset().
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const docs = new Map<string, Record<string, unknown>>();
const orderByCalls: Array<{ collection: string; field: string; dir: string }> = [];
let hydrateGate: (() => void) | null = null;

function createFakeDb() {
  const makeRef = (path: string) => ({
    path,
    id: path.split('/').pop() ?? '',
    set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
      const prev = opts?.merge ? (docs.get(path) ?? {}) : {};
      docs.set(path, structuredClone({ ...prev, ...data }));
    },
    delete: async () => {
      docs.delete(path);
    },
  });

  const getMatching = async (name: string, orderField?: string, orderDir = 'asc') => {
    if (hydrateGate) {
      await new Promise<void>((resolve) => {
        const prev = hydrateGate;
        hydrateGate = () => {
          prev?.();
          resolve();
        };
      });
    }
    const matching = [...docs.entries()]
      .filter(([k]) => k.startsWith(`${name}/`))
      .map(([k, data]) => ({
        id: k.split('/').pop() ?? '',
        data: () => structuredClone(data),
        ref: makeRef(k),
      }));
    if (orderField) {
      matching.sort((a, b) => {
        const va = String(a.data()[orderField] ?? '');
        const vb = String(b.data()[orderField] ?? '');
        return orderDir === 'desc' ? vb.localeCompare(va) : va.localeCompare(vb);
      });
    }
    return { docs: matching };
  };

  return {
    collection: (name: string) => ({
      doc: (id: string) => makeRef(`${name}/${id}`),
      orderBy: (field: string, dir = 'asc') => {
        orderByCalls.push({ collection: name, field, dir });
        return {
          limit: () => ({
            get: () => getMatching(name, field, dir),
          }),
        };
      },
      limit: () => ({
        get: () => getMatching(name),
      }),
    }),
  };
}

vi.mock('../../stores/durable-firestore.js', () => ({
  getDurableFirestore: () => createFakeDb(),
}));

describe('DORAMetricsService Firestore persistence', () => {
  beforeEach(() => {
    docs.clear();
    orderByCalls.length = 0;
    hydrateGate = null;
    vi.resetModules();
  });

  it('persists deployments and incidents, hydrates newest-first via orderBy desc, and clears on reset', async () => {
    const mod1 = await import('../dora-metrics.js');
    const svc1 = mod1.getDORAMetricsService();
    await svc1.waitForHydration();

    const dep = svc1.recordDeployment({
      timestamp: new Date().toISOString(),
      commitSha: 'abc1234',
      branch: 'main',
      environment: 'production',
      duration: 900,
      success: true,
      triggeredBy: 'ci',
    });
    const inc = svc1.recordIncident({
      title: 'High latency',
      severity: 'major',
      startedAt: new Date(Date.now() - 20 * 60_000).toISOString(),
      affectedServices: ['john-bogle-ui'],
    });
    svc1.resolveIncident(inc.id, {
      resolvedAt: new Date().toISOString(),
      resolution: 'Rolled back revision',
    });
    svc1.markDeploymentFailed(dep.id, true);
    await svc1.flush();

    expect(docs.has(`dora_deployments/${dep.id}`)).toBe(true);
    expect(docs.get(`dora_deployments/${dep.id}`)?.rollback).toBe(true);
    expect(docs.has(`dora_incidents/${inc.id}`)).toBe(true);
    expect(docs.get(`dora_incidents/${inc.id}`)?.resolution).toBe('Rolled back revision');

    // Simulate cold start on a second Cloud Run instance
    orderByCalls.length = 0;
    vi.resetModules();
    const mod2 = await import('../dora-metrics.js');
    const svc2 = mod2.getDORAMetricsService();
    await svc2.waitForHydration();

    expect(orderByCalls).toContainEqual({
      collection: 'dora_deployments',
      field: 'timestamp',
      dir: 'desc',
    });
    expect(orderByCalls).toContainEqual({
      collection: 'dora_incidents',
      field: 'startedAt',
      dir: 'desc',
    });
    expect(svc2.getDeployments(10)).toHaveLength(1);
    expect(svc2.getDeployments(10)[0].id).toBe(dep.id);
    expect(svc2.getIncidents(10)).toHaveLength(1);
    expect(svc2.getIncidents(10)[0].resolvedAt).toBeDefined();
    expect(svc2.getMetrics().totalDeploymentsLast30d).toBe(1);
    expect(svc2.getMetrics().failedDeploymentsLast30d).toBe(1);

    // Reset clears Firestore collections too
    svc2.reset();
    await svc2.flush();
    expect(docs.size).toBe(0);
  });

  it('discards stale in-flight hydrate() results when reset() runs mid-hydration', async () => {
    docs.set('dora_deployments/dep_old', {
      id: 'dep_old',
      timestamp: new Date().toISOString(),
      commitSha: 'oldsha',
      branch: 'main',
      environment: 'production',
      duration: 600,
      success: true,
      triggeredBy: 'ci',
    });

    // Gate reads so initial hydrate() stays in flight while reset() executes
    hydrateGate = () => undefined;
    const mod = await import('../dora-metrics.js');
    const svc = mod.getDORAMetricsService();

    // Wait a tick for hydrate() to enter the gated fetch, then reset() before it resolves
    await new Promise<void>((r) => {
      setTimeout(r, 10);
    });
    const release = hydrateGate;
    hydrateGate = null;
    svc.reset();
    release?.();
    await svc.waitForHydration();
    await svc.flush();

    expect(svc.getDeployments(10)).toHaveLength(0);
  });
});
