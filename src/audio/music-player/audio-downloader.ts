/**
 * Audio download, local file resolution, ffprobe duration detection,
 * ffmpeg DJ fade-out pre-processing, and delayed temp-file cleanup.
 *
 * @module MusicPlayer/AudioDownloader
 */

import { exec } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';
import { createLogger } from '../../utils/safe-logger.js';
import type { DownloadedAudio } from './types.js';

const log = createLogger({ module: 'MusicPlayer' });
const execAsync = promisify(exec);
let ffmpegCheck: Promise<boolean> | null = null;

/** Whether ffmpeg runs here, checked once per process: each spawn blocked a call 100+ ms. */
export async function checkFfmpegAvailability(): Promise<boolean> {
  ffmpegCheck ??= execAsync('ffmpeg -version').then(
    () => true,
    () => {
      log.info('🎧 ffmpeg not available - DJ fade-out will be skipped (audio will end abruptly)');
      return false;
    }
  );
  return ffmpegCheck;
}

function readLocalAudioBuffer(url: string, trackName: string): ArrayBuffer | null {
  const cwd = process.cwd();
  const possiblePaths = [
    `/app${url}`,
    path.join(cwd, url),
    path.join(cwd, 'sounds', path.basename(url)),
    path.join(cwd, 'apps/web/public', url),
    path.join(cwd, 'src', '..', 'apps/web/public', url),
    path.join(cwd, 'dist', url),
    path.join(cwd, 'dist', 'sounds', path.basename(url)),
    path.join(cwd, 'public', url),
    path.join(cwd, 'public', 'sounds', path.basename(url)),
    path.join(cwd, 'apps', 'web', 'public', url),
    url,
  ];

  let localPath: string | null = null;
  for (const candidate of possiblePaths) {
    try {
      if (fs.existsSync(candidate)) {
        localPath = candidate;
        log.debug({ path: candidate, found: true }, '🎵 Found sound file');
        break;
      }
    } catch (checkErr) {
      log.debug({ path: candidate, error: String(checkErr) }, '🎵 Path check failed');
    }
  }

  if (!localPath) {
    log.error(
      { url, cwd, triedPaths: possiblePaths, env: process.env.NODE_ENV, trackName },
      '🎵 Local audio file not found in any location - check file exists and paths are correct'
    );
    return null;
  }

  log.info({ localPath, url, cwd }, '🎵 Found local audio file');
  const fileBuffer = fs.readFileSync(localPath);
  return fileBuffer.buffer.slice(
    fileBuffer.byteOffset,
    fileBuffer.byteOffset + fileBuffer.byteLength
  );
}

async function probeAudioDurationMs(
  rawFilepath: string,
  trackName: string,
  ffmpegAvailable: boolean,
  hintDurationMs?: number
): Promise<number> {
  const DEFAULT_PREVIEW_DURATION_MS = 30000;
  let actualDurationMs = hintDurationMs ?? DEFAULT_PREVIEW_DURATION_MS;
  const durationSource: 'hint' | 'default' = hintDurationMs != null ? 'hint' : 'default';

  if (!ffmpegAvailable) {
    log.debug(
      { durationSource, actualDurationMs, trackName },
      '🎧 ffprobe not available, using fallback duration'
    );
    return actualDurationMs;
  }

  try {
    const probeCmd = `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${rawFilepath}"`;
    const { stdout } = await execAsync(probeCmd);
    const actualDurationSec = parseFloat(stdout.trim());
    if (!isNaN(actualDurationSec) && actualDurationSec > 0) {
      actualDurationMs = actualDurationSec * 1000;
      log.debug(
        { actualDurationMs, actualDurationSec, trackName },
        '🎧 Detected actual audio duration via ffprobe'
      );
    }
  } catch (probeErr) {
    log.warn(
      { error: String(probeErr), hintDurationMs, trackName },
      '🎧 ffprobe duration detection failed, using fallback'
    );
  }
  return actualDurationMs;
}

/** Apply a 5-second DJ-style fade-out via ffmpeg; falls back to inputPath on error. */
async function applyAudioFadeOut(
  inputPath: string,
  actualDurationMs: number,
  ffmpegAvailable: boolean,
  debugMusic: boolean
): Promise<string> {
  if (!ffmpegAvailable) return inputPath;

  try {
    const actualDurationSec = actualDurationMs / 1000;
    const fadeOutDuration = 5;
    const fadeOutStart = Math.max(actualDurationSec - fadeOutDuration, 0);
    const outputPath = inputPath.replace('_raw.mp3', '_faded.mp3');
    const ffmpegCmd = `ffmpeg -y -loglevel error -i "${inputPath}" -af "afade=t=out:st=${fadeOutStart}:d=${fadeOutDuration}" "${outputPath}"`;

    if (debugMusic) {
      log.debug('🎧 Applying DJ fade-out', {
        inputPath,
        outputPath,
        actualDurationSec,
        fadeOutStart,
        fadeOutDuration,
      });
    }

    await execAsync(ffmpegCmd);
    log.info(
      {
        outputPath,
        actualDuration: actualDurationSec.toFixed(2),
        fadeStart: fadeOutStart.toFixed(2),
        fadeDuration: fadeOutDuration,
      },
      '🎧 DJ fade-out applied successfully'
    );
    return outputPath;
  } catch (error) {
    log.warn({ error, inputPath }, '🎧 Failed to apply DJ fade-out - using raw audio');
    return inputPath;
  }
}

/**
 * Download audio from HTTP URL or local path into tempDir, probe its real duration,
 * and pre-bake a 5-second fade-out when ffmpeg is available.
 */
export async function downloadAudioTrack(
  url: string,
  trackName: string,
  tempDir: string,
  ffmpegAvailable: boolean,
  debugMusic: boolean,
  cleanupFile: (filepath: string) => void,
  hintDurationMs?: number
): Promise<DownloadedAudio | null> {
  try {
    let buffer: ArrayBuffer;
    if (url.startsWith('/') && !url.startsWith('//')) {
      const localBuffer = readLocalAudioBuffer(url, trackName);
      if (!localBuffer) return null;
      buffer = localBuffer;
    } else {
      const response = await fetch(url);
      if (!response.ok) {
        log.error({ status: response.status }, 'Failed to fetch audio');
        return null;
      }
      buffer = await response.arrayBuffer();
    }

    const safeName = trackName.replace(/[^a-z0-9]/gi, '_').slice(0, 30);
    const rawFilepath = path.join(tempDir, `${safeName}_${Date.now()}_raw.mp3`);

    if (!fs.existsSync(tempDir)) {
      try {
        log.warn({ tempDir }, '🎵 Temp directory missing, recreating...');
        fs.mkdirSync(tempDir, { recursive: true });
      } catch (mkdirErr) {
        log.error(
          { tempDir, error: String(mkdirErr) },
          '🎵 Failed to create temp directory - audio download will fail'
        );
        return null;
      }
    }

    fs.writeFileSync(rawFilepath, Buffer.from(buffer));
    log.debug({ rawFilepath, size: buffer.byteLength }, 'Audio downloaded');

    const actualDurationMs = await probeAudioDurationMs(
      rawFilepath,
      trackName,
      ffmpegAvailable,
      hintDurationMs
    );
    const fadedFilepath = await applyAudioFadeOut(
      rawFilepath,
      actualDurationMs,
      ffmpegAvailable,
      debugMusic
    );

    if (fadedFilepath && fadedFilepath !== rawFilepath) {
      cleanupFile(rawFilepath);
      return { path: fadedFilepath, actualDurationMs };
    }
    return { path: rawFilepath, actualDurationMs };
  } catch (error) {
    log.error({ error }, 'Failed to download audio');
    return null;
  }
}

/** Delayed temp-file removal to avoid ENOENT/EBUSY while ffmpeg still holds the file. */
export function cleanupTempAudioFile(filepath: string): void {
  setTimeout(() => {
    try {
      if (fs.existsSync(filepath)) {
        fs.unlinkSync(filepath);
        log.debug({ filepath }, 'Cleaned up temp audio file');
      }
    } catch {
      setTimeout(() => {
        try {
          if (fs.existsSync(filepath)) {
            fs.unlinkSync(filepath);
            log.debug({ filepath }, 'Cleaned up temp audio file (retry)');
          }
        } catch (retryError) {
          log.warn({ error: retryError, filepath }, 'Failed to cleanup temp file after retry');
        }
      }, 1000);
    }
  }, 500);
}

/** Best-effort removal of all files inside tempDir during player disposal. */
export function cleanupTempDirFiles(tempDir: string): void {
  try {
    for (const file of fs.readdirSync(tempDir)) {
      fs.unlinkSync(path.join(tempDir, file));
    }
  } catch {
    // Ignore cleanup errors
  }
}
