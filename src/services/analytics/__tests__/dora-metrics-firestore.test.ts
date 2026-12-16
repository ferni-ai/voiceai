/**
 * DORA Metrics Firestore Persistence Tests
 *
 * Verifies deployments and incidents persist to Firestore (`dora_deployments`,
 * `dora_incidents`) instead of ephemeral container disk, surviving cold starts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const docs = new Map<string, Record<string, unknown>>();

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
  return {
    collection: (name: string) => ({
      doc: (id: string) => makeRef(`${name}/${id}`),
      limit: () => ({
        get: async () => {
          const matching = [...docs.entries()]
            .filter(([k]) => k.startsWith(`${name}/`))
            .map(([k, data]) => ({
              id: k.split('/').pop() ?? '',
              data: () => structuredClone(data),
              ref: makeRef(k),
            }));
          return { docs: matching };
        },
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
    vi.resetModules();
  });

  it('persists deployments and incidents to Firestore and hydrates them on a fresh instance', async () => {
    const mod1 = await import('../dora-metrics.js');
    const svc1 = mod1.getDORAMetricsService();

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
    vi.resetModules();
    const mod2 = await import('../dora-metrics.js');
    const svc2 = mod2.getDORAMetricsService();
    await svc2.hydrate();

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
});
