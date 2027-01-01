/**
 * Voice samples checked for TWIN_CONSENT_SPEAKER_MATCH: decoded by the real ffmpeg
 * (skipped where it isn't installed; the UI server image installs it), printed window by
 * window by the speaker model, which is stubbed here to see the samples it is handed, and
 * kept only as the WAV of the audio that was checked.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { extractSpeakerEmbedding } = vi.hoisted(() => ({ extractSpeakerEmbedding: vi.fn() }));
vi.mock('../../voice-memory-enhanced.js', () => ({ extractSpeakerEmbedding }));

const { checkedSample } = await import('../checked-sample.js');

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const BIG = { maxBuffer: 128 * 1024 * 1024 };

/** Runs ffmpeg with lavfi `inputs`, then `out`, and gives its stdout. */
function ffmpeg(inputs: string[], out: string[]): Buffer {
  const args = ['-loglevel', 'error'];
  for (const input of inputs) args.push('-f', 'lavfi', '-i', input);
  return execFileSync('ffmpeg', [...args, ...out, 'pipe:1'], BIG);
}

/** `seconds` of a 440 Hz tone (or silence) at 48 kHz stereo, as a WAV. */
function tone(seconds: number, level: 'loud' | 'quiet' | 'silent' = 'loud'): Buffer {
  const sine = `sine=frequency=440:sample_rate=48000:duration=${seconds}`;
  const source =
    level === 'silent'
      ? `anullsrc=r=48000:cl=stereo:d=${seconds}`
      : level === 'quiet'
        ? `${sine},volume=0.05` // about -47 dBFS: a voice far from the microphone
        : sine;
  return ffmpeg([source], ['-ac', '2', '-f', 'wav']);
}

/** The 16-bit samples of a WAV from checkedSample (44-byte header, mono). */
function wavSamples(wav: Buffer): Int16Array {
  const data = wav.subarray(44);
  return new Int16Array(new Uint8Array(data).buffer, 0, data.length / 2);
}

const peak = (samples: Int16Array): number => samples.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

/** Power of `samples` (48 kHz) at `hz`, by the Goertzel filter. */
function power(samples: Int16Array, hz: number): number {
  const k = 2 * Math.cos((2 * Math.PI * hz) / 48_000);
  let [s1, s2] = [0, 0];
  for (const x of samples) [s1, s2] = [x + k * s1 - s2, s1];
  return s1 * s1 + s2 * s2 - k * s1 * s2;
}

const lengths = (): number[] =>
  extractSpeakerEmbedding.mock.calls.map((call) => (call[0] as Float32Array).length);

beforeEach(() => {
  extractSpeakerEmbedding.mockReset();
  extractSpeakerEmbedding.mockResolvedValue({
    vector: new Float32Array([0.6, 0.8]),
    method: 'neural',
    confidence: 0.95,
    timestamp: new Date(),
  });
});

describe.skipIf(!hasFfmpeg)('checkedSample', () => {
  it('prints every 10-second window, so no part of the sample goes unchecked', async () => {
    const checked = await checkedSample(tone(25));
    expect(checked?.prints).toHaveLength(3);
    expect(lengths()).toEqual([160_000, 160_000, 80_000]);
  });

  it('keeps the checked audio as a 48 kHz mono WAV of the same length', async () => {
    const wav = (await checkedSample(tone(12)))?.wav;
    expect(wav?.subarray(0, 4).toString()).toBe('RIFF');
    expect(wav?.readUInt16LE(22)).toBe(1); // mono
    expect(wav?.readUInt32LE(24)).toBe(48_000);
    expect(wavSamples(wav as Buffer).length).toBe(48_000 * 12);
  });

  it('folds a tail too short to print into the window before it', async () => {
    await checkedSample(tone(21));
    expect(lengths()).toEqual([160_000, 176_000]);
  });

  it('gives nothing for a silent sample or one longer than 3 minutes', async () => {
    await expect(checkedSample(tone(12, 'silent'))).resolves.toBeNull();
    await expect(checkedSample(tone(185))).resolves.toBeNull();
    expect(extractSpeakerEmbedding).not.toHaveBeenCalled();
  });

  it('checks a quiet voice too, and keeps it', async () => {
    const checked = await checkedSample(tone(15, 'quiet'));
    expect(checked?.prints).toHaveLength(2);
    expect(peak(wavSamples(checked?.wav as Buffer))).toBeGreaterThan(150); // 1/8 scale × 0.05
  });

  it('zeroes a window too quiet to check, so it cannot be turned back up', async () => {
    // 10 s of voice, then 10 s at about -66 dBFS: below the check, but audible amplified
    const whisper = 'sine=frequency=440:sample_rate=48000:duration=10,volume=0.004';
    const loud = 'sine=frequency=440:sample_rate=48000:duration=10';
    const audio = ffmpeg([loud, whisper], ['-filter_complex', 'concat=n=2:v=0:a=1', '-f', 'wav']);
    const checked = await checkedSample(audio);
    expect(checked?.prints).toHaveLength(1);
    const samples = wavSamples(checked?.wav as Buffer);
    expect(peak(samples.subarray(0, 48_000 * 10))).toBeGreaterThan(3000);
    expect(peak(samples.subarray(48_000 * 10))).toBe(0);
  });

  it('keeps the mono mix it checked, so a voice cancelled out of the mix is not cloned', async () => {
    // One channel the inverse of the other: silent as mono, a voice in each ear as stereo
    const sine = 'sine=frequency=440:sample_rate=48000:duration=12';
    const cancel = ffmpeg(
      [sine],
      ['-filter_complex', 'asplit[a][b];[b]volume=-1[c];[a][c]amerge=inputs=2', '-f', 'wav']
    );
    await expect(checkedSample(cancel)).resolves.toBeNull();
    expect(extractSpeakerEmbedding).not.toHaveBeenCalled();
  });

  it('keeps only the mono mix it checked, never a second voice hidden across the channels', async () => {
    // Left = A + B, right = A - B: the mix is A alone, each ear also holds B
    const a = 'sine=frequency=440:sample_rate=48000:duration=12';
    const b = 'sine=frequency=1000:sample_rate=48000:duration=12';
    const graph = '[1]asplit[b1][b2];[b2]volume=-1[nb];[0]asplit[a1][a2];';
    const mix =
      '[a1][b1]amix=inputs=2:normalize=0[l];[a2][nb]amix=inputs=2:normalize=0[r];[l][r]amerge=inputs=2';
    const hidden = ffmpeg([a, b], ['-filter_complex', graph + mix, '-f', 'wav']);
    const samples = wavSamples((await checkedSample(hidden))?.wav as Buffer);
    expect(power(samples, 440)).toBeGreaterThan(1000 * power(samples, 1000));
  });

  it('keeps only the checked span of a file with a gap in its timestamps', async () => {
    // 12 s of voice, then a second voice stamped 300 s in: past the decode cap
    const first = 'sine=frequency=440:sample_rate=48000:duration=12';
    const late = 'sine=frequency=880:sample_rate=48000:duration=12';
    const gapped = ffmpeg(
      [first, late],
      [
        ...['-filter_complex', '[1]asetpts=PTS+300/TB[l];[0][l]concat=n=2:v=0:a=1'],
        ...['-c:a', 'pcm_s16le', '-f', 'matroska'],
      ]
    );
    const checked = await checkedSample(gapped);
    const kept = wavSamples(checked?.wav as Buffer).length;
    // Whatever the decoder made of the gap, the kept audio is exactly what was printed
    expect(kept).toBeLessThanOrEqual(48_000 * 181);
    expect(lengths().reduce((a, b) => a + b, 0)).toBe(Math.floor(kept / 3));
  });

  it('gives nothing for a file with a second audio track, which would be cloned unchecked', async () => {
    const twoTracks = ffmpeg(
      ['sine=frequency=440:duration=12', 'sine=frequency=880:duration=12'],
      ['-map', '0', '-map', '1', '-c:a', 'pcm_s16le', '-f', 'matroska']
    );
    await expect(checkedSample(twoTracks)).resolves.toBeNull();
    expect(extractSpeakerEmbedding).not.toHaveBeenCalled();
  });

  it('gives nothing when any window cannot be embedded', async () => {
    extractSpeakerEmbedding.mockResolvedValueOnce({
      vector: new Float32Array([0.6, 0.8]),
      method: 'neural',
      confidence: 0.95,
      timestamp: new Date(),
    });
    extractSpeakerEmbedding.mockResolvedValueOnce(null);
    await expect(checkedSample(tone(25))).resolves.toBeNull();
  });
});
