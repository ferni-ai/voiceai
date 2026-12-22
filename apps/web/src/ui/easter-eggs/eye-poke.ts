/**
 * Easter Eggs UI — WALL-E style avatar eye-poke interaction
 *
 * @module easter-eggs/eye-poke
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { soundUI } from '../sound.ui.js';
import {
  getPokedEyeContainerCssText,
  getPokedEyeLidCssText,
  getPokedEyeSvgCssText,
} from './styles.js';
import type { EasterEggsCssTokens, TrackedTimeoutFn } from './types.js';

const DOUBLE_CLICK_THRESHOLD = 400; // ms

interface EyePokeDeps {
  tokens: EasterEggsCssTokens;
  trackedTimeout: TrackedTimeoutFn;
  unlockAchievement: (id: string) => void;
}

function createPokedEyeSVG(tokens: EasterEggsCssTokens): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('class', 'poked-eye-svg');
  svg.style.cssText = getPokedEyeSvgCssText();

  const outer = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  outer.setAttribute('cx', '50');
  outer.setAttribute('cy', '50');
  outer.setAttribute('r', '45');
  outer.setAttribute('fill', tokens.personaPrimary);
  svg.appendChild(outer);

  const eyeWhite = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
  eyeWhite.setAttribute('cx', '50');
  eyeWhite.setAttribute('cy', '50');
  eyeWhite.setAttribute('rx', '22');
  eyeWhite.setAttribute('ry', '22');
  eyeWhite.setAttribute('fill', tokens.eyeWhite);
  eyeWhite.setAttribute('class', 'eye-white');
  svg.appendChild(eyeWhite);

  const iris = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  iris.setAttribute('cx', '50');
  iris.setAttribute('cy', '50');
  iris.setAttribute('r', '14');
  iris.setAttribute('fill', tokens.eyeIris);
  iris.setAttribute('class', 'eye-iris');
  svg.appendChild(iris);

  const pupil = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  pupil.setAttribute('cx', '50');
  pupil.setAttribute('cy', '50');
  pupil.setAttribute('r', '7');
  pupil.setAttribute('fill', tokens.eyePupil);
  pupil.setAttribute('class', 'eye-pupil');
  svg.appendChild(pupil);

  const catchlight = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  catchlight.setAttribute('cx', '45');
  catchlight.setAttribute('cy', '45');
  catchlight.setAttribute('r', '3');
  catchlight.setAttribute('fill', tokens.eyeWhite);
  catchlight.setAttribute('opacity', '0.9');
  svg.appendChild(catchlight);

  const lidCss = getPokedEyeLidCssText(tokens);

  const upperLid = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
  upperLid.setAttribute('cx', '50');
  upperLid.setAttribute('cy', '28');
  upperLid.setAttribute('rx', '24');
  upperLid.setAttribute('ry', '22');
  upperLid.setAttribute('fill', tokens.personaPrimary);
  upperLid.setAttribute('class', 'upper-lid');
  upperLid.style.cssText = lidCss;
  svg.appendChild(upperLid);

  const lowerLid = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
  lowerLid.setAttribute('cx', '50');
  lowerLid.setAttribute('cy', '72');
  lowerLid.setAttribute('rx', '24');
  lowerLid.setAttribute('ry', '22');
  lowerLid.setAttribute('fill', tokens.personaPrimary);
  lowerLid.setAttribute('class', 'lower-lid');
  lowerLid.style.cssText = lidCss;
  svg.appendChild(lowerLid);

  return svg;
}

export class EyePokeController {
  private eyePokeActive = false;
  private eyePokeElement: HTMLElement | null = null;
  private lastEyeClickTime = 0;

  constructor(private readonly deps: EyePokeDeps) {}

  readonly handleEyeClick = (_e: MouseEvent): void => {
    const now = Date.now();
    const timeSinceLastClick = now - this.lastEyeClickTime;
    this.lastEyeClickTime = now;

    if (timeSinceLastClick < DOUBLE_CLICK_THRESHOLD) {
      this.triggerEyePoke();
    }
  };

  isActive(): boolean {
    return this.eyePokeActive;
  }

  dispose(): void {
    if (this.eyePokeElement) {
      this.eyePokeElement.remove();
      this.eyePokeElement = null;
    }
    this.eyePokeActive = false;
  }

  private runBlinkAndRestore(
    eyeSvg: SVGSVGElement | null,
    upperLid: SVGEllipseElement,
    lowerLid: SVGEllipseElement,
    avatarText: HTMLElement
  ): void {
    const { trackedTimeout } = this.deps;

    upperLid.style.transform = 'translateY(18px)';
    lowerLid.style.transform = 'translateY(-18px)';

    trackedTimeout(() => {
      upperLid.style.transform = 'translateY(0)';
      lowerLid.style.transform = 'translateY(0)';

      trackedTimeout(() => {
        upperLid.style.transform = 'translateY(18px)';
        lowerLid.style.transform = 'translateY(-18px)';

        trackedTimeout(() => {
          upperLid.style.transform = 'translateY(0)';
          lowerLid.style.transform = 'translateY(0)';

          trackedTimeout(() => {
            upperLid.style.transform = 'translateY(12px)';
            lowerLid.style.transform = 'translateY(-12px)';

            trackedTimeout(() => {
              upperLid.style.transform = 'translateY(0)';
              lowerLid.style.transform = 'translateY(0)';

              trackedTimeout(() => {
                if (eyeSvg) {
                  eyeSvg.style.opacity = '0';
                  eyeSvg.style.transform = 'scale(0.8)';
                }

                trackedTimeout(() => {
                  avatarText.style.opacity = '1';
                  avatarText.style.transform = 'scale(1)';

                  trackedTimeout(() => {
                    avatarText.style.transition = '';
                    avatarText.style.transform = '';
                    this.eyePokeActive = false;
                  }, 200);
                }, 150);
              }, 600);
            }, 150);
          }, 200);
        }, 100);
      }, 150);
    }, 100);
  }

  private triggerEyePoke(): void {
    if (this.eyePokeActive) return;
    this.eyePokeActive = true;

    this.deps.unlockAchievement('eye-poke');

    const avatar = document.getElementById('coachAvatar');
    const avatarText = document.getElementById('avatarText');

    if (!avatar || !avatarText) {
      this.eyePokeActive = false;
      return;
    }

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.eyePokeActive = false;
      return;
    }

    soundUI.play('click');

    if (!this.eyePokeElement) {
      this.eyePokeElement = document.createElement('div');
      this.eyePokeElement.className = 'poked-eye-container';
      this.eyePokeElement.style.cssText = getPokedEyeContainerCssText();
      this.eyePokeElement.appendChild(createPokedEyeSVG(this.deps.tokens));
      avatar.appendChild(this.eyePokeElement);
    }

    const eyeSvg = this.eyePokeElement.querySelector<SVGSVGElement>('.poked-eye-svg');
    const upperLid = this.eyePokeElement.querySelector<SVGEllipseElement>('.upper-lid');
    const lowerLid = this.eyePokeElement.querySelector<SVGEllipseElement>('.lower-lid');
    const eyeWhite = this.eyePokeElement.querySelector<SVGEllipseElement>('.eye-white');
    const pupil = this.eyePokeElement.querySelector<SVGCircleElement>('.eye-pupil');

    avatarText.style.transition = 'opacity 150ms ease, transform 150ms ease';
    avatarText.style.opacity = '0';
    avatarText.style.transform = 'scale(0.8)';

    this.deps.trackedTimeout(() => {
      if (!eyeSvg) return;
      eyeSvg.style.opacity = '1';
      eyeSvg.style.transform = 'scale(1)';

      this.deps.trackedTimeout(() => {
        if (eyeWhite) {
          eyeWhite.animate(
            [
              { rx: 22, ry: 22 },
              { rx: 25, ry: 28 },
              { rx: 22, ry: 22 },
            ],
            { duration: DURATION.STANDARD, easing: EASING.STANDARD }
          );
        }

        if (pupil) {
          pupil.animate([{ r: 7 }, { r: 5 }, { r: 7 }], {
            duration: DURATION.STANDARD,
            easing: EASING.STANDARD,
          });
        }

        this.deps.trackedTimeout(() => {
          if (upperLid && lowerLid) {
            this.runBlinkAndRestore(eyeSvg, upperLid, lowerLid, avatarText);
          }
        }, 300);
      }, 200);
    }, 150);
  }
}
