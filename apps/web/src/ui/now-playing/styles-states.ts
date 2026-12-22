/**
 * Now Playing States, Controls & Our Song Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ui/now-playing/styles-states
 */

import type { NowPlayingCssTokens } from './types.js';

function part1(t: NowPlayingCssTokens): string {
  return `        display: none;
      }

      /* Ambient mode hides album art */
      .now-playing--ambient .now-playing__album-art {
        display: none ${t.imp};
      }
      
      /* Waveform visualization */
      .now-playing__waveform {
        display: flex;
        align-items: center;
        gap: 2px;
        height: 20px;
        flex-shrink: 0;
        transition: height var(--duration-fast);
      }
      
      .now-playing__bar {
        width: 2.5px;
        background: var(--persona-primary);
        border-radius: 1.25px;
        transition: height ${t.d015} ease, width var(--duration-fast);
      }
      
      /* Progress bar */
      .now-playing__progress {
        position: absolute;
        bottom: 0;
        inset-inline: 0;
        height: 2px;
        background: var(--color-border);
        border-radius: 0 0 var(--radius-full) var(--radius-full);
        overflow: hidden;
      }
      
      .now-playing__progress-fill {
        height: 100%;
        background: var(--persona-primary);
        width: 0%;
        transition: width ${t.d05} linear;
      }
      
      /* State: Ducking */
      .now-playing--ducking {
        opacity: 0.6;
      }
      
      .now-playing--ducking .now-playing__bar {
        opacity: 0.4;
      }
      
      /* State: Fading */
      .now-playing--fading {
        animation: now-playing-pulse ${t.d12} ease-in-out infinite;
      }
      
      @keyframes now-playing-pulse {
        0%, 100% { opacity: 0.8; }
        50% { opacity: 0.5; }
      }
      
      /* State: Paused */
      .now-playing--paused .now-playing__bar {
        height: 3px ${t.imp};
      }

      .now-playing__icon--music {
        display: none;
      }

      .now-playing__icon--pause {
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }

      .now-playing__icon--pause:hover {
        background: var(--color-accent);
        color: var(--color-text-on-accent);
        transform: scale(1.05);
      }

      .now-playing__icon--pause:active {
        transform: scale(0.95);
      }

      .now-playing__icon--play {
        display: none;
      }

      .now-playing--paused .now-playing__icon--pause {
        display: none;
      }

      .now-playing--paused .now-playing__icon--play {
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }

      .now-playing--paused .now-playing__icon--play:hover {
        background: var(--color-accent);
        color: var(--color-text-on-accent);
        transform: scale(1.05);
      }

      .now-playing--paused .now-playing__icon--play:active {
        transform: scale(0.95);
      }
      
      /* Controls */
      .now-playing__controls {
        display: flex;
        align-items: center;
        gap: var(--space-1);
        flex-shrink: 0;
      }`;
}

function part2(t: NowPlayingCssTokens): string {
  return `
      .now-playing__btn {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        padding: 0;
        border: none;
        border-radius: var(--radius-md);
        background: transparent;
        color: var(--color-text-secondary);
        cursor: pointer;
        transition: background var(--duration-fast) ease,
                    color var(--duration-fast) ease,
                    transform var(--duration-fast) ease;
      }

      .now-playing__btn svg {
        width: 14px;
        height: 14px;
      }

      .now-playing__btn:hover {
        background: var(--color-background-hover);
        color: var(--color-text-primary);
      }

      .now-playing__btn:active {
        transform: scale(0.92);
      }

      .now-playing__btn--favorite:hover {
        color: var(--color-semantic-error);
      }

      .now-playing__btn--favorite.is-favorite {
        color: var(--color-semantic-error);
      }

      .now-playing__btn--favorite.is-favorite svg {
        fill: currentColor;
      }

      .now-playing__btn--skip:hover {
        color: var(--color-accent-text);
      }

      .now-playing__btn--history:hover {
        color: var(--color-accent);
      }

      /* Volume control */
      .now-playing__volume-control {
        position: relative;
        display: flex;
        align-items: center;
      }

      .now-playing__volume-slider {
        position: absolute;
        inset-inline-end: 100%;
        margin-inline-end: var(--space-1);
        width: 0;
        height: 4px;
        opacity: 0;
        pointer-events: none;
        transition: width var(--duration-normal) ease, opacity var(--duration-fast) ease;
        appearance: none;
        background: var(--color-border);
        border-radius: 2px;
        cursor: pointer;
      }

      .now-playing__volume-control:hover .now-playing__volume-slider,
      .now-playing__volume-slider:focus {
        width: 60px;
        opacity: 1;
        pointer-events: auto;
      }

      .now-playing__volume-slider::-webkit-slider-thumb {
        appearance: none;
        width: 12px;
        height: 12px;
        background: var(--persona-primary);
        border-radius: 50%;
        cursor: pointer;
      }

      .now-playing__volume-slider::-moz-range-thumb {
        width: 12px;
        height: 12px;
        background: var(--persona-primary);
        border-radius: 50%;
        border: none;
        cursor: pointer;
      }

      /* State: Changing (DJ crossfade) */
      .now-playing--changing {
        animation: now-playing-crossfade ${t.d12} ease-in-out;
      }
      
      .now-playing--changing .now-playing__bar {
        animation: now-playing-bar-crossfade ${t.d03} ease-in-out infinite alternate;
      }
      
      @keyframes now-playing-crossfade {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.6; }
      }
      
      @keyframes now-playing-bar-crossfade {
        0% { transform: scaleY(1); }
        100% { transform: scaleY(0.5); }
      }
      
      /* Ambient music */
      .now-playing--ambient .now-playing__icon {`;
}

export function getNowPlayingStateStyles(t: NowPlayingCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
