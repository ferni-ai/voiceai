/**
 * Pins getBestPlaybackDevice()'s otherDevices behavior for both the 'woken'
 * and 'available' branches: otherDevices must exclude the actually selected
 * device (by ID) rather than dropping devices[0] by index.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const spotifyRequestMock = vi.fn();
const checkPremiumStatusMock = vi.fn(async () => false);
const sleepMock = vi.fn(async () => undefined);

vi.mock('../spotify-api-client.js', () => ({
  spotifyRequest: (...args: unknown[]) => spotifyRequestMock(...args),
  checkPremiumStatus: () => checkPremiumStatusMock(),
  sleep: () => sleepMock(),
}));

import { clearDeviceCache, getBestPlaybackDevice } from '../spotify-device-manager.js';

describe('getBestPlaybackDevice otherDevices selection', () => {
  beforeEach(() => {
    clearDeviceCache();
    spotifyRequestMock.mockReset();
    checkPremiumStatusMock.mockResolvedValue(false);
    sleepMock.mockResolvedValue(undefined);
  });

  it('excludes the woken device by id (not devices[0]) in the woken branch', async () => {
    const devices = [
      { id: 'car-1', name: 'Tesla Model 3', type: 'Automobile', is_active: false },
      { id: 'phone-1', name: 'Living Phone', type: 'Smartphone', is_active: false },
      { id: 'mac-1', name: 'Studio Mac', type: 'Computer', is_active: false },
    ];
    let getDevicesCalls = 0;

    spotifyRequestMock.mockImplementation(
      async (endpoint: string, options?: { method?: string }) => {
        if (endpoint === '/me/player/devices') {
          getDevicesCalls += 1;
          // Initial discovery: all inactive; wake verification: Studio Mac becomes active
          if (getDevicesCalls === 1) return { devices };
          return {
            devices: devices.map((d) => (d.id === 'mac-1' ? { ...d, is_active: true } : d)),
          };
        }
        if (endpoint === '/me/player' && options?.method === 'PUT') {
          return {};
        }
        return {};
      }
    );

    const result = await getBestPlaybackDevice();

    expect(result.source).toBe('woken');
    expect(result.deviceId).toBe('mac-1');
    expect(result.otherDevices.map((d) => d.id)).toEqual(['car-1', 'phone-1']);
    expect(result.otherDevices.some((d) => d.id === result.deviceId)).toBe(false);
  });

  it('excludes the selected best device by id (not devices[0]) in the available branch', async () => {
    const devices = [
      { id: 'car-1', name: 'Tesla Model 3', type: 'Automobile', is_active: false },
      { id: 'phone-1', name: 'Living Phone', type: 'Smartphone', is_active: false },
      { id: 'mac-1', name: 'Studio Mac', type: 'Computer', is_active: false },
    ];

    spotifyRequestMock.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/me/player/devices') {
        // Never wakes up — falls through to 'available' with highest-scored non-car (mac-1)
        return { devices };
      }
      throw new Error('wake failed');
    });

    const result = await getBestPlaybackDevice();

    expect(result.source).toBe('available');
    expect(result.deviceId).toBe('mac-1');
    expect(result.otherDevices.map((d) => d.id)).toEqual(['car-1', 'phone-1']);
    expect(result.otherDevices.some((d) => d.id === result.deviceId)).toBe(false);
  });
});
