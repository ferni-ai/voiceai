/**
 * Spotify device discovery, caching, car-device filtering, wake-up retries,
 * and best-playback-device selection.
 */

import * as fs from 'fs';
import * as path from 'path';
import { getLogger } from '../../../utils/safe-logger.js';
import { checkPremiumStatus, sleep, spotifyRequest } from './spotify-api-client.js';

interface SpotifyDevice {
  id: string;
  name: string;
  type: string;
  is_active: boolean;
}

interface DeviceCache {
  devices: SpotifyDevice[];
  timestamp: number;
}

const DEVICE_CACHE_TTL_MS = 30000;
const CAR_PATTERNS = [
  /\br1[st]?\b/,
  /\btesla\b/,
  /\bmodel [3sxy]\b/,
  /\bcarplay\b/,
  /\bandroid auto\b/,
  /\bcar\b/,
  /\bvehicle\b/,
  /\bbmw\b/,
  /\baudi\b/,
  /\bford\b/,
  /\btoyota\b/,
  /\bhonda\b/,
  /\bvolvo\b/,
  /\bsubaru\b/,
  /\bjeep\b/,
  /\brivian\b/,
];

let deviceCache: DeviceCache | null = null;
let lastUsedDeviceId: string | null = null;

function getWebPlayerDeviceId(): string | null {
  try {
    const deviceFile = path.join(process.cwd(), '.spotify-device.json');
    if (fs.existsSync(deviceFile)) {
      const data = JSON.parse(fs.readFileSync(deviceFile, 'utf8'));
      return data.device_id || null;
    }
  } catch (error) {
    getLogger().debug({ error }, 'Could not read Spotify device file');
  }
  return null;
}

export function clearDeviceCache(): void {
  deviceCache = null;
  getLogger().debug('🎵 Device cache cleared');
}

export function recordSuccessfulDevice(deviceId: string, deviceName: string): void {
  lastUsedDeviceId = deviceId;
  getLogger().debug({ deviceId, deviceName }, '🎵 Recorded last-used device');
}

export async function getAvailableDevices(): Promise<SpotifyDevice[]> {
  if (deviceCache && Date.now() - deviceCache.timestamp < DEVICE_CACHE_TTL_MS) {
    getLogger().debug({ deviceCount: deviceCache.devices.length }, '🎵 Using cached device list');
    return deviceCache.devices;
  }

  try {
    const result = (await spotifyRequest('/me/player/devices')) as {
      devices: SpotifyDevice[];
    };
    const devices = result.devices || [];
    deviceCache = { devices, timestamp: Date.now() };
    getLogger().debug({ deviceCount: devices.length }, '🎵 Fetched fresh device list');
    return devices;
  } catch (error) {
    getLogger().warn(
      { error: error instanceof Error ? error.message : error },
      '🎵 Failed to get Spotify devices - user may need to open Spotify app'
    );
    return [];
  }
}

async function wakeDevice(deviceId: string): Promise<boolean> {
  const maxRetries = 3;
  const baseDelayMs = 500;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      getLogger().debug({ deviceId, attempt }, '🎵 Attempting to wake device');
      await spotifyRequest('/me/player', 'PUT', { device_ids: [deviceId], play: false });
      clearDeviceCache();
      await sleep(baseDelayMs * Math.pow(2, attempt - 1));

      const devices = await getAvailableDevices();
      const targetDevice = devices.find((d) => d.id === deviceId);
      if (targetDevice?.is_active) {
        getLogger().info(
          { deviceId, deviceName: targetDevice.name, attempts: attempt },
          '🎵 ✅ Device woke up successfully'
        );
        return true;
      }
      if (attempt < maxRetries) {
        getLogger().debug({ deviceId, attempt }, '🎵 Device not yet active, retrying...');
      }
    } catch (error) {
      getLogger().debug({ error, deviceId, attempt }, '🎵 Wake attempt failed');
      if (attempt >= maxRetries) break;
    }
  }

  getLogger().debug({ deviceId }, '🎵 Device did not confirm active state after retries');
  return false;
}

async function wakeAnyDevice(
  devices: Array<{ id: string; name: string }>
): Promise<{ deviceId: string; deviceName: string } | null> {
  getLogger().info({ deviceCount: devices.length }, '🎵 Attempting to wake any available device');
  const results = await Promise.all(
    devices.slice(0, 3).map(async (device) => ((await wakeDevice(device.id)) ? device : null))
  );
  const wokenDevice = results.find((d) => d !== null);

  if (wokenDevice) {
    getLogger().info(
      { deviceId: wokenDevice.id, deviceName: wokenDevice.name },
      '🎵 ✅ Successfully woke a device'
    );
    return { deviceId: wokenDevice.id, deviceName: wokenDevice.name };
  }
  return null;
}

function isCarDevice(device: { name: string; type: string }): boolean {
  if (device.type.toLowerCase() === 'automobile') return true;
  const name = device.name.toLowerCase();
  return CAR_PATTERNS.some((p) => p.test(name));
}

function scoreDevice(device: SpotifyDevice): number {
  if (isCarDevice(device)) return -1000;

  let score = device.is_active ? 100 : 0;
  const type = device.type.toLowerCase();
  if (type === 'computer') score += 50;
  if (type === 'speaker') score += 40;
  if (type === 'smartphone') score += 20;
  if (type === 'tv') score += 10;
  return score;
}

function listOtherDevices(
  devices: SpotifyDevice[],
  selectedId: string
): Array<{ id: string; name: string }> {
  return devices.filter((d) => d.id !== selectedId).map((d) => ({ id: d.id, name: d.name }));
}

export async function getBestPlaybackDevice(): Promise<{
  deviceId: string | null;
  deviceName: string | null;
  source: 'web' | 'last_used' | 'active' | 'available' | 'woken' | 'none';
  otherDevices: Array<{ id: string; name: string }>;
}> {
  const devices = await getAvailableDevices();

  if (devices.length > 0) {
    getLogger().info(
      {
        devices: devices.map((d) => ({
          name: d.name,
          type: d.type,
          active: d.is_active,
          isCar: isCarDevice(d),
          score: scoreDevice(d),
        })),
      },
      '🎵 Available Spotify devices (with car detection)'
    );
  }

  const nonCarDevices = devices.filter((d) => !isCarDevice(d));

  const webDeviceId = getWebPlayerDeviceId();
  if (webDeviceId) {
    if (await checkPremiumStatus()) {
      const otherDevices = listOtherDevices(devices, webDeviceId);
      getLogger().info(
        { webDeviceId, otherDevicesCount: otherDevices.length },
        '🎵 Using web player (where user is talking)'
      );
      return { deviceId: webDeviceId, deviceName: 'Your browser', source: 'web', otherDevices };
    }
    getLogger().debug('Web player registered but account is not Premium - skipping');
  }

  if (lastUsedDeviceId) {
    const lastDevice = nonCarDevices.find((d) => d.id === lastUsedDeviceId);
    if (lastDevice) {
      getLogger().info(
        { deviceId: lastUsedDeviceId, deviceName: lastDevice.name },
        '🎵 Using last-used device (not a car)'
      );
      return {
        deviceId: lastDevice.id,
        deviceName: lastDevice.name,
        source: 'last_used',
        otherDevices: listOtherDevices(devices, lastUsedDeviceId),
      };
    }
  }

  if (nonCarDevices.length > 0) {
    const sorted = [...nonCarDevices].sort((a, b) => scoreDevice(b) - scoreDevice(a));
    const bestDevice = sorted[0];

    if (bestDevice.is_active) {
      getLogger().info(
        {
          deviceId: bestDevice.id,
          deviceName: bestDevice.name,
          type: bestDevice.type,
          score: scoreDevice(bestDevice),
        },
        '🎵 Using best active non-car device'
      );
      return {
        deviceId: bestDevice.id,
        deviceName: bestDevice.name,
        source: 'active',
        otherDevices: listOtherDevices(devices, bestDevice.id),
      };
    }

    const wokenDevice = await wakeAnyDevice(sorted.map((d) => ({ id: d.id, name: d.name })));
    if (wokenDevice) {
      return {
        deviceId: wokenDevice.deviceId,
        deviceName: wokenDevice.deviceName,
        source: 'woken',
        otherDevices: listOtherDevices(devices, wokenDevice.deviceId),
      };
    }

    getLogger().info(
      { deviceId: bestDevice.id, deviceName: bestDevice.name },
      '🎵 No non-car device responded to wake, trying best available anyway'
    );
    return {
      deviceId: bestDevice.id,
      deviceName: bestDevice.name,
      source: 'available',
      otherDevices: listOtherDevices(devices, bestDevice.id),
    };
  }

  if (devices.length > 0) {
    getLogger().warn(
      { carDevices: devices.map((d) => d.name) },
      '🎵 Only car devices found - skipping auto-play (user must explicitly request car playback)'
    );
  }

  return { deviceId: null, deviceName: null, source: 'none', otherDevices: [] };
}
