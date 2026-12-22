import { describe, expect, it, vi } from 'vitest';
import { prewarmRustOnnxModels } from '../../gce/rust-onnx-warmup.js';
import { buildBeyondFrontierHumanCue } from '../beyond-frontier-human-behaviors.js';
import { BreathValleyBackchannelArbiter } from '../breath-valley-backchannel.js';
import {
  applyLivingOutputOverlaysInPlace,
  clearLivingDspState,
  updateSessionProsodyServo,
} from '../duplex-living-dsp.js';
import { PersonaAcousticFilter, evaluateAcousticReflex } from '../persona-acoustic-signature.js';

function rmsDb(pcm: Int16Array): number {
  let sumSq = 0;
  for (let i = 0; i < pcm.length; i++) {
    const s = (pcm[i] ?? 0) / 32768;
    sumSq += s * s;
  }
  return 20 * Math.log10(Math.sqrt(sumSq / pcm.length) + 1e-6);
}

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  return num / Math.sqrt(dx * dy);
}

describe('Frontier v46 — Worker ONNX Prewarm, Sub-200ms Breath-Valley BC, Loudness Servo & Persona Uniqueness', () => {
  it('pre-warms all 3 Rust ONNX sessions at worker startup and fails open when unset', () => {
    expect(prewarmRustOnnxModels(undefined, {}).warmed).toEqual([]);

    const speakerCtor = vi.fn();
    const vapCtor = vi.fn();
    const eotCtor = vi.fn();
    const summary = prewarmRustOnnxModels(
      undefined,
      {
        SPEAKER_MODEL_PATH: '/models/speaker.onnx',
        VAP_MODEL_PATH: '/models/vap.onnx',
        ACOUSTIC_EOT_MODEL_PATH: '/models/eot.onnx',
      },
      () => ({
        NativeSpeakerVerifier: speakerCtor as never,
        NativeVapEngine: vapCtor as never,
        NativeAcousticEot: eotCtor as never,
      })
    );
    expect(summary.warmed).toEqual(['speaker_verifier', 'vap_engine', 'acoustic_eot']);
    expect(speakerCtor).toHaveBeenCalledWith(2000, 0.62, '/models/speaker.onnx');
    expect(vapCtor).toHaveBeenCalledWith(0.6, 0.38, '/models/vap.onnx');
    expect(eotCtor).toHaveBeenCalledWith(0.58, 0.65, '/models/eot.onnx');
  });

  it('fires breath-valley backchannel at 145 ms (< 200 ms) while aborting on caller resume within 45 ms', () => {
    const arbiter = new BreathValleyBackchannelArbiter('ferni');
    const base = {
      voicedMs: 2200,
      energyTrendDbPerS: -3.5,
      hasTrailingInhale: true,
      isDoubleTalk: false,
    };

    // Arms at 100 ms valley onset, aborts if caller resumes 30 ms later (< 45 ms guard)
    const arm = arbiter.observeFrame({
      report: { ...base, silenceMs: 100 },
      nowMs: 3000,
      agentSpeaking: false,
      vapEndProb: 0.2,
    });
    expect(arm.reason).toBe('armed_in_breath_valley');
    const abort = arbiter.observeFrame({
      report: { ...base, silenceMs: 0 },
      nowMs: 3030,
      agentSpeaking: false,
      vapEndProb: 0.2,
    });
    expect(abort.action).toBe('abort_resumed');

    // Re-arms at 100 ms and fires cleanly at 145 ms (< 200 ms)
    arbiter.observeFrame({
      report: { ...base, silenceMs: 100 },
      nowMs: 4000,
      agentSpeaking: false,
      vapEndProb: 0.2,
    });
    const fire = arbiter.observeFrame({
      report: { ...base, silenceMs: 145 },
      nowMs: 4045,
      agentSpeaking: false,
      vapEndProb: 0.2,
    });
    expect(fire.action).toBe('fire');
    expect(fire.valleyOffsetMs).toBe(145);
  });

  it('converges outbound loudness to track caller loudness positively even with noisy TTS input levels', () => {
    const sid = 'sess-v46-loudness';
    clearLivingDspState(sid);
    // 4 turns spanning quiet (-32 dB) -> conversational (-22 dB) -> loud (-13 dB) with inverted raw TTS amps
    const turns = [
      { callerDb: -32, rawTtsAmp: 6000 },
      { callerDb: -25, rawTtsAmp: 2200 },
      { callerDb: -18, rawTtsAmp: 4500 },
      { callerDb: -13, rawTtsAmp: 1800 },
    ];
    const callerDbs: number[] = [];
    const agentDbs: number[] = [];

    for (const t of turns) {
      for (let k = 0; k < 15; k++) updateSessionProsodyServo(sid, t.callerDb);
      let measured = -60;
      for (let f = 0; f < 25; f++) {
        const pcm = new Int16Array(480);
        for (let i = 0; i < pcm.length; i++) {
          pcm[i] = Math.round(Math.sin((2 * Math.PI * 300 * i) / 24_000) * t.rawTtsAmp);
        }
        applyLivingOutputOverlaysInPlace(pcm, 1, sid);
        measured = rmsDb(pcm);
      }
      callerDbs.push(t.callerDb);
      agentDbs.push(measured);
    }
    clearLivingDspState(sid);
    expect(pearson(callerDbs, agentDbs)).toBeGreaterThan(0.75);
  });

  it('triggers punchy short-turn elasticity on concise vents while keeping opinionated picks on advice requests', () => {
    const vent = buildBeyondFrontierHumanCue({
      sessionId: 'sess-v46-elastic',
      transcript: 'My manager moved the Friday deadline up to tomorrow.',
      mood: 'casual',
      turnIndex: 2,
    });
    expect(vent?.mode).toBe('short_punch');
    expect(vent?.cue).toContain('5-10');

    const advice = buildBeyondFrontierHumanCue({
      sessionId: 'sess-v46-elastic',
      transcript: 'What gift ideas should I get for my sister?',
      mood: 'casual',
      turnIndex: 2,
    });
    expect(advice?.mode).toBe('opinion_pushback');
  });

  it('delivers distinct acoustic signatures, backchannel vocabularies, and reflexes across personas', () => {
    const personas = ['ferni', 'maya-santos', 'alex-chen', 'nayan-patel'] as const;
    const signatures = personas.map((p) => {
      const filter = new PersonaAcousticFilter(p);
      const pcm = new Int16Array(480);
      for (let i = 0; i < pcm.length; i++) {
        pcm[i] = Math.round(
          Math.sin((2 * Math.PI * 220 * i) / 24_000) * 5000 +
            Math.sin((2 * Math.PI * 3200 * i) / 24_000) * 3000
        );
      }
      filter.processInPlace(pcm, 24_000, 1);
      return Math.round(rmsDb(pcm) * 100);
    });
    expect(new Set(signatures).size).toBeGreaterThanOrEqual(3);

    const tokens = personas.map((p) => {
      const a = new BreathValleyBackchannelArbiter(p);
      const report = {
        voicedMs: 2500,
        silenceMs: 110,
        energyTrendDbPerS: -4,
        hasTrailingInhale: true,
        isDoubleTalk: false,
      };
      a.observeFrame({ report, nowMs: 1000, agentSpeaking: false, vapEndProb: 0.1 });
      return a.observeFrame({
        report: { ...report, silenceMs: 160 },
        nowMs: 1050,
        agentSpeaking: false,
        vapEndProb: 0.1,
      }).token;
    });
    expect(tokens.every((t) => typeof t === 'string' && t.length > 0)).toBe(true);
    expect(evaluateAcousticReflex('ferni', 'laughter_burst', 0.85)?.kind).toBe('laughter');
    expect(evaluateAcousticReflex('maya-santos', 'sniffle_or_cry', 0.85)?.kind).toBe('sigh');
  });
});
