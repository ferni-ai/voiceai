/**
 * Dynamic SVG scene, star, constellation, and snow builders for Winter Solstice UI.
 *
 * @module ui/winter-solstice/scene-svg
 */

import type { MountainLayer, Star } from './types.js';

function generateMountainPath(
  width: number,
  height: number,
  peaks: number,
  roughness: number,
  baseY: number
): string {
  const points: string[] = [`M0,${height}`];
  const peakWidth = width / peaks;

  for (let i = 0; i <= peaks; i++) {
    const x = i * peakWidth;
    const peakHeight = baseY + (Math.random() - 0.5) * roughness;
    const variation = (Math.random() - 0.5) * 30;

    if (i === 0) {
      points.push(`L${x},${peakHeight}`);
    } else {
      const cpX = x - peakWidth / 2;
      const cpY = peakHeight + variation;
      points.push(`Q${cpX},${cpY} ${x},${peakHeight + Math.random() * 20}`);
    }
  }

  points.push(`L${width},${height} Z`);
  return points.join(' ');
}

export function createSceneSVG(): string {
  const width = 1920;
  const height = 1080;

  const mountains: MountainLayer[] = [
    { path: generateMountainPath(width, height, 6, 150, 450), color: 'var(--solstice-mountain-far)', translateY: 0 },
    { path: generateMountainPath(width, height, 8, 120, 500), color: 'var(--solstice-mountain-mid)', translateY: 20 },
    { path: generateMountainPath(width, height, 10, 100, 580), color: 'var(--solstice-mountain-near)', translateY: 40 },
  ];

  return `
    <svg class="solstice-scene" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid slice">
      <defs>
        <!-- Aurora gradient -->
        <linearGradient id="auroraGradient" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="var(--color-ferni)" stop-opacity="0">
            <animate attributeName="stop-opacity" values="0;0.3;0" dur="8s" repeatCount="indefinite"/>
          </stop>
          <stop offset="50%" stop-color="var(--persona-peter)" stop-opacity="0">
            <animate attributeName="stop-opacity" values="0;0.4;0" dur="8s" begin="1s" repeatCount="indefinite"/>
          </stop>
          <stop offset="100%" stop-color="var(--persona-alex)" stop-opacity="0">
            <animate attributeName="stop-opacity" values="0;0.3;0" dur="8s" begin="2s" repeatCount="indefinite"/>
          </stop>
        </linearGradient>

        <!-- Sky gradient - dawn to day -->
        <linearGradient id="skyGradient" x1="0%" y1="100%" x2="0%" y2="0%">
          <stop offset="0%" stop-color="var(--solstice-horizon)" class="sky-horizon"/>
          <stop offset="40%" stop-color="var(--solstice-sky-mid)" class="sky-mid"/>
          <stop offset="100%" stop-color="var(--solstice-sky-top)" class="sky-top"/>
        </linearGradient>

        <!-- Sun glow -->
        <radialGradient id="sunGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="var(--solstice-sun-core)" stop-opacity="1"/>
          <stop offset="30%" stop-color="var(--solstice-sun-mid)" stop-opacity="0.8"/>
          <stop offset="70%" stop-color="var(--solstice-sun-outer)" stop-opacity="0.3"/>
          <stop offset="100%" stop-color="var(--solstice-sun-outer)" stop-opacity="0"/>
        </radialGradient>

        <!-- Star glow filter -->
        <filter id="starGlow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="2" result="blur"/>
          <feMerge>
            <feMergeNode in="blur"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>

        <!-- Mountain fog -->
        <linearGradient id="fogGradient" x1="0%" y1="100%" x2="0%" y2="0%">
          <stop offset="0%" stop-color="var(--solstice-fog)" stop-opacity="0.6"/>
          <stop offset="100%" stop-color="var(--solstice-fog)" stop-opacity="0"/>
        </linearGradient>
      </defs>

      <!-- Sky -->
      <rect class="sky-layer" width="100%" height="100%" fill="url(#skyGradient)"/>

      <!-- Aurora borealis -->
      <g class="aurora-layer" opacity="0">
        <ellipse cx="960" cy="200" rx="800" ry="150" fill="url(#auroraGradient)"/>
        <ellipse cx="700" cy="250" rx="500" ry="100" fill="url(#auroraGradient)" opacity="0.5"/>
      </g>

      <!-- Stars container -->
      <g class="stars-layer"></g>

      <!-- Constellation container (memories) -->
      <g class="constellation-layer"></g>

      <!-- Sun -->
      <g class="sun-layer" transform="translate(960, 900)">
        <circle class="sun-glow" r="200" fill="url(#sunGlow)" opacity="0.8"/>
        <circle class="sun-core" r="60" fill="var(--solstice-sun-core)"/>
      </g>

      <!-- Mountains -->
      ${mountains.map((m, i) => `
        <g class="mountain-layer mountain-${i}" transform="translate(0, ${m.translateY})">
          <path d="${m.path}" fill="${m.color}"/>
        </g>
      `).join('')}

      <!-- Fog layer -->
      <rect class="fog-layer" y="600" width="100%" height="480" fill="url(#fogGradient)" opacity="0"/>

      <!-- Snow particles -->
      <g class="snow-layer"></g>
    </svg>
  `;
}

export function createStar(star: Star): SVGElement {
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.classList.add('solstice-star');
  g.setAttribute('transform', `translate(${star.x}, ${star.y})`);
  g.style.opacity = '0';

  const starPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  const s = star.size;
  starPath.setAttribute('d', `
    M0,${-s} L${s * 0.3},${-s * 0.3} L${s},0 L${s * 0.3},${s * 0.3}
    L0,${s} L${-s * 0.3},${s * 0.3} L${-s},0 L${-s * 0.3},${-s * 0.3} Z
  `);
  starPath.setAttribute('fill', 'var(--solstice-star)');
  starPath.setAttribute('filter', 'url(#starGlow)');
  g.appendChild(starPath);

  if (star.label) {
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('y', String(s + 20));
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('fill', 'var(--solstice-star-label)');
    text.setAttribute('font-size', '14');
    text.setAttribute('font-family', 'var(--font-body)');
    text.setAttribute('opacity', '0.8');
    text.textContent = star.label;
    g.appendChild(text);
  }

  return g;
}

export function createConstellationLines(stars: Star[]): SVGElement {
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.classList.add('constellation-lines');

  if (stars.length < 2) return g;

  for (let i = 0; i < stars.length - 1; i++) {
    const starCurrent = stars[i];
    const starNext = stars[i + 1];
    if (!starCurrent || !starNext) continue;
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', String(starCurrent.x));
    line.setAttribute('y1', String(starCurrent.y));
    line.setAttribute('x2', String(starNext.x));
    line.setAttribute('y2', String(starNext.y));
    line.setAttribute('stroke', 'var(--solstice-constellation)');
    line.setAttribute('stroke-width', '1');
    line.setAttribute('stroke-dasharray', '4 4');
    line.setAttribute('opacity', '0');
    g.appendChild(line);
  }

  return g;
}

export function createSnowParticles(count: number): SVGElement[] {
  const particles: SVGElement[] = [];

  for (let i = 0; i < count; i++) {
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.classList.add('snow-particle');
    circle.setAttribute('cx', String(Math.random() * 1920));
    circle.setAttribute('cy', String(Math.random() * -200));
    circle.setAttribute('r', String(1 + Math.random() * 2));
    circle.setAttribute('fill', 'var(--solstice-snow)');
    circle.setAttribute('opacity', String(0.3 + Math.random() * 0.5));
    particles.push(circle);
  }

  return particles;
}
