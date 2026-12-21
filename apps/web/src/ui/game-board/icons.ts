import type { GameType } from './types.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function createBaseSvg(strokeWidth = '2', linejoin?: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', strokeWidth);
  svg.setAttribute('stroke-linecap', 'round');
  if (linejoin) svg.setAttribute('stroke-linejoin', linejoin);
  return svg;
}

function addLine(
  svg: SVGSVGElement,
  x1: string,
  y1: string,
  x2: string,
  y2: string
): void {
  const line = document.createElementNS(SVG_NS, 'line');
  line.setAttribute('x1', x1);
  line.setAttribute('y1', y1);
  line.setAttribute('x2', x2);
  line.setAttribute('y2', y2);
  svg.appendChild(line);
}

function addCircle(svg: SVGSVGElement, cx: string, cy: string, r: string): void {
  const circle = document.createElementNS(SVG_NS, 'circle');
  circle.setAttribute('cx', cx);
  circle.setAttribute('cy', cy);
  circle.setAttribute('r', r);
  svg.appendChild(circle);
}

function addPath(svg: SVGSVGElement, d: string): void {
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  svg.appendChild(path);
}

export function createXIcon(): SVGSVGElement {
  const svg = createBaseSvg('3');
  addLine(svg, '18', '6', '6', '18');
  addLine(svg, '6', '6', '18', '18');
  return svg;
}

export function createOIcon(): SVGSVGElement {
  const svg = createBaseSvg('3');
  addCircle(svg, '12', '12', '8');
  return svg;
}

export function createCheckIcon(): SVGSVGElement {
  const svg = createBaseSvg('2');
  const polyline = document.createElementNS(SVG_NS, 'polyline');
  polyline.setAttribute('points', '20 6 9 17 4 12');
  svg.appendChild(polyline);
  return svg;
}

export function createCloseIcon(): SVGSVGElement {
  const svg = createBaseSvg('2');
  addLine(svg, '18', '6', '6', '18');
  addLine(svg, '6', '6', '18', '18');
  return svg;
}

export function createQuestionIcon(): SVGSVGElement {
  const svg = createBaseSvg('2');
  addCircle(svg, '12', '12', '10');
  addPath(svg, 'M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3');
  addLine(svg, '12', '17', '12.01', '17');
  return svg;
}

export function createLinkIcon(): SVGSVGElement {
  const svg = createBaseSvg('2');
  addPath(svg, 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71');
  addPath(svg, 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71');
  return svg;
}

export function createBookIcon(): SVGSVGElement {
  const svg = createBaseSvg('2');
  addPath(svg, 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20');
  addPath(svg, 'M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z');
  return svg;
}

export function createTrophyIcon(): SVGSVGElement {
  const svg = createBaseSvg('2');
  const paths = [
    'M6 9H4.5a2.5 2.5 0 0 1 0-5H6',
    'M18 9h1.5a2.5 2.5 0 0 0 0-5H18',
    'M4 22h16',
    'M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22',
    'M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22',
    'M18 2H6v7a6 6 0 0 0 12 0V2Z',
  ];
  for (const d of paths) addPath(svg, d);
  return svg;
}

export function createStarIcon(): SVGSVGElement {
  const svg = createBaseSvg('2', 'round');
  addPath(
    svg,
    'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z'
  );
  return svg;
}

export function createDisconnectIcon(): SVGSVGElement {
  const svg = createBaseSvg('2', 'round');
  addCircle(svg, '12', '12', '10');
  addLine(svg, '15', '9', '9', '15');
  addLine(svg, '9', '9', '15', '15');
  return svg;
}

export function createWarningIcon(): SVGSVGElement {
  const svg = createBaseSvg('2', 'round');
  addPath(
    svg,
    'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z'
  );
  addLine(svg, '12', '9', '12', '13');
  addLine(svg, '12', '17', '12.01', '17');
  return svg;
}

export function createPauseIcon(): SVGSVGElement {
  const svg = createBaseSvg('2', 'round');
  addCircle(svg, '12', '12', '10');
  addLine(svg, '10', '15', '10', '9');
  addLine(svg, '14', '15', '14', '9');
  return svg;
}

export function getGameIcon(gameType: GameType | null): SVGSVGElement | null {
  if (!gameType) return null;

  switch (gameType) {
    case 'tic-tac-toe':
      return createXIcon();
    case '20-questions':
    case 'would-you-rather':
      return createQuestionIcon();
    case 'word-association':
    case 'three-word-day':
    case 'one-word-checkin':
      return createLinkIcon();
    case 'story-builder':
    case 'headline-writer':
      return createBookIcon();
    case 'emoji-story':
    case 'fortune-cookie':
    case 'tiny-win-tracker':
    case 'values-card-sort':
      return createStarIcon();
    default:
      return null;
  }
}
