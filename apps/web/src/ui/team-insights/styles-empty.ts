/**
 * Team Insights Constellation Empty State Styles
 *
 * Verbatim CSS extracted from the monolith with literal values supplied by
 * the facade to preserve byte-for-byte visual parity.
 *
 * @module team-insights/styles-empty
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { TeamInsightsCssTokens } from './types.js';

function part1(t: TeamInsightsCssTokens): string {
  return `      width: 26px;
      height: 26px;
    }
    
    /* Connections SVG */
    .team-insights-empty__connections {
      position: absolute;
      inset: 0;
      z-index: 1;
    }
    
    .team-insights-empty__orbit-path {
      animation: teamOrbitRotate ${t.d4} linear infinite;
      transform-origin: center;
    }
    
    @keyframes teamOrbitRotate {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    
    /* Orbiting Team Members */
    .team-insights-empty__orbit {
      position: absolute;
      inset: 0;
      z-index: 2;
    }
    
    .team-insights-empty__orbiter {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%) rotate(var(--angle, 0deg)) translateY(-70px) rotate(calc(-1 * var(--angle, 0deg)));
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
    }
    
    .team-insights-empty__orbiter-inner {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      background: linear-gradient(
        135deg,
        var(--persona-color),
        color-mix(in srgb, var(--persona-color) 80%, black)
      );
      display: flex;
      align-items: center;
      justify-content: center;
      color: white;
      box-shadow: ${t.s1};
      transition: transform ${DURATION.FAST}ms ${EASING.SPRING};
    }
    
    .team-insights-empty__orbiter:hover .team-insights-empty__orbiter-inner {
      transform: scale(1.15);
    }
    
    .team-insights-empty__orbiter-inner svg {
      width: 16px;
      height: 16px;
    }
    
    .team-insights-empty__orbiter-name {
      font-size: ${t.f1};
      font-weight: 500;
      color: var(--color-text-muted);
      opacity: 0;
      transition: opacity ${DURATION.FAST}ms;
    }
    
    .team-insights-empty__orbiter:hover .team-insights-empty__orbiter-name {
      opacity: 1;
    }
    
    /* Hero Text */
    .team-insights-empty__hero {
      text-align: center;
      margin-bottom: var(--space-lg, 26px);
    }
    
    .team-insights-empty__title {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: ${t.f2};
      font-weight: 600;
      color: var(--color-text-primary);
      margin: 0 0 var(--space-sm, 8px) 0;
    }
    
    .team-insights-empty__message {
      font-size: ${t.f3};
      color: var(--color-text-secondary);
      line-height: 1.5;
      margin: 0 auto;
      max-width: 320px;
    }
    
    /* Team Specialties */
    .team-insights-empty__specialties {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs, 6px);
      margin-bottom: var(--space-lg, 26px);
    }
    
    .team-insights-empty__specialty {
      display: flex;
      align-items: center;
      gap: var(--space-sm, 8px);
      padding: var(--space-sm, 8px) var(--space-md, 12px);
      background: ${t.c14};
      border-radius: var(--radius-md, 8px);
      opacity: 0;`;
}

function part2(t: TeamInsightsCssTokens): string {
  return `      transform: translateX(-8px);
      animation: teamSpecialtyEnter ${DURATION.MODERATE}ms ${EASING.SPRING} forwards;
      animation-delay: var(--delay, ${t.d5});
    }
    
    @keyframes teamSpecialtyEnter {
      to {
        opacity: 1;
        transform: translateX(0);
      }
    }
    
    .team-insights-empty__specialty-bar {
      width: 3px;
      height: 100%;
      min-height: 24px;
      background: var(--accent);
      border-radius: 2px;
      opacity: 0.7;
    }
    
    .team-insights-empty__specialty-content {
      display: flex;
      align-items: baseline;
      gap: var(--space-xs, 6px);
      flex: 1;
    }
    
    .team-insights-empty__specialty-name {
      font-size: ${t.f4};
      font-weight: 600;
      color: var(--accent);
    }
    
    .team-insights-empty__specialty-focus {
      font-size: ${t.f4};
      color: var(--color-text-secondary);
    }
    
    /* Curious Section - Invitation to Share */
    .team-insights-empty__curious {
      margin-bottom: var(--space-lg, 26px);
    }
    
    .team-insights-empty__curious-intro {
      font-size: ${t.f4};
      font-weight: 500;
      color: var(--color-text-muted);
      margin: 0 0 var(--space-sm, 12px) 0;
    }
    
    .team-insights-empty__curious-items {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm, 10px);
    }
    
    .team-insights-empty__curious-item {
      padding: var(--space-sm, 12px) var(--space-md, 16px);
      background: ${t.c14};
      border-radius: var(--radius-md, 12px);
      opacity: 0;
      transform: translateY(8px);
      animation: curiousItemEnter ${DURATION.MODERATE}ms ${EASING.SPRING} forwards;
      animation-delay: var(--delay, ${t.d5});
    }
    
    @keyframes curiousItemEnter {
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }
    
    .team-insights-empty__curious-quote {
      display: block;
      font-size: ${t.f3};
      font-style: italic;
      color: var(--color-text-primary);
      margin-bottom: var(--space-xs, 4px);
    }
    
    .team-insights-empty__curious-why {
      display: block;
      font-size: ${t.f5};
      color: var(--color-text-muted);
    }
    
    .team-insights-empty__cta-wrap {
      display: flex;
      justify-content: center;
      margin-top: var(--space-4);
    }

    .team-insights-empty__cta {
      min-height: var(--tap-target-min, 44px);
      padding: var(--space-2) var(--space-6);
      border: none;
      border-radius: var(--radius-full);
      background: var(--color-accent-primary);
      color: var(--color-text-on-accent);
      font-family: var(--font-body);
      font-size: var(--text-sm);
      font-weight: var(--font-weight-semibold);
      cursor: pointer;
    }

    .team-insights-empty__cta:hover,
    .team-insights-empty__cta:focus-visible {
      opacity: 0.9;
    }
    
    /* Promise Footer */
    .team-insights-empty__promise {
      display: flex;`;
}

function part3(t: TeamInsightsCssTokens): string {
  return `      align-items: center;
      justify-content: center;
      gap: var(--space-sm, 8px);
      padding: var(--space-md, 16px);
      background: ${t.c14};
      border-radius: var(--radius-lg, 12px);
      font-size: ${t.f4};
      color: var(--color-text-secondary);
      font-style: italic;
    }
    
    .team-insights-empty__promise-icon {
      color: ${t.c1};
    }
    
    .team-insights-empty__promise-icon svg {
      width: 18px;
      height: 18px;
    }
    `;
}

export function getTeamInsightsEmptyStyles(t: TeamInsightsCssTokens): string {
  return `${part1(t)}\n${part2(t)}\n${part3(t)}`;
}
