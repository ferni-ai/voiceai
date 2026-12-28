/**
 * Dev Panel Network Simulation & Storage Management Handlers
 */

import { INSTALLED_AGENTS_KEY } from '../../../services/marketplace.service.js';
import { avatarFeedback } from '../../avatar-feedback.ui.js';
import { log, trackedTimeout } from '../state.js';

let networkSimulation = 'excellent';
let latencySimulation = 0;

declare global {
  interface Window {
    __devNetwork?: {
      quality: string;
      latency: number;
      packetLoss: number;
    };
    __devFetch?: typeof fetch;
    __originalFetch?: typeof fetch;
  }
}

export function setNetworkSimulation(network: string): void {
  networkSimulation = network;
  window.__devNetwork = window.__devNetwork ?? { quality: 'excellent', latency: 0, packetLoss: 0 };
  window.__devNetwork.quality = network;

  const packetLossMap: Record<string, number> = {
    excellent: 0,
    good: 0.01,
    poor: 0.1,
    offline: 1,
  };
  window.__devNetwork.packetLoss = packetLossMap[network] ?? 0;

  window.dispatchEvent(
    new CustomEvent('ferni:connection-quality', {
      detail: { quality: network },
    })
  );

  switch (network) {
    case 'excellent':
      avatarFeedback.success('Excellent connection');
      break;
    case 'good':
      avatarFeedback.info('Good connection (1% packet loss)');
      break;
    case 'poor':
      avatarFeedback.warning('Poor connection (10% packet loss)');
      break;
    case 'offline':
      avatarFeedback.error('Offline mode (simulated)');
      avatarFeedback.disconnected();
      break;
  }

  log.info({ network, packetLoss: window.__devNetwork.packetLoss }, 'Set network simulation');
}

export function setLatencySimulation(latency: number): void {
  latencySimulation = latency;
  window.__devNetwork = window.__devNetwork ?? { quality: 'excellent', latency: 0, packetLoss: 0 };
  window.__devNetwork.latency = latency;

  if (latency > 0 && !window.__devFetch) {
    installDevFetchWrapper();
  } else if (latency === 0 && window.__devFetch) {
    uninstallDevFetchWrapper();
  }

  avatarFeedback.info(`Latency: ${latency}ms${latency > 0 ? ' (affects API calls)' : ''}`);
  log.info({ latency }, 'Set latency simulation');
}

function installDevFetchWrapper(): void {
  if (window.__devFetch) return;
  window.__originalFetch = window.fetch.bind(window);

  window.__devFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const latency = window.__devNetwork?.latency ?? 0;
    const packetLoss = window.__devNetwork?.packetLoss ?? 0;

    if (packetLoss > 0 && Math.random() < packetLoss) {
      log.debug({ latency, packetLoss }, 'Simulating packet loss');
      throw new Error('Network request failed (simulated packet loss)');
    }

    if (latency > 0) {
      await new Promise((resolve) => trackedTimeout(() => resolve(undefined), latency));
    }

    return window.__originalFetch!(input, init);
  };

  window.fetch = window.__devFetch;
  log.info('Dev fetch wrapper installed (latency simulation active)');
}

function uninstallDevFetchWrapper(): void {
  if (window.__originalFetch) {
    window.fetch = window.__originalFetch;
    window.__devFetch = undefined;
    window.__originalFetch = undefined;
    log.info('Dev fetch wrapper removed');
  }
}

export function getNetworkSimulation(): string {
  return networkSimulation;
}

export function getLatencySimulation(): number {
  return latencySimulation;
}

export function shouldSimulateNetworkFailure(): boolean {
  const packetLoss = window.__devNetwork?.packetLoss ?? 0;
  return packetLoss > 0 && Math.random() < packetLoss;
}

export function handleStorageAction(action: string): void {
  switch (action) {
    case 'view':
      viewStorage();
      break;
    case 'clear-cache':
      clearCache();
      break;
    case 'clear-marketplace':
      clearMarketplaceAgents();
      break;
    case 'clear-all':
      clearAllStorage();
      break;
    case 'export':
      exportStorage();
      break;
    default:
      log.warn({ action }, 'Unknown storage action');
  }
}

function viewStorage(): void {
  const ferniKeys = Object.keys(localStorage).filter(
    (k) => k.startsWith('ferni') || k.startsWith('voiceai')
  );

  const storageData: Record<string, unknown> = {};
  ferniKeys.forEach((key) => {
    try {
      storageData[key] = JSON.parse(localStorage.getItem(key) ?? '');
    } catch {
      storageData[key] = localStorage.getItem(key);
    }
  });

  log.info({ count: ferniKeys.length, storageData }, 'Ferni Storage');
  avatarFeedback.info(`${ferniKeys.length} items logged to console`);
}

function clearCache(): void {
  const cacheKeys = Object.keys(localStorage).filter(
    (k) => k.includes('cache') || k.includes('temp')
  );
  cacheKeys.forEach((key) => localStorage.removeItem(key));

  avatarFeedback.success(`Cleared ${cacheKeys.length} cache items`);
  updateStorageCount();
  log.info({ count: cacheKeys.length }, 'Cleared cache');
}

function clearMarketplaceAgents(): void {
  const existing = localStorage.getItem(INSTALLED_AGENTS_KEY);

  if (existing) {
    try {
      const agents = JSON.parse(existing) as Record<string, unknown>;
      const count = Object.keys(agents).length;
      localStorage.removeItem(INSTALLED_AGENTS_KEY);
      avatarFeedback.success(`Cleared ${count} marketplace agent(s)`);
      updateStorageCount();
      log.info({ count }, 'Cleared marketplace agents');
      trackedTimeout(() => {
        window.location.reload();
      }, 500);
    } catch {
      localStorage.removeItem(INSTALLED_AGENTS_KEY);
      avatarFeedback.success('Cleared marketplace data');
      log.info('Cleared marketplace data (corrupted format)');
    }
  } else {
    avatarFeedback.info('No marketplace agents installed');
    log.info('No marketplace agents to clear');
  }
}

function clearAllStorage(): void {
  if (!confirm('This will clear ALL Ferni data including your progress. Continue?')) {
    return;
  }

  const ferniKeys = Object.keys(localStorage).filter(
    (k) => k.startsWith('ferni') || k.startsWith('voiceai')
  );
  ferniKeys.forEach((key) => localStorage.removeItem(key));

  avatarFeedback.warning(`Cleared ${ferniKeys.length} items`);
  updateStorageCount();
  log.info({ count: ferniKeys.length }, 'Cleared all Ferni storage');
}

function exportStorage(): void {
  const ferniKeys = Object.keys(localStorage).filter(
    (k) => k.startsWith('ferni') || k.startsWith('voiceai')
  );

  const exportData: Record<string, unknown> = {};
  ferniKeys.forEach((key) => {
    try {
      exportData[key] = JSON.parse(localStorage.getItem(key) ?? '');
    } catch {
      exportData[key] = localStorage.getItem(key);
    }
  });

  const jsonData = JSON.stringify(exportData, null, 2);
  log.info({ count: ferniKeys.length, exportData }, 'Storage export data');

  navigator.clipboard
    .writeText(jsonData)
    .then(() => avatarFeedback.success('Copied to clipboard!'))
    .catch(() => avatarFeedback.info('Data logged to console'));
}

function updateStorageCount(): void {
  const countEl = document.getElementById('storage-count');
  if (countEl) {
    const count = Object.keys(localStorage).filter(
      (k) => k.startsWith('ferni') || k.startsWith('voiceai')
    ).length;
    countEl.textContent = String(count);
  }
}
