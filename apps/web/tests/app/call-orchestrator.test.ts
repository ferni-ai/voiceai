import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

import { CALL_SEQUENCES } from '../../src/app/call/call-adapters.js';
import { createCallOrchestrator } from '../../src/app/call/call-orchestrator.js';
import type {
  ChannelAdapter,
  ChannelCommand,
  ConductorClock,
} from '../../src/app/call/conductor.js';
import type { ChannelId } from '../../src/app/call/conductor-trace.js';
import { CONVERSATION_CONTINUE_EVENT } from '../../src/app/conversation-continue.js';
import type { CueRoom } from '../../src/ui/speaker-cues-signals.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ARRIVAL_MS = CALL_SEQUENCES.arrival_joined?.totalDuration ?? 1600;

interface ScheduledTimer {
  id: number;
  at: number;
  fn: () => void;
  cancelled: boolean;
}

class FakeClock implements ConductorClock {
  private current = 0;
  private nextId = 1;
  private timers: ScheduledTimer[] = [];

  now(): number {
    return this.current;
  }

  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.timers.push({ id, at: this.current + Math.max(0, ms), fn, cancelled: false });
    return id;
  }

  clearTimeout(handle: unknown): void {
    const id = handle as number;
    const item = this.timers.find((t) => t.id === id);
    if (item) item.cancelled = true;
  }

  advance(ms: number): void {
    const target = this.current + ms;
    while (true) {
      const next = this.timers
        .filter((t) => !t.cancelled && t.at <= target)
        .sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!next) break;
      next.cancelled = true;
      this.current = next.at;
      next.fn();
    }
    this.current = target;
  }
}

interface MockRoomControls {
  room: CueRoom;
  setAgentState: (state: string) => void;
  setUserSpeaking: (speaking: boolean) => void;
}

function createMockRoom(): MockRoomControls {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const agent = {
    identity: 'agent-ferni',
    isAgent: true,
    attributes: { 'lk.agent.state': 'listening' } as Record<string, string>,
  };
  const localParticipant = {
    identity: 'caller-1',
    isSpeaking: false,
    publishData: vi.fn(async () => undefined),
  };
  const room: CueRoom = {
    localParticipant,
    remoteParticipants: new Map([[agent.identity, agent]]),
    on(event: string, cb: (...args: unknown[]) => void) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(cb);
    },
    off(event: string, cb: (...args: unknown[]) => void) {
      listeners.get(event)?.delete(cb);
    },
  };
  const emit = (event: string, ...args: unknown[]): void => {
    for (const cb of listeners.get(event) ?? []) cb(...args);
  };
  return {
    room,
    setAgentState(state: string) {
      agent.attributes['lk.agent.state'] = state;
      emit('participantAttributesChanged', { 'lk.agent.state': state }, agent);
    },
    setUserSpeaking(speaking: boolean) {
      localParticipant.isSpeaking = speaking;
      emit('activeSpeakersChanged', speaking ? [localParticipant] : []);
    },
  };
}

function createRecordingAdapters(failingChannel?: ChannelId): {
  adapters: Readonly<Record<ChannelId, ChannelAdapter>>;
  writes: Array<{ channel: ChannelId; command: ChannelCommand }>;
} {
  const writes: Array<{ channel: ChannelId; command: ChannelCommand }> = [];
  const ids: ChannelId[] = ['face', 'body', 'glow', 'colour', 'caption', 'sound', 'haptic'];
  const adapters = {} as Record<ChannelId, ChannelAdapter>;
  for (const id of ids) {
    adapters[id] = {
      id,
      mount: () => true,
      play(command: ChannelCommand) {
        if (failingChannel === id) throw new Error(`${id} adapter failed`);
        writes.push({ channel: id, command });
        return Promise.resolve();
      },
      settle() {
        // no-op
      },
    };
  }
  return { adapters, writes };
}

function createWindowBus() {
  const listeners = new Map<string, Set<(event: Event) => void>>();
  const target = {
    dispatchEvent(event: Event) {
      for (const fn of listeners.get(event.type) ?? []) fn(event);
      return true;
    },
    addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
      const fn = typeof listener === 'function' ? listener : (e: Event) => listener.handleEvent(e);
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
      if (typeof listener === 'function') listeners.get(type)?.delete(listener);
    },
  } as unknown as EventTarget;
  return target;
}

describe('createCallOrchestrator', () => {
  it('drives a single-writer call lifecycle and latches arrival once per attempt', () => {
    const clock = new FakeClock();
    const { adapters, writes } = createRecordingAdapters();
    const domEvents: string[] = [];
    const winBus = createWindowBus();
    const mockRoom = createMockRoom();

    const orchestrator = createCallOrchestrator({
      clock,
      adapters,
      dispatchDomEvent: (name) => domEvents.push(name),
      windowTarget: winBus,
      getConfig: () => ({ slowMs: 3_000, verySlowMs: 8_000, reconnectPromptOn: false }),
    });

    orchestrator.onCallTap('ferni');
    expect(orchestrator.getContext().state).toBe('connecting');

    // Slow connecting timer escalates automatically.
    clock.advance(3_000);
    expect(orchestrator.getContext().state).toBe('connecting_slow');
    expect(orchestrator.getContext().slowStage).toBe(1);

    // Agent joins: arrival sequence plays, ferni:connected fires once.
    expect(orchestrator.onAgentConnected('ferni', mockRoom.room)).toBe(true);
    expect(orchestrator.getContext().state).toBe('arrival');
    expect(orchestrator.getContext().arrived).toBe(true);
    expect(domEvents.filter((e) => e === 'ferni:connected')).toHaveLength(1);

    // A second participant join is dropped as late:agent_connected and never replays arrival.
    const writesBeforeDuplicate = writes.length;
    expect(orchestrator.onAgentConnected('ferni', mockRoom.room)).toBe(true);
    expect(domEvents.filter((e) => e === 'ferni:connected')).toHaveLength(1);
    expect(writes.length).toBe(writesBeforeDuplicate);

    // Arrival timer completes into listening.
    clock.advance(ARRIVAL_MS);
    expect(orchestrator.getContext().state).toBe('listening');

    // LiveKit speaker signals drive thinking / speaking / user barge-in.
    mockRoom.setAgentState('thinking');
    expect(orchestrator.getContext().state).toBe('thinking');

    mockRoom.setAgentState('speaking');
    expect(orchestrator.getContext().state).toBe('speaking');

    mockRoom.setUserSpeaking(true);
    expect(orchestrator.getContext().state).toBe('user_speaking');
    mockRoom.setUserSpeaking(false);
    mockRoom.setAgentState('listening');
    expect(orchestrator.getContext().state).toBe('listening');

    // Hang up transitions cleanly to ending -> ended and emits ferni:disconnected once.
    orchestrator.onHangUp();
    expect(orchestrator.getContext().state).toBe('ending');
    orchestrator.onConnectionState('disconnected');
    expect(orchestrator.getContext().state).toBe('ended');
    expect(domEvents.filter((e) => e === 'ferni:disconnected')).toHaveLength(1);

    // Late agent_disconnected after ended is suppressed as already ended.
    expect(orchestrator.onAgentDisconnected()).toBe(true);
    expect(domEvents.filter((e) => e === 'ferni:disconnected')).toHaveLength(1);

    orchestrator.dispose();
  });

  it('keeps arrival latched across mid-call reconnects without re-emitting ferni:connected', () => {
    const clock = new FakeClock();
    const { adapters } = createRecordingAdapters();
    const domEvents: string[] = [];
    const winBus = createWindowBus();

    const orchestrator = createCallOrchestrator({
      clock,
      adapters,
      dispatchDomEvent: (name) => domEvents.push(name),
      windowTarget: winBus,
      getConfig: () => ({ slowMs: 3_000, verySlowMs: 8_000, reconnectPromptOn: false }),
    });

    orchestrator.onCallTap('ferni');
    orchestrator.onAgentConnected('ferni', null);
    clock.advance(ARRIVAL_MS);
    expect(orchestrator.getContext().state).toBe('listening');

    orchestrator.onConnectionState('reconnecting');
    expect(orchestrator.getContext().link).toBe('reconnecting');

    orchestrator.onConnectionState('connected');
    expect(orchestrator.getContext().link).toBe('ok');
    expect(orchestrator.getContext().state).toBe('listening');
    expect(domEvents.filter((e) => e === 'ferni:connected')).toHaveLength(1);

    orchestrator.dispose();
  });

  it('handles handoff phases, rollback, and safety timeout', () => {
    const clock = new FakeClock();
    const { adapters } = createRecordingAdapters();
    const domEvents: string[] = [];
    const winBus = createWindowBus();

    const orchestrator = createCallOrchestrator({
      clock,
      adapters,
      dispatchDomEvent: (name) => domEvents.push(name),
      windowTarget: winBus,
      getConfig: () => ({ slowMs: 3_000, verySlowMs: 8_000, reconnectPromptOn: false }),
    });

    orchestrator.onCallTap('ferni');
    orchestrator.onAgentConnected('ferni', null);
    clock.advance(ARRIVAL_MS);

    // Full handoff path: start -> soft_open -> complete
    orchestrator.onHandoffStart('maya', 'ferni');
    expect(orchestrator.getContext().state).toBe('handoff_out');
    orchestrator.onHandoffSoftOpen('maya', 'ferni');
    expect(orchestrator.getContext().state).toBe('handoff_in');
    orchestrator.onHandoffComplete('maya');
    expect(orchestrator.getContext().state).toBe('listening');
    expect(orchestrator.getContext().persona).toBe('maya');

    // Handoff failure rolls back persona
    orchestrator.onHandoffStart('peter', 'maya');
    expect(orchestrator.getContext().state).toBe('handoff_out');
    orchestrator.onHandoffFailed('maya');
    expect(orchestrator.getContext().state).toBe('listening');
    expect(orchestrator.getContext().persona).toBe('maya');

    // Handoff timeout recovers back to listening
    orchestrator.onHandoffStart('alex', 'maya');
    expect(orchestrator.getContext().state).toBe('handoff_out');
    clock.advance(20_000);
    expect(orchestrator.getContext().state).toBe('listening');
    expect(orchestrator.getContext().persona).toBe('maya');

    orchestrator.dispose();
  });

  it('handles planned conversation_end and conversation_continue while ignoring unplanned ends', () => {
    const clock = new FakeClock();
    const { adapters } = createRecordingAdapters();
    const domEvents: string[] = [];
    const winBus = createWindowBus();

    const orchestrator = createCallOrchestrator({
      clock,
      adapters,
      dispatchDomEvent: (name) => domEvents.push(name),
      windowTarget: winBus,
      getConfig: () => ({ slowMs: 3_000, verySlowMs: 8_000, reconnectPromptOn: false }),
    });

    orchestrator.onCallTap('ferni');
    orchestrator.onAgentConnected('ferni', null);
    clock.advance(ARRIVAL_MS);

    // Unplanned conversation_end (e.g. idle_timeout) is dropped
    orchestrator.onDataMessage({ type: 'conversation_end', reason: 'idle_timeout' });
    expect(orchestrator.getContext().state).toBe('listening');

    // Planned conversation_end transitions to ending
    orchestrator.onDataMessage({ type: 'conversation_end', reason: 'goodbye_complete' });
    expect(orchestrator.getContext().state).toBe('ending');

    // Continue event returns to listening
    winBus.dispatchEvent(
      new CustomEvent(CONVERSATION_CONTINUE_EVENT, { detail: { reason: 'caller_spoke' } })
    );
    expect(orchestrator.getContext().state).toBe('listening');

    orchestrator.dispose();
  });

  it('tracks mood signals from data messages and falls back safely after repeated adapter errors', () => {
    const clock = new FakeClock();
    const { adapters } = createRecordingAdapters('face');
    const domEvents: string[] = [];
    const winBus = createWindowBus();
    const mockRoom = createMockRoom();

    const orchestrator = createCallOrchestrator({
      clock,
      adapters,
      dispatchDomEvent: (name) => domEvents.push(name),
      windowTarget: winBus,
      getConfig: () => ({ slowMs: 3_000, verySlowMs: 8_000, reconnectPromptOn: false }),
    });

    // Trigger >= 3 face adapter failures across call states -> conductor falls back
    orchestrator.onCallTap('ferni');
    clock.advance(500);
    orchestrator.onAgentConnected('ferni', mockRoom.room);
    clock.advance(ARRIVAL_MS);
    mockRoom.setAgentState('thinking');
    clock.advance(100);
    mockRoom.setUserSpeaking(true);
    clock.advance(100);
    mockRoom.setUserSpeaking(false);
    mockRoom.setAgentState('thinking');
    clock.advance(100);

    expect(orchestrator.isActive()).toBe(false);
    // While fallen back, onAgentDisconnected returns false so app.ts can run its legacy fallback
    expect(orchestrator.onAgentDisconnected()).toBe(false);

    // Mood updates still track cleanly in call-machine context
    orchestrator.onDataMessage({
      type: 'humanization_signal',
      signalType: 'concern_detected',
      concernLevel: 'high',
    });
    expect(orchestrator.getContext().mood).toBe('upset');

    orchestrator.onDataMessage({ type: 'crisis_detected' });
    expect(orchestrator.getContext().mood).toBe('crisis');

    // A fresh call attempt re-enables the conductor
    orchestrator.onHangUp();
    orchestrator.onConnectionState('disconnected');
    orchestrator.onCallTap('ferni');
    expect(orchestrator.isActive()).toBe(true);

    orchestrator.dispose();
  });

  it('is wired into apps/web/src/app.ts as the call orchestrator', () => {
    const appSource = readFileSync(resolve(ROOT, 'src/app.ts'), 'utf8');
    expect(appSource).toContain("from './app/call/call-orchestrator.js'");
    expect(appSource).toContain('createCallOrchestrator()');
    expect(appSource).toContain('this.callOrchestrator.onCallTap(');
    expect(appSource).toContain('this.callOrchestrator.onAgentConnected(');
    expect(appSource).toContain('this.callOrchestrator.onAgentDisconnected()');
    expect(appSource).toContain('this.callOrchestrator.onDataMessage(');
    expect(appSource).toContain('this.callOrchestrator.onHandoffStart(');
    expect(appSource).toContain('this.callOrchestrator.onHangUp()');
    expect(appSource).toContain('this.callOrchestrator.dispose()');
  });
});
