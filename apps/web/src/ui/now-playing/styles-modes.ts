/**
 * Now Playing Modes, Ambient & Theme Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ui/now-playing/styles-modes
 */

import type { NowPlayingCssTokens } from './types.js';

function part1(t: NowPlayingCssTokens): string {
  return `        background: var(--color-background-muted);
        color: var(--color-text-muted);
      }
      
      .now-playing--ambient .now-playing__bar {
        background: var(--color-text-muted);
        opacity: 0.4;
      }
      
      /* "Our Song" heart - Enhanced with warm glow */
      .now-playing__our-song {
        display: none;
        position: relative;
        width: 18px;
        height: 18px;
        color: ${t.cHeart};
        opacity: 0;
        transition: opacity var(--duration-normal) ease-out, transform var(--duration-fast) ease;
        cursor: help;
        flex-shrink: 0;
        filter: ${t.ds2};
      }
      
      .now-playing__our-song svg {
        width: 100%;
        height: 100%;
      }
      
      .now-playing--our-song .now-playing__our-song {
        display: flex;
        opacity: 1;
        animation: heartPulse ${t.d18} ease-in-out infinite;
      }
      
      /* Warm glow background behind heart for "our song" */
      .now-playing--our-song {
        background: linear-gradient(
          135deg,
          var(--color-background-elevated) 0%,
          ${t.cHeartBg} 100%
        );
        box-shadow: var(--shadow-md), 0 0 20px ${t.cHeartGlow};
      }
      
      @keyframes heartPulse {
        0%, 100% { 
          transform: scale(1); 
          filter: ${t.ds3};
        }
        50% { 
          transform: scale(1.15); 
          filter: ${t.ds8};
        }
      }
      
      .now-playing__our-song:hover {
        transform: scale(1.2);
        filter: ${t.ds10};
      }

      /* Our Song memory tooltip */
      .now-playing--our-song .now-playing__our-song::after {
        content: attr(title);
        position: absolute;
        bottom: calc(100% + 8px);
        left: 50%;
        transform: translateX(-50%) scale(0.9);
        background: var(--color-background-elevated);
        color: var(--color-text-secondary);
        font-size: ${t.fs11};
        font-style: italic;
        padding: 6px 10px;
        border-radius: var(--radius-sm);
        white-space: nowrap;
        max-width: 200px;
        overflow: hidden;
        text-overflow: ellipsis;
        box-shadow: var(--shadow-md);
        opacity: 0;
        visibility: hidden;
        pointer-events: none;
        transition: opacity var(--duration-fast) ease, 
                    transform var(--duration-fast) ease,
                    visibility var(--duration-fast) ease;
        z-index: calc(var(--z-tooltip) + 1);
      }

      .now-playing--our-song .now-playing__our-song:hover::after {
        opacity: 1;
        visibility: visible;
        transform: translateX(-50%) scale(1);
      }

      /* Sparkle decoration for Our Song */
      .now-playing--our-song::before {
        content: '\\2726';
        position: absolute;
        top: -8px;
        inset-inline-end: -4px;
        font-size: ${t.fs14};
        animation: sparkle ${t.d2} ease-in-out infinite;
        pointer-events: none;
        opacity: 0.8;
      }

      @keyframes sparkle {
        0%, 100% { opacity: 0.6; transform: scale(1) rotate(0deg); }
        50% { opacity: 1; transform: scale(1.2) rotate(10deg); }
      }
      
      /* Hover effects */
      .now-playing:hover {
        box-shadow: var(--shadow-lg);
      }
      
      /* Dismiss button */
      .now-playing__dismiss {
        display: none;
        position: absolute;
        top: -6px;
        inset-inline-end: -6px;
        width: 20px;
        height: 20px;
        padding: 0;
        border: none;
        border-radius: var(--radius-full);`;
}

function part2(t: NowPlayingCssTokens): string {
  return `        background: var(--color-background-elevated);
        color: var(--color-text-muted);
        cursor: pointer;
        box-shadow: var(--shadow-sm);
        transition: transform var(--duration-fast) ease,
                    background var(--duration-fast) ease,
                    color var(--duration-fast) ease;
        z-index: var(--z-docked);
      }
      
      .now-playing__dismiss svg {
        width: 12px;
        height: 12px;
      }
      
      .now-playing:hover .now-playing__dismiss {
        display: flex;
        align-items: center;
        justify-content: center;
      }
      
      .now-playing__dismiss:hover {
        background: var(--color-text-muted);
        color: var(--color-background-elevated);
        transform: scale(1.1);
      }
      
      .now-playing__dismiss:active {
        transform: scale(0.95);
      }
      
      /* Ambient minimal mode */
      .now-playing--ambient-minimal {
        max-width: 40px ${t.imp};
        padding: var(--space-2) ${t.imp};
        gap: 0 ${t.imp};
        border-radius: var(--radius-full) ${t.imp};
      }
      
      .now-playing--ambient-minimal .now-playing__info,
      .now-playing--ambient-minimal .now-playing__our-song,
      .now-playing--ambient-minimal .now-playing__progress,
      .now-playing--ambient-minimal .now-playing__waveform,
      .now-playing--ambient-minimal .now-playing__controls {
        display: none ${t.imp};
      }
      
      .now-playing--ambient-minimal .now-playing__icon {
        width: 24px;
        height: 24px;
        background: transparent;
        animation: ambient-pulse ${t.d3} ease-in-out infinite;
      }
      
      .now-playing--ambient-minimal .now-playing__icon svg {
        width: 14px;
        height: 14px;
        color: var(--color-text-muted);
      }
      
      @keyframes ambient-pulse {
        0%, 100% { 
          opacity: 0.5;
          transform: scale(1);
        }
        50% { 
          opacity: 0.8;
          transform: scale(1.05);
        }
      }
      
      .now-playing--ambient-minimal::after {
        content: attr(data-ambient-hint);
        position: absolute;
        top: 100%;
        inset-inline-end: 0;
        margin-top: var(--space-2);
        padding: var(--space-1) var(--space-2);
        background: var(--color-background-elevated);
        border-radius: var(--radius-md);
        box-shadow: var(--shadow-sm);
        font-size: var(--text-xs);
        color: var(--color-text-secondary);
        white-space: nowrap;
        opacity: 0;
        pointer-events: none;
        transition: opacity var(--duration-fast) ease;
      }
      
      .now-playing--ambient-minimal:hover::after {
        opacity: 1;
      }
      
      .now-playing--ambient-minimal .now-playing__dismiss,
      .now-playing--ambient-minimal:hover .now-playing__dismiss {
        display: none ${t.imp};
      }
      
      /* Reduced motion */
      @media (prefers-reduced-motion: reduce) {
        .now-playing,
        .now-playing__bar {
          transition: none ${t.imp};
          animation: none ${t.imp};
        }
      }
      
      /* Mobile */
      @media (max-width: 480px) {
        .now-playing {
          top: auto;
          bottom: 160px;
          inset-inline-end: var(--space-3);
          inset-inline-start: auto;
          max-width: min(200px, 100%);
        }
        
        .now-playing--collapsed {
          max-width: 48px;
        }
      }
      
      /* Dark theme */
      [data-theme="midnight"] .now-playing {
        background: var(--color-background-elevated);
        box-shadow: var(--shadow-md);
      }
    `;
}

export function getNowPlayingModeStyles(t: NowPlayingCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
