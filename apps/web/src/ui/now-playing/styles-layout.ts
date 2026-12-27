/**
 * Now Playing Layout & Track Info Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ui/now-playing/styles-layout
 */

import type { NowPlayingCssTokens } from './types.js';

function part1(): string {
  return `
      /* Now Playing - Compact floating pill */
      .now-playing {
        position: fixed;
        bottom: 140px;
        inset-inline-end: var(--space-4);
        z-index: var(--z-tooltip);
        
        display: none;
        align-items: center;
        gap: var(--space-3);
        
        padding: var(--space-2) var(--space-3);
        background: var(--color-background-elevated);
        border: none;
        border-radius: var(--radius-full);
        box-shadow: var(--shadow-md);
        
        opacity: 0;
        pointer-events: none;
        
        font-family: var(--font-body);
        color: var(--color-text-primary);
        
        max-width: min(240px, 100%);
        overflow: hidden;
        transition: width var(--duration-normal) var(--ease-standard),
                    max-width var(--duration-normal) var(--ease-standard);
        cursor: pointer;
      }
      
      .now-playing--visible {
        display: flex;
        pointer-events: auto;
      }
      
      /* Collapsed state */
      .now-playing--collapsed {
        max-width: 52px;
        padding: var(--space-2);
        gap: var(--space-2);
      }
      
      .now-playing--collapsed .now-playing__info,
      .now-playing--collapsed .now-playing__our-song,
      .now-playing--collapsed .now-playing__progress,
      .now-playing--collapsed .now-playing__controls {
        display: none;
      }
      
      .now-playing--collapsed .now-playing__icon {
        width: 28px;
        height: 28px;
      }
      
      .now-playing--collapsed .now-playing__icon svg {
        width: 14px;
        height: 14px;
      }
      
      .now-playing--collapsed .now-playing__waveform {
        height: 16px;
      }
      
      .now-playing--collapsed .now-playing__bar {
        width: 2px;
      }
      
      /* Icon container */
      .now-playing__icon {
        flex-shrink: 0;
        width: 32px;
        height: 32px;
        display: flex;
        align-items: center;
        justify-content: center;
        
        background: var(--persona-tint);
        border-radius: var(--radius-lg);
        color: var(--color-text-secondary);
        transition: width var(--duration-fast), height var(--duration-fast);
      }
      
      .now-playing__icon svg {
        width: 16px;
        height: 16px;
        transition: width var(--duration-fast), height var(--duration-fast);
      }
      
      /* Track info */
      .now-playing__info {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        position: relative;
        cursor: pointer;
      }

      .now-playing__info-tooltip {
        position: absolute;
        bottom: calc(100% + var(--space-2));
        left: 50%;
        transform: translateX(-50%);
        background: var(--color-background-elevated);
        border-radius: var(--radius-md);
        padding: var(--space-2) var(--space-3);
        box-shadow: var(--shadow-lg);
        white-space: nowrap;
        opacity: 0;
        visibility: hidden;
        pointer-events: none;
        transition: opacity var(--duration-fast) ease, visibility var(--duration-fast) ease;
        z-index: var(--z-tooltip);
        max-width: 280px;
      }

      .now-playing__info-tooltip::after {
        content: '';
        position: absolute;
        top: 100%;
        left: 50%;`;
}

function part2(t: NowPlayingCssTokens): string {
  return `        transform: translateX(-50%);
        border: 6px solid transparent;
        border-top-color: var(--color-background-elevated);
      }

      .now-playing__info:hover .now-playing__info-tooltip,
      .now-playing__info:focus .now-playing__info-tooltip {
        opacity: 1;
        visibility: visible;
      }

      .now-playing__info-tooltip-track {
        font-size: var(--text-sm);
        font-weight: var(--font-weight-semibold);
        color: var(--color-text-primary);
        margin: 0;
        white-space: normal;
        word-break: break-word;
      }

      .now-playing__info-tooltip-artist {
        font-size: var(--text-xs);
        color: var(--color-text-secondary);
        margin: var(--space-1) 0 0 0;
        white-space: normal;
        word-break: break-word;
      }

      .now-playing__track {
        font-size: var(--text-sm);
        font-weight: var(--font-weight-medium);
        color: var(--color-text-primary);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        margin: 0;
        line-height: var(--leading-tight);
      }
      
      .now-playing__artist {
        font-size: var(--text-xs);
        color: var(--color-text-secondary);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        margin: 0;
        line-height: var(--leading-tight);
      }

      /* Time display */
      .now-playing__time {
        display: flex;
        align-items: center;
        gap: 2px;
        font-size: ${t.fs10};
        font-family: var(--font-mono, monospace);
        color: var(--color-text-muted);
        margin-top: 2px;
        line-height: 1;
      }

      .now-playing__time-current {
        min-width: 28px;
        text-align: end;
      }

      .now-playing__time-separator {
        opacity: 0.5;
      }

      .now-playing__time-total {
        min-width: 28px;
      }

      .now-playing--collapsed .now-playing__time {
        display: none;
      }

      /* Album art */
      .now-playing__album-art {
        display: none;
        flex-shrink: 0;
        width: 36px;
        height: 36px;
        border-radius: var(--radius-sm);
        overflow: hidden;
        background: var(--color-background-muted);
        position: relative;
      }

      .now-playing:not(.now-playing--collapsed) .now-playing__album-art {
        display: block;
      }

      .now-playing__album-art-img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: none;
      }

      .now-playing__album-art-fallback {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        height: 100%;
        color: var(--color-text-muted);
      }

      .now-playing__album-art-fallback svg {
        width: 18px;
        height: 18px;
      }

      .now-playing__album-art--loaded .now-playing__album-art-img {
        display: block;
      }

      .now-playing__album-art--loaded .now-playing__album-art-fallback {`;
}

export function getNowPlayingLayoutStyles(t: NowPlayingCssTokens): string {
  return `${part1()}
${part2(t)}`;
}
