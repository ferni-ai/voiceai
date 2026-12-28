import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isDeployedHost } from '../deployed-host.js';
import { detectStoreType } from '../store-factory.js';

describe('isDeployedHost', () => {
  it('counts production and any Cloud Run service as deployed', () => {
    expect(isDeployedHost({ NODE_ENV: 'production' })).toBe(true);
    expect(isDeployedHost({ NODE_ENV: 'staging', K_SERVICE: 'ferni-ui-dev' })).toBe(true);
  });

  it('keeps local runs and tests in memory', () => {
    expect(isDeployedHost({ NODE_ENV: 'development' })).toBe(false);
    expect(isDeployedHost({ NODE_ENV: 'test' })).toBe(false);
    expect(isDeployedHost({})).toBe(false);
  });
});

describe('detectStoreType on the dev UI host', () => {
  beforeEach(() => {
    vi.stubEnv('MEMORY_STORE_TYPE', '');
    vi.stubEnv('DATABASE_URL', '');
    vi.stubEnv('GCLOUD_PROJECT', '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses Firestore on Cloud Run with NODE_ENV=staging', () => {
    vi.stubEnv('NODE_ENV', 'staging');
    vi.stubEnv('K_SERVICE', 'ferni-ui-dev');
    vi.stubEnv('GOOGLE_CLOUD_PROJECT', 'demo-project');
    expect(detectStoreType()).toBe('firestore');
  });

  it('stays in memory for a local staging run with no Cloud Run service', () => {
    vi.stubEnv('NODE_ENV', 'staging');
    vi.stubEnv('K_SERVICE', '');
    vi.stubEnv('GOOGLE_CLOUD_PROJECT', 'demo-project');
    expect(detectStoreType()).toBe('memory');
  });
});
