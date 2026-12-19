/**
 * Now Playing Waveform Animation Helpers
 *
 * @module ui/now-playing/waveform
 */

import { prefersReducedMotion } from '../../config/animation-constants.js';

type WaveformBar = HTMLElement & { _animInterval?: ReturnType<typeof setInterval> };

function clearBarInterval(bar: HTMLElement): void {
  const intervalId = (bar as WaveformBar)._animInterval;
  if (intervalId) clearInterval(intervalId);
}

export function startWaveformAnimation(bars: HTMLElement[]): void {
  if (prefersReducedMotion()) return;

  bars.forEach((bar, index) => {
    const animate = () => {
      const phase = (Date.now() / 400 + index * 0.5) % (Math.PI * 2);
      const height = 8 + Math.sin(phase) * 8;
      bar.style.height = `${height}px`;
    };

    animate();
    const intervalId = setInterval(animate, 50);
    (bar as WaveformBar)._animInterval = intervalId;
  });
}

export function stopWaveformAnimation(bars: HTMLElement[]): void {
  bars.forEach((bar) => {
    clearBarInterval(bar);
    bar.style.height = '4px';
  });
}

export function pauseWaveform(bars: HTMLElement[]): void {
  bars.forEach((bar) => {
    clearBarInterval(bar);
  });
}

export function slowWaveform(bars: HTMLElement[]): void {
  bars.forEach((bar, index) => {
    clearBarInterval(bar);

    const animate = () => {
      const phase = (Date.now() / 800 + index * 0.5) % (Math.PI * 2);
      const height = 6 + Math.sin(phase) * 4;
      bar.style.height = `${height}px`;
    };

    const newIntervalId = setInterval(animate, 100);
    (bar as WaveformBar)._animInterval = newIntervalId;
  });
}

export function fadeWaveform(bars: HTMLElement[]): void {
  bars.forEach((bar, index) => {
    clearBarInterval(bar);

    const animate = () => {
      const phase = (Date.now() / 600 + index * 0.5) % (Math.PI * 2);
      const height = 4 + Math.sin(phase) * 4;
      bar.style.height = `${height}px`;
      bar.style.opacity = '0.5';
    };

    const newIntervalId = setInterval(animate, 80);
    (bar as WaveformBar)._animInterval = newIntervalId;
  });
}

export function crossfadeWaveform(bars: HTMLElement[]): void {
  bars.forEach((bar, index) => {
    clearBarInterval(bar);

    const animate = () => {
      const phase = (Date.now() / 200 + index * 0.8) % (Math.PI * 2);
      const height = 6 + Math.sin(phase) * 6;
      bar.style.height = `${height}px`;
      bar.style.opacity = '0.7';
    };

    const newIntervalId = setInterval(animate, 40);
    (bar as WaveformBar)._animInterval = newIntervalId;
  });
}
