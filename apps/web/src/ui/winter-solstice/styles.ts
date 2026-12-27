/**
 * Stylesheet builders for Winter Solstice Moment UI.
 *
 * @module ui/winter-solstice/styles
 */

import type { WinterSolsticeCssTokens } from './types.js';

function getThemeAndSceneStyles(t: WinterSolsticeCssTokens): string {
  return `
      /* Winter Solstice Color Tokens */
      :root {
        /* Night sky */
        --solstice-sky-top: ${t.cSkyTop};
        --solstice-sky-mid: ${t.cSkyMid};
        --solstice-horizon: ${t.cHorizon};

        /* Dawn transformation */
        --solstice-dawn-top: ${t.cDawnTop};
        --solstice-dawn-mid: ${t.cDawnMid};
        --solstice-dawn-horizon: ${t.cDawnHorizon};

        /* Mountains */
        --solstice-mountain-far: ${t.cMountainFar};
        --solstice-mountain-mid: ${t.cMountainMid};
        --solstice-mountain-near: ${t.cMountainNear};

        /* Sun */
        --solstice-sun-core: ${t.cSunCore};
        --solstice-sun-mid: ${t.cSunMid};
        --solstice-sun-outer: ${t.cSunOuter};

        /* Stars */
        --solstice-star: ${t.cStar};
        --solstice-star-label: ${t.cStarLabel};
        --solstice-constellation: ${t.cConstellation};

        /* Effects */
        --solstice-fog: ${t.cFog};
        --solstice-snow: ${t.cSnow};
      }

      /* Dawn state overrides */
      .solstice-dawn {
        --solstice-sky-top: var(--solstice-dawn-top);
        --solstice-sky-mid: var(--solstice-dawn-mid);
        --solstice-horizon: var(--solstice-dawn-horizon);
      }

      /* Container */
      .solstice-container {
        position: fixed;
        inset: 0;
        z-index: var(--z-tooltip);
        background: ${t.cSkyTop};
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
      }

      .solstice-scene-wrapper {
        position: absolute;
        inset: 0;
      }

      .solstice-scene {
        width: 100%;
        height: 100%;
      }

      /* Sky transition */
      .solstice-scene .sky-layer {
        transition: ${t.tSky};
      }

      .solstice-dawn .sky-horizon { stop-color: var(--solstice-dawn-horizon); }
      .solstice-dawn .sky-mid { stop-color: var(--solstice-dawn-mid); }
      .solstice-dawn .sky-top { stop-color: var(--solstice-dawn-top); }

      /* Text overlay */
      .solstice-text-overlay {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-8);
        pointer-events: none;
      }

      .solstice-content {
        text-align: center;
        max-width: clamp(420px, 90vw, 600px);
        color: var(--solstice-star);
      }

      .solstice-title {
        font-family: var(--font-display);
        font-size: clamp(2rem, 5vw, 3.5rem);
        font-weight: 300;
        letter-spacing: 0.05em;
        margin: 0 0 var(--space-4);
        text-shadow: ${t.sTitle};
      }

      .solstice-subtitle {
        font-family: var(--font-body);
        font-size: clamp(1rem, 2vw, 1.25rem);
        opacity: 0.8;
        margin: 0 0 var(--space-8);
      }

      .solstice-reflection {
        font-family: var(--font-body);
        font-size: clamp(1rem, 1.5vw, 1.125rem);
        line-height: 1.7;
        opacity: 0.9;
        margin: 0 0 var(--space-8);
      }

      .solstice-promise {
        font-family: var(--font-body);
        font-size: clamp(1.125rem, 2vw, 1.375rem);
        font-style: italic;
        color: var(--solstice-sun-core);
      }`;
}

function getControlsAndStaticStyles(t: WinterSolsticeCssTokens): string {
  return `

      .solstice-close {
        position: fixed;
        top: var(--space-6);
        inset-inline-end: var(--space-6);
        width: 48px;
        height: 48px;
        border: none;
        background: ${t.cCloseBg};
        border-radius: var(--radius-full);
        color: var(--solstice-star);
        cursor: pointer;
        pointer-events: auto;
        transition: all var(--duration-fast) ease;
      }

      .solstice-close:hover {
        background: ${t.cCloseBg};
        transform: scale(1.05);
      }

      .solstice-close svg {
        width: 24px;
        height: 24px;
      }

      /* Team gathering */
      .solstice-team-gathering {
        position: absolute;
        bottom: 15%;
        left: 50%;
        transform: translateX(-50%);
        display: flex;
        gap: var(--space-4);
      }

      .solstice-team-orb {
        width: 56px;
        height: 56px;
        border-radius: var(--radius-full);
        background: var(--orb-color);
        box-shadow: ${t.sOrb};
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .team-orb-inner {
        width: 100%;
        height: 100%;
        border-radius: inherit;
        display: flex;
        align-items: center;
        justify-content: center;
        background: linear-gradient(135deg, ${t.cOrbSheen}, transparent);
      }

      .team-orb-initial {
        font-family: var(--font-display);
        font-size: ${t.fsOrbInitial};
        font-weight: 600;
        color: white;
        text-shadow: ${t.sOrbInitial};
      }

      /* Static version for reduced motion */
      .solstice-static {
        background: linear-gradient(180deg, ${t.cSkyTop} 0%, ${t.cHorizon} 100%);
      }

      .solstice-static-content {
        text-align: center;
        padding: var(--space-8);
        max-width: clamp(350px, 90vw, 500px);
        color: var(--solstice-star);
      }

      .solstice-static-content h1 {
        font-family: var(--font-display);
        font-size: ${t.fsStaticTitle};
        margin-bottom: var(--space-4);
      }

      .solstice-static-content .subtitle {
        opacity: 0.8;
        margin-bottom: var(--space-6);
      }

      .solstice-static-content .reflection {
        line-height: 1.7;
        margin-bottom: var(--space-6);
      }

      .solstice-static-content .promise {
        font-style: italic;
        color: var(--solstice-sun-core);
        margin-bottom: var(--space-8);
      }

      .solstice-close-static {
        padding: var(--space-3) var(--space-6);
        background: ${t.cStaticBtnBg};
        border: 1px solid ${t.cStaticBtnBorder};
        border-radius: var(--radius-lg);
        color: white;
        cursor: pointer;
        transition: all var(--duration-fast) ease;
      }

      .solstice-close-static:hover {
        background: ${t.cStaticBtnHover};
      }

      /* Responsive */
      @media (max-width: 768px) {
        .solstice-team-gathering {
          gap: var(--space-2);
        }

        .solstice-team-orb {
          width: 44px;
          height: 44px;
        }

        .team-orb-initial {
          font-size: ${t.fsOrbInitialMobile};
        }
      }
    `;
}

export function getWinterSolsticeStyles(t: WinterSolsticeCssTokens): string {
  return `${getThemeAndSceneStyles(t)}${getControlsAndStaticStyles(t)}`;
}
