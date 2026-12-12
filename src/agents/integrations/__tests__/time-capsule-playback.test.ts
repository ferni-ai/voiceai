import { afterEach, describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => [] as Array<{ level: string; args: unknown[] }>);

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => ({
    debug: (...args: unknown[]) => logCalls.push({ level: 'debug', args }),
    info: (...args: unknown[]) => logCalls.push({ level: 'info', args }),
    warn: (...args: unknown[]) => logCalls.push({ level: 'warn', args }),
    error: (...args: unknown[]) => logCalls.push({ level: 'error', args }),
  }),
}));

import type { FutureLetter } from '../../../tools/domains/engagement/future-letters.js';
import type { PlayfulGateSnapshot } from '../quirk-gate.js';
import {
  CAPSULE_PLAYBACK_VOLUME,
  findDueAudioCapsule,
  findOfferableTimeCapsule,
  MINI_TOAST_MAX_SEC,
  MINI_TOAST_MUSIC_SWELL_SEC,
  playDueTimeCapsule,
  selectCelebratoryMiniToast,
  selectWeeklyMicroRitual,
  timeCapsulePlaybackEnabled,
  type AudioCapsulePort,
  type CapsuleTrack,
} from '../time-capsule-playback.js';

const ENV_ON = { PERSONA_SIGNATURE_QUIRKS: 'on' } as const;
const ENV_OFF = { PERSONA_SIGNATURE_QUIRKS: 'off' } as const;

const OPEN_SOLO: PlayfulGateSnapshot = {
  state: 'none',
  suppressPlayfulSounds: false,
  suppressCelebrations: false,
  heavyCallSticky: false,
  sessionPlayfulness: 'subtle',
  audienceScope: 'solo_verified_owner',
};

const CAPSULE_OWNER_ID = 'owner-capsule-test-1';
const CAPSULE_LETTER_BODY = 'personal note about my salary and doctor visit';

function makeLetter(overrides: Partial<FutureLetter> = {}): FutureLetter {
  return {
    id: 'letter-1',
    body: CAPSULE_LETTER_BODY,
    writtenAt: '2026-04-01T15:00:00.000Z',
    deliverAt: '2026-10-01T15:00:00.000Z',
    audioCapsuleRef: {
      capsuleId: 'cap-6m-01',
      durationSec: 30,
      codec: 'pcm_s16le_24k',
      recordedAt: '2026-04-01T15:00:00.000Z',
    },
    ...overrides,
  };
}

function makePort(
  letters: readonly FutureLetter[],
  pcm: ArrayBuffer | null = new Int16Array(4800).fill(500).buffer
): AudioCapsulePort & { delivered: string[]; listCalls: number; fetchCalls: number } {
  const delivered: string[] = [];
  const port = {
    delivered,
    listCalls: 0,
    fetchCalls: 0,
    listSealed: async () => {
      port.listCalls += 1;
      return letters;
    },
    fetchCapsulePcm: async () => {
      port.fetchCalls += 1;
      return pcm;
    },
    markDelivered: async (_uid: string, id: string) => {
      delivered.push(id);
    },
  };
  return port;
}

function makeTrack(canPlay = true): CapsuleTrack & {
  played: Array<{ volume: number; label: string; bytes: number }>;
} {
  const played: Array<{ volume: number; label: string; bytes: number }> = [];
  return {
    played,
    play: (pcm, volume, label) => {
      if (!canPlay) return false;
      played.push({ volume, label, bytes: pcm.byteLength });
      return true;
    },
    stop: () => {},
  };
}

afterEach(() => {
  logCalls.length = 0;
});

describe('time-capsule-playback: Flag-Off Parity', () => {
  it('stays completely inert when PERSONA_SIGNATURE_QUIRKS is off or unset', async () => {
    expect(timeCapsulePlaybackEnabled({})).toBe(false);
    expect(timeCapsulePlaybackEnabled(ENV_OFF)).toBe(false);
    expect(timeCapsulePlaybackEnabled(ENV_ON)).toBe(true);

    const port = makePort([makeLetter()]);
    const track = makeTrack();
    const now = new Date('2026-10-05T15:00:00.000Z');

    const offer = await findOfferableTimeCapsule(port, {
      userId: CAPSULE_OWNER_ID,
      snapshot: OPEN_SOLO,
      now,
      env: ENV_OFF,
    });
    expect(offer).toEqual({ eligible: false, reason: 'disabled', capsule: null });

    const played = await playDueTimeCapsule(port, track, {
      userId: CAPSULE_OWNER_ID,
      snapshot: OPEN_SOLO,
      callerConfirmed: true,
      now,
      env: ENV_OFF,
    });
    expect(played).toEqual({ played: false, reason: 'disabled', capsule: null });
    expect(port.listCalls).toBe(0);
    expect(port.fetchCalls).toBe(0);
    expect(track.played).toHaveLength(0);
    expect(logCalls).toHaveLength(0);

    expect(
      selectCelebratoryMiniToast({ snapshot: OPEN_SOLO, earnedWin: true, env: ENV_OFF }).reason
    ).toBe('disabled');
    expect(
      selectWeeklyMicroRitual({
        snapshot: OPEN_SOLO,
        optedIn: true,
        now: new Date('2026-10-02T21:00:00.000Z'),
        timeZone: 'America/New_York',
        env: ENV_OFF,
      }).reason
    ).toBe('disabled');
  });
});

describe('time-capsule-playback: Maturity & Consent-Asked Playback', () => {
  it('enforces >=30d maturity, classifies 6-month capsules, and ignores immature or text-only letters', () => {
    const now = new Date('2026-10-10T15:00:00.000Z');
    const immature = makeLetter({
      id: 'too-young',
      writtenAt: '2026-09-20T15:00:00.000Z',
      deliverAt: '2026-10-05T15:00:00.000Z', // 15 days < 30 days
    });
    const textOnly = makeLetter({ id: 'text-only', audioCapsuleRef: undefined });
    const notYetDue = makeLetter({ id: 'future', deliverAt: '2026-11-01T15:00:00.000Z' });
    expect(findDueAudioCapsule([immature, textOnly, notYetDue], now)).toBeNull();

    const thirtyDay = makeLetter({
      id: 'cap-30d',
      writtenAt: '2026-09-01T15:00:00.000Z',
      deliverAt: '2026-10-02T15:00:00.000Z', // 31 days
      audioCapsuleRef: {
        capsuleId: 'c30',
        durationSec: 42,
        codec: 'pcm_s16le_24k',
        recordedAt: '2026-09-01T15:00:00.000Z',
      },
    });
    const thirtyHit = findDueAudioCapsule([thirtyDay], now, 'UTC');
    expect(thirtyHit?.maturityTier).toBe('thirty_day');
    expect(thirtyHit?.consentPrompt).toContain('42-second voice note');
    expect(thirtyHit?.consentPrompt).toContain('September 1, 2026');

    const sixMonth = makeLetter(); // 183 days
    const sixHit = findDueAudioCapsule([thirtyDay, sixMonth], now, 'UTC');
    // Oldest deliverAt wins (2026-10-01 < 2026-10-02).
    expect(sixHit?.letterId).toBe('letter-1');
    expect(sixHit?.maturityTier).toBe('six_month');
    expect(sixHit?.consentPrompt).toBe(
      'Six-months-ago you left a thirty-second voice note for today—want to hear it?'
    );
  });

  it('requires explicit caller confirmation and plays on DirectClipTrack with zero PII logged', async () => {
    const port = makePort([makeLetter()]);
    const track = makeTrack();
    const now = new Date('2026-10-05T15:00:00.000Z');

    // Without explicit consent -> blocked before fetching PCM or touching track.
    const unconfirmed = await playDueTimeCapsule(port, track, {
      userId: CAPSULE_OWNER_ID,
      snapshot: OPEN_SOLO,
      callerConfirmed: false,
      now,
      env: ENV_ON,
    });
    expect(unconfirmed).toEqual({ played: false, reason: 'consent_required', capsule: null });
    expect(port.fetchCalls).toBe(0);
    expect(track.played).toHaveLength(0);

    // With explicit consent -> plays on DirectClipTrack and marks delivered.
    const confirmed = await playDueTimeCapsule(port, track, {
      userId: CAPSULE_OWNER_ID,
      snapshot: OPEN_SOLO,
      callerConfirmed: true,
      now,
      env: ENV_ON,
    });
    expect(confirmed.played).toBe(true);
    expect(confirmed.reason).toBe('ok');
    expect(track.played).toEqual([
      { volume: CAPSULE_PLAYBACK_VOLUME, label: 'time-capsule:cap-6m-01', bytes: 9600 },
    ]);
    expect(port.delivered).toEqual(['letter-1']);

    // Zero-PII logger proof: neither userId nor letter body appears in logs.
    const serialized = JSON.stringify(logCalls);
    expect(serialized).not.toContain(CAPSULE_OWNER_ID);
    expect(serialized).not.toContain(CAPSULE_LETTER_BODY);
  });

  it('offers matured capsules only to verified solo owner and fails closed at both offer and playback time', async () => {
    const now = new Date('2026-10-05T15:00:00.000Z');
    const happyPort = makePort([makeLetter()]);
    const offered = await findOfferableTimeCapsule(happyPort, {
      userId: CAPSULE_OWNER_ID,
      snapshot: OPEN_SOLO,
      now,
      env: ENV_ON,
    });
    expect(offered.eligible).toBe(true);
    expect(offered.reason).toBe('ok');
    expect(offered.capsule?.letterId).toBe('letter-1');
    expect(offered.capsule?.consentPrompt).toContain('Six-months-ago you');
    expect(happyPort.fetchCalls).toBe(0);
    expect(happyPort.delivered).toEqual([]);

    const blocked: ReadonlyArray<PlayfulGateSnapshot | null | undefined> = [
      undefined,
      null,
      { ...OPEN_SOLO, audienceScope: 'multi_speaker' },
      { ...OPEN_SOLO, audienceScope: 'guest_present' },
      { ...OPEN_SOLO, audienceScope: 'unknown' },
      { ...OPEN_SOLO, audienceScope: undefined },
      { ...OPEN_SOLO, state: 'watch' },
      { ...OPEN_SOLO, state: 'elevated' },
      { ...OPEN_SOLO, state: 'acute' },
      { ...OPEN_SOLO, state: 'post_crisis_deescalation' },
      { ...OPEN_SOLO, suppressCelebrations: true },
      { ...OPEN_SOLO, suppressPlayfulSounds: true },
      { ...OPEN_SOLO, heavyCallSticky: true },
      { ...OPEN_SOLO, sessionPlayfulness: 'quiet' },
    ];

    await Promise.all(
      blocked.map(async (snapshot) => {
        const offerPort = makePort([makeLetter()]);
        const offerRes = await findOfferableTimeCapsule(offerPort, {
          userId: CAPSULE_OWNER_ID,
          snapshot,
          now,
          env: ENV_ON,
        });
        expect(offerRes).toEqual({ eligible: false, reason: 'gate_blocked', capsule: null });
        expect(offerPort.listCalls).toBe(0);

        const playPort = makePort([makeLetter()]);
        const track = makeTrack();
        const playRes = await playDueTimeCapsule(playPort, track, {
          userId: CAPSULE_OWNER_ID,
          snapshot,
          callerConfirmed: true,
          now,
          env: ENV_ON,
        });
        expect(playRes).toEqual({ played: false, reason: 'gate_blocked', capsule: null });
        expect(playPort.listCalls).toBe(0);
        expect(track.played).toHaveLength(0);
      })
    );
  });

  it('handles unavailable audio and busy DirectClipTrack cleanly without marking delivered', async () => {
    const now = new Date('2026-10-05T15:00:00.000Z');
    const missingPcmPort = makePort([makeLetter()], null);
    const missingRes = await playDueTimeCapsule(missingPcmPort, makeTrack(), {
      userId: CAPSULE_OWNER_ID,
      snapshot: OPEN_SOLO,
      callerConfirmed: true,
      now,
      env: ENV_ON,
    });
    expect(missingRes.played).toBe(false);
    expect(missingRes.reason).toBe('audio_unavailable');
    expect(missingPcmPort.delivered).toEqual([]);

    const busyPort = makePort([makeLetter()]);
    const busyRes = await playDueTimeCapsule(busyPort, makeTrack(false), {
      userId: CAPSULE_OWNER_ID,
      snapshot: OPEN_SOLO,
      callerConfirmed: true,
      now,
      env: ENV_ON,
    });
    expect(busyRes.played).toBe(false);
    expect(busyRes.reason).toBe('track_busy');
    expect(busyPort.delivered).toEqual([]);
  });
});

describe('time-capsule-playback: 20s Mini-Toast & Friday/Sunday Micro-Rituals', () => {
  it('selects 20s mini-toast only for earned wins, max 1/call, and fails closed on gate/suppression', () => {
    const toast = (o: Parameters<typeof selectCelebratoryMiniToast>[0]) =>
      selectCelebratoryMiniToast({ env: ENV_ON, ...o });

    expect(toast({ snapshot: OPEN_SOLO, earnedWin: false }).reason).toBe('not_earned');
    expect(toast({ snapshot: OPEN_SOLO, earnedWin: true, toastsThisCall: 1 }).reason).toBe(
      'call_cap'
    );
    expect(
      toast({ snapshot: { ...OPEN_SOLO, suppressCelebrations: true }, earnedWin: true }).reason
    ).toBe('gate_blocked');
    expect(
      toast({ snapshot: { ...OPEN_SOLO, audienceScope: 'guest_present' }, earnedWin: true }).reason
    ).toBe('gate_blocked');

    const ferniToast = toast({ snapshot: OPEN_SOLO, earnedWin: true, activePersonaId: 'ferni' });
    expect(ferniToast).toMatchObject({
      eligible: true,
      maxDurationSec: MINI_TOAST_MAX_SEC,
      musicSwellSec: MINI_TOAST_MUSIC_SWELL_SEC,
      hapticCue: 'earnedWinPop',
      speakerPersonaId: 'ferni',
    });
    expect(
      toast({ snapshot: OPEN_SOLO, earnedWin: true, activePersonaId: 'jordan-taylor' })
        .speakerPersonaId
    ).toBe('jordan-taylor');
  });

  it('selects opt-in Friday Drop the Backpack and Sunday 4-Min Reset strictly inside local windows', () => {
    const fridayAfternoon = new Date('2026-10-02T21:30:00.000Z'); // Fri 17:30 EDT
    const sundayEvening = new Date('2026-10-04T23:00:00.000Z'); // Sun 19:00 EDT
    const mondayMorning = new Date('2026-10-05T15:00:00.000Z'); // Mon 11:00 EDT
    const ritual = (o: Parameters<typeof selectWeeklyMicroRitual>[0]) =>
      selectWeeklyMicroRitual({ timeZone: 'America/New_York', env: ENV_ON, ...o });

    expect(ritual({ snapshot: OPEN_SOLO, optedIn: false, now: fridayAfternoon }).reason).toBe(
      'not_opted_in'
    );
    expect(ritual({ snapshot: OPEN_SOLO, optedIn: true, now: fridayAfternoon })).toMatchObject({
      eligible: true,
      ritual: 'friday_drop_the_backpack',
      targetDurationSec: 90,
    });
    expect(ritual({ snapshot: OPEN_SOLO, optedIn: true, now: sundayEvening })).toMatchObject({
      eligible: true,
      ritual: 'sunday_four_min_reset',
      targetDurationSec: 240,
    });
    expect(ritual({ snapshot: OPEN_SOLO, optedIn: true, now: mondayMorning }).reason).toBe(
      'outside_window'
    );
    expect(
      ritual({ snapshot: { ...OPEN_SOLO, state: 'watch' }, optedIn: true, now: fridayAfternoon })
        .reason
    ).toBe('gate_blocked');
  });
});
