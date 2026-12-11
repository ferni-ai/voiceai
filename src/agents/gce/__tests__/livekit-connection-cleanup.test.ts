/**
 * VT-03: Multi-replica worker startup safety & unique per-process workerId.
 *
 * Verifies:
 * 1. Default boot (CLEANUP_STALE_WORKERS unset/false) makes zero removeParticipant calls.
 * 2. Unique workerId / participant identity generation across identical PIDs (e.g. PID 1 containers).
 * 3. Opt-in CLEANUP_STALE_WORKERS=true evicts only demonstrably dead/stale workers and never
 *    kicks active healthy sibling replicas.
 */
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Job, ParticipantInfo_State, ServerMessage, WorkerMessage } from '@livekit/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sockets = vi.hoisted(() => [] as Array<EventEmitter & { sent: Uint8Array[] }>);

vi.mock('ws', async () => {
  const { EventEmitter: Emitter } = await import('node:events');
  class FakeWebSocket extends Emitter {
    static OPEN = 1;
    readyState = 1;
    sent: Uint8Array[] = [];
    constructor() {
      super();
      sockets.push(this);
    }
    send(data: Uint8Array): void {
      this.sent.push(data);
    }
    ping(): void {}
    close(): void {}
    terminate(): void {}
  }
  return { WebSocket: FakeWebSocket };
});

import * as conn from '../livekit-connection.js';

interface MockParticipant {
  identity: string;
  metadata?: string;
  state?: ParticipantInfo_State;
}

function makeRoomService(rooms: Array<{ name: string; participants: MockParticipant[] }>) {
  const byRoom = new Map(rooms.map((r) => [r.name, r.participants]));
  return {
    listRooms: vi.fn(async () => rooms.map((r) => ({ name: r.name })) as never),
    listParticipants: vi.fn(async (roomName: string) => (byRoom.get(roomName) ?? []) as never),
    removeParticipant: vi.fn(async () => undefined),
  };
}

describe('worker identity uniqueness (replacing bare process.pid)', () => {
  beforeEach(() => {
    sockets.length = 0;
  });

  afterEach(() => {
    conn.closeConnection();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  async function requestAvailability(jobId: string): Promise<{
    available: boolean;
    participantIdentity: string;
    participantMetadata: string;
  }> {
    const socketIndex = sockets.length;
    void conn.connectToLiveKit();
    const ws = await vi.waitFor(() => {
      const s = sockets[socketIndex];
      if (!s) throw new Error('socket not created');
      return s;
    });
    ws.emit('open');

    const mark = ws.sent.length;
    ws.emit(
      'message',
      Buffer.from(
        new ServerMessage({
          message: {
            case: 'availability',
            value: { job: new Job({ id: jobId, room: { name: 'room-1' } }) },
          },
        }).toBinary()
      )
    );

    return vi.waitFor(() => {
      const msg = ws.sent
        .slice(mark)
        .map((buf) => {
          const m = new WorkerMessage();
          m.fromBinary(buf);
          return m.message;
        })
        .find((m) => m.case === 'availability');
      if (!msg) throw new Error('no availability response yet');
      return msg.value as {
        available: boolean;
        participantIdentity: string;
        participantMetadata: string;
      };
    });
  }

  it('generates distinct workerIds even with identical hostname and shared PID', () => {
    vi.stubEnv('HOSTNAME', 'lk-pod');
    const base = {
      url: 'wss://test.livekit.cloud',
      apiKey: 'devkey',
      apiSecret: 'devsecret-devsecret-devsecret-00',
      agentName: 'voice-agent',
    };
    const ids = new Set(
      Array.from({ length: 50 }, () => {
        conn.initLiveKitConnection(base, () => undefined);
        return conn.getWorkerInstanceId();
      })
    );
    expect(ids.size).toBe(50);
    const pattern = new RegExp(`^lk-pod-${process.pid}-[a-f0-9]{12}$`);
    for (const id of ids) {
      expect(id).toMatch(pattern);
      expect(id).not.toBe(String(process.pid));
    }

    vi.stubEnv('HOSTNAME', 'lk.pod/01');
    conn.initLiveKitConnection(base, () => undefined);
    expect(conn.getWorkerInstanceId()).toMatch(
      new RegExp(`^lk-pod-01-${process.pid}-[a-f0-9]{12}$`)
    );
  });

  it('assigns distinct participant identities across replica inits sharing process.pid', async () => {
    const base = {
      url: 'http://localhost:7880',
      apiKey: 'devkey',
      apiSecret: 'devsecret-devsecret-devsecret-00',
      agentName: 'voice-agent',
    };
    conn.initLiveKitConnection(base, () => undefined);
    const idA = conn.getWorkerInstanceId();
    const participantA = (await requestAvailability('J-replica-a')).participantIdentity;
    conn.closeConnection();

    conn.initLiveKitConnection(base, () => undefined);
    const idB = conn.getWorkerInstanceId();
    const participantB = (await requestAvailability('J-replica-b')).participantIdentity;

    expect(idA).not.toBe(idB);
    expect(participantA).not.toBe(participantB);
    expect(participantA).toBe(`voice-agent-${idA}`);
    expect(participantA).not.toBe(`voice-agent-${process.pid}`);
    expect(participantB).toBe(`voice-agent-${idB}`);
  });

  it('sends unique workerId in availability participantIdentity and metadata', async () => {
    vi.stubEnv('HOSTNAME', 'pod-alpha');
    conn.initLiveKitConnection(
      {
        url: 'http://localhost:7880',
        apiKey: 'devkey',
        apiSecret: 'devsecret-devsecret-devsecret-00',
        agentName: 'voice-agent',
      },
      () => undefined
    );
    const expectedWorkerId = conn.getWorkerInstanceId();
    const response = await requestAvailability('J-id-test');

    expect(response.available).toBe(true);
    expect(response.participantIdentity).toBe(`voice-agent-${expectedWorkerId}`);
    expect(response.participantIdentity).not.toBe(`voice-agent-${process.pid}`);
    expect(JSON.parse(response.participantMetadata)).toEqual({
      singleProcess: true,
      hostname: 'pod-alpha',
      pid: process.pid,
      workerId: expectedWorkerId,
    });
  });
});

describe('isStaleWorkerCleanupEnabled', () => {
  it('defaults to false when unset or explicitly disabled', () => {
    expect(conn.isStaleWorkerCleanupEnabled({})).toBe(false);
    expect(conn.isStaleWorkerCleanupEnabled({ CLEANUP_STALE_WORKERS: '' })).toBe(false);
    expect(conn.isStaleWorkerCleanupEnabled({ CLEANUP_STALE_WORKERS: 'false' })).toBe(false);
    expect(conn.isStaleWorkerCleanupEnabled({ CLEANUP_STALE_WORKERS: '0' })).toBe(false);
    expect(conn.isStaleWorkerCleanupEnabled({ CLEANUP_STALE_WORKERS: 'off' })).toBe(false);
  });

  it('enables only on explicit opt-in values', () => {
    expect(conn.isStaleWorkerCleanupEnabled({ CLEANUP_STALE_WORKERS: 'true' })).toBe(true);
    expect(conn.isStaleWorkerCleanupEnabled({ CLEANUP_STALE_WORKERS: ' TRUE ' })).toBe(true);
    expect(conn.isStaleWorkerCleanupEnabled({ CLEANUP_STALE_WORKERS: '1' })).toBe(true);
    expect(conn.isStaleWorkerCleanupEnabled({ CLEANUP_STALE_WORKERS: 'on' })).toBe(true);
  });
});

describe('cleanupStaleWorkers — default multi-replica safety', () => {
  const log = vi.fn();

  beforeEach(() => {
    log.mockClear();
    conn.initLiveKitConnection(
      {
        url: 'wss://prod.livekit.cloud',
        apiKey: 'key',
        apiSecret: 'secret-secret-secret-secret-0000',
        agentName: 'voice-agent',
        workerId: 'pod-new-1-aaaaaaaaaaaa',
      },
      log
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('makes zero LiveKit API or removeParticipant calls when CLEANUP_STALE_WORKERS is unset', async () => {
    const roomService = makeRoomService([
      {
        name: 'active-call-room',
        participants: [
          {
            identity: 'voice-agent-pod-sibling-1-bbbbbbbbbbbb',
            state: ParticipantInfo_State.ACTIVE,
            metadata: JSON.stringify({
              hostname: 'pod-sibling',
              pid: 1,
              workerId: 'pod-sibling-1-bbbbbbbbbbbb',
            }),
          },
          { identity: 'caller-user-1', state: ParticipantInfo_State.ACTIVE },
        ],
      },
    ]);

    await conn.cleanupStaleWorkers({ env: {}, roomService });

    expect(roomService.listRooms).not.toHaveBeenCalled();
    expect(roomService.listParticipants).not.toHaveBeenCalled();
    expect(roomService.removeParticipant).not.toHaveBeenCalled();
  });

  it('makes zero removeParticipant calls when CLEANUP_STALE_WORKERS=false', async () => {
    const roomService = makeRoomService([
      {
        name: 'active-call-room',
        participants: [
          {
            identity: 'voice-agent-pod-sibling-1-cccccccccccc',
            state: ParticipantInfo_State.DISCONNECTED,
          },
        ],
      },
    ]);

    await conn.cleanupStaleWorkers({
      env: { CLEANUP_STALE_WORKERS: 'false' },
      roomService,
    });

    expect(roomService.listRooms).not.toHaveBeenCalled();
    expect(roomService.removeParticipant).not.toHaveBeenCalled();
  });

  it('gce-voice-worker.ts gates boot cleanup behind isStaleWorkerCleanupEnabled()', () => {
    const workerSrc = readFileSync(join(__dirname, '..', '..', 'gce-voice-worker.ts'), 'utf8');
    expect(workerSrc).toMatch(
      /if\s*\(\s*isStaleWorkerCleanupEnabled\([^)]*\)\s*\)\s*\{[\s\S]*?await cleanupStaleWorkers\(\);[\s\S]*?\}/
    );
    expect(workerSrc.match(/cleanupStaleWorkers\s*\(/g)).toHaveLength(1);
  });
});

describe('cleanupStaleWorkers — explicit CLEANUP_STALE_WORKERS=true', () => {
  const log = vi.fn();

  beforeEach(() => {
    log.mockClear();
    conn.initLiveKitConnection(
      {
        url: 'wss://dev.livekit.cloud',
        apiKey: 'key',
        apiSecret: 'secret-secret-secret-secret-0000',
        agentName: 'voice-agent',
        workerId: 'dev-host-2000-aaaaaaaaaaaa',
      },
      log
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('evicts only dead same-host workers and DISCONNECTED agents, never healthy siblings', async () => {
    const roomService = makeRoomService([
      {
        name: 'room-mixed',
        participants: [
          // Self — must never be evicted
          {
            identity: 'voice-agent-dev-host-2000-aaaaaaaaaaaa',
            state: ParticipantInfo_State.ACTIVE,
            metadata: JSON.stringify({
              hostname: 'dev-host',
              pid: 2000,
              workerId: 'dev-host-2000-aaaaaaaaaaaa',
            }),
          },
          // Dead previous local worker on same host — MUST be evicted
          {
            identity: 'voice-agent-dev-host-1999-deaddeaddead',
            state: ParticipantInfo_State.ACTIVE,
            metadata: JSON.stringify({
              hostname: 'dev-host',
              pid: 1999,
              workerId: 'dev-host-1999-deaddeaddead',
            }),
          },
          // Live sibling worker on same host — MUST be preserved
          {
            identity: 'voice-agent-dev-host-2001-alivealiveal',
            state: ParticipantInfo_State.ACTIVE,
            metadata: JSON.stringify({
              hostname: 'dev-host',
              pid: 2001,
              workerId: 'dev-host-2001-alivealiveal',
            }),
          },
          // Healthy sibling replica on ANOTHER host — MUST be preserved even if pid 1999 is dead locally
          {
            identity: 'voice-agent-remote-pod-1999-111122223333',
            state: ParticipantInfo_State.ACTIVE,
            metadata: JSON.stringify({
              hostname: 'remote-pod',
              pid: 1999,
              workerId: 'remote-pod-1999-111122223333',
            }),
          },
          // Container PID-1 collision (same pid as currentPid) — MUST be preserved
          {
            identity: 'voice-agent-dev-host-2000-999988887777',
            state: ParticipantInfo_State.ACTIVE,
            metadata: JSON.stringify({
              hostname: 'dev-host',
              pid: 2000,
              workerId: 'dev-host-2000-999988887777',
            }),
          },
          // Unattributed active agent (no metadata) — fail-safe: MUST be preserved
          {
            identity: 'voice-agent-legacy-999',
            state: ParticipantInfo_State.ACTIVE,
          },
          // Agent participant already DISCONNECTED in LiveKit — MUST be evicted
          {
            identity: 'voice-agent-old-disconnected-1234',
            state: ParticipantInfo_State.DISCONNECTED,
          },
          // Non-agent human caller even if DISCONNECTED — MUST be preserved
          {
            identity: 'user-caller-42',
            state: ParticipantInfo_State.DISCONNECTED,
          },
        ],
      },
    ]);

    await conn.cleanupStaleWorkers({
      env: { CLEANUP_STALE_WORKERS: 'true' },
      hostname: 'dev-host',
      pid: 2000,
      isProcessAlive: (pid) => pid === 2001,
      roomService,
    });

    expect(roomService.removeParticipant).toHaveBeenCalledTimes(2);
    expect(roomService.removeParticipant).toHaveBeenCalledWith(
      'room-mixed',
      'voice-agent-dev-host-1999-deaddeaddead'
    );
    expect(roomService.removeParticipant).toHaveBeenCalledWith(
      'room-mixed',
      'voice-agent-old-disconnected-1234'
    );
  });

  it('respects external isWorkerAlive lease verifier (evicts expired, preserves active)', async () => {
    const roomService = makeRoomService([
      {
        name: 'room-leases',
        participants: [
          {
            identity: 'voice-agent-pod-b-1-expiredlease',
            state: ParticipantInfo_State.ACTIVE,
            metadata: JSON.stringify({
              hostname: 'pod-b',
              pid: 1,
              workerId: 'pod-b-1-expiredlease',
            }),
          },
          {
            identity: 'voice-agent-pod-c-1-healthylease',
            state: ParticipantInfo_State.DISCONNECTED,
            metadata: JSON.stringify({
              hostname: 'pod-c',
              pid: 1,
              workerId: 'pod-c-1-healthylease',
            }),
          },
        ],
      },
    ]);

    await conn.cleanupStaleWorkers({
      env: { CLEANUP_STALE_WORKERS: 'true' },
      hostname: 'pod-a',
      pid: 1,
      isWorkerAlive: ({ workerId }) => {
        if (workerId === 'pod-b-1-expiredlease') return false;
        if (workerId === 'pod-c-1-healthylease') return true;
        return undefined;
      },
      roomService,
    });

    expect(roomService.removeParticipant).toHaveBeenCalledTimes(1);
    expect(roomService.removeParticipant).toHaveBeenCalledWith(
      'room-leases',
      'voice-agent-pod-b-1-expiredlease'
    );
  });

  it('continues removing remaining stale participants if one removal fails', async () => {
    const roomService = makeRoomService([
      {
        name: 'room-err',
        participants: [
          { identity: 'voice-agent-stale-1', state: ParticipantInfo_State.DISCONNECTED },
          { identity: 'voice-agent-stale-2', state: ParticipantInfo_State.DISCONNECTED },
        ],
      },
    ]);
    roomService.removeParticipant
      .mockRejectedValueOnce(new Error('already left'))
      .mockResolvedValueOnce(undefined);

    await expect(
      conn.cleanupStaleWorkers({ env: { CLEANUP_STALE_WORKERS: 'true' }, roomService })
    ).resolves.toBeUndefined();

    expect(roomService.removeParticipant).toHaveBeenCalledTimes(2);
    expect(roomService.removeParticipant).toHaveBeenLastCalledWith(
      'room-err',
      'voice-agent-stale-2'
    );
  });

  it('default local-process check treats ESRCH as dead and EPERM, running PIDs, or invalid PIDs as alive', async () => {
    const runningPid = process.pid;
    const otherCurrentPid = runningPid + 1;
    const roomService = makeRoomService([
      {
        name: 'room-os-probe',
        participants: [
          {
            identity: 'voice-agent-dev-host-running',
            state: ParticipantInfo_State.ACTIVE,
            metadata: JSON.stringify({
              hostname: 'dev-host',
              pid: runningPid,
              workerId: 'dev-host-running',
            }),
          },
          {
            identity: 'voice-agent-dev-host-esrch',
            state: ParticipantInfo_State.ACTIVE,
            metadata: JSON.stringify({
              hostname: 'dev-host',
              pid: 999999,
              workerId: 'dev-host-esrch',
            }),
          },
          {
            identity: 'voice-agent-dev-host-eperm',
            state: ParticipantInfo_State.ACTIVE,
            metadata: JSON.stringify({
              hostname: 'dev-host',
              pid: 1,
              workerId: 'dev-host-eperm',
            }),
          },
          {
            identity: 'voice-agent-dev-host-zero-pid',
            state: ParticipantInfo_State.ACTIVE,
            metadata: JSON.stringify({
              hostname: 'dev-host',
              pid: 0,
              workerId: 'dev-host-zero-pid',
            }),
          },
          {
            identity: 'voice-agent-dev-host-neg-pid',
            state: ParticipantInfo_State.ACTIVE,
            metadata: JSON.stringify({
              hostname: 'dev-host',
              pid: -5,
              workerId: 'dev-host-neg-pid',
            }),
          },
        ],
      },
    ]);

    const realKill = process.kill.bind(process);
    const killSpy = vi.spyOn(process, 'kill').mockImplementation((pid, signal) => {
      if (pid === 999999) {
        throw Object.assign(new Error('no such process'), { code: 'ESRCH' });
      }
      if (pid === 1) {
        throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
      }
      return realKill(pid, signal);
    });

    await conn.cleanupStaleWorkers({
      env: { CLEANUP_STALE_WORKERS: 'true' },
      hostname: 'dev-host',
      pid: otherCurrentPid,
      roomService,
    });

    expect(killSpy).toHaveBeenCalledWith(runningPid, 0);
    expect(killSpy).toHaveBeenCalledWith(999999, 0);
    expect(killSpy).toHaveBeenCalledWith(1, 0);
    expect(killSpy).not.toHaveBeenCalledWith(0, expect.anything());
    expect(killSpy).not.toHaveBeenCalledWith(-5, expect.anything());

    expect(roomService.removeParticipant).toHaveBeenCalledTimes(1);
    expect(roomService.removeParticipant).toHaveBeenCalledWith(
      'room-os-probe',
      'voice-agent-dev-host-esrch'
    );
  });
});
