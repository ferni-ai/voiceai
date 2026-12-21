import { t } from '../../i18n/index.js';

export function el(tag: string, className?: string): HTMLElement {
  const element = document.createElement(tag);
  if (className) element.className = className;
  return element;
}

export function svg(iconName: string): SVGElement {
  const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svgEl.setAttribute('width', '20');
  svgEl.setAttribute('height', '20');
  svgEl.setAttribute('viewBox', '0 0 24 24');
  svgEl.setAttribute('fill', 'none');
  svgEl.setAttribute('stroke', 'currentColor');
  svgEl.setAttribute('stroke-width', '1.5');

  const paths: Record<string, string[]> = {
    close: ['M18 6L6 18', 'M6 6L18 18'],
    calendar: ['M3 4h18v18H3z', 'M16 2v4', 'M8 2v4', 'M3 10h18'],
    chat: [
      'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z',
    ],
    flame: [
      'M12 22c4-2.5 6-5.5 6-9 0-3-1.5-4.5-3-6-1.5-1.5-3-3-3-6 0 3-1.5 4.5-3 6s-3 3-3 6c0 3.5 2 6.5 6 9z',
    ],
    check: ['M9 12l2 2 4-4'],
    sparkles: [
      'M12 2v4',
      'M12 18v4',
      'M4.93 4.93l2.83 2.83',
      'M16.24 16.24l2.83 2.83',
      'M2 12h4',
      'M18 12h4',
      'M4.93 19.07l2.83-2.83',
      'M16.24 7.76l2.83-2.83',
    ],
  };

  const iconPaths = paths[iconName] || [];
  for (const d of iconPaths) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svgEl.appendChild(path);
  }

  if (iconName === 'check') {
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '10');
    svgEl.insertBefore(circle, svgEl.firstChild);
  }

  return svgEl;
}

export function buildLoadingSkeleton(): HTMLElement {
  const skeleton = el('div', 'your-story__skeleton');

  const headerSkel = el('div', 'your-story__skeleton-header');
  headerSkel.appendChild(el('div', 'your-story__skeleton-line your-story__skeleton-line--title'));
  headerSkel.appendChild(el('div', 'your-story__skeleton-line your-story__skeleton-line--subtitle'));

  const statsSkel = el('div', 'your-story__skeleton-stats');
  for (let i = 0; i < 3; i++) {
    statsSkel.appendChild(el('div', 'your-story__skeleton-stat'));
  }
  headerSkel.appendChild(statsSkel);

  const stageSkel = el('div', 'your-story__skeleton-stage');
  stageSkel.appendChild(el('div', 'your-story__skeleton-line your-story__skeleton-line--short'));
  stageSkel.appendChild(el('div', 'your-story__skeleton-progress'));
  headerSkel.appendChild(stageSkel);

  skeleton.appendChild(headerSkel);

  for (let i = 0; i < 3; i++) {
    const sectionSkel = el('div', 'your-story__skeleton-section');
    sectionSkel.appendChild(
      el('div', 'your-story__skeleton-line your-story__skeleton-line--section-title')
    );

    const vizGridSkel = el('div', 'your-story__skeleton-viz-grid');
    for (let j = 0; j < 4; j++) {
      vizGridSkel.appendChild(el('div', 'your-story__skeleton-viz-card'));
    }
    sectionSkel.appendChild(vizGridSkel);
    skeleton.appendChild(sectionSkel);
  }

  const loadingText = el('div', 'your-story__loading-text');
  loadingText.textContent = t('yourStory.loading');
  skeleton.appendChild(loadingText);

  return skeleton;
}
