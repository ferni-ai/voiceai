/**
 * Webhook Settings DOM & SVG Helpers
 *
 * Safe DOM element creation utilities and Lucide-style SVG icon definitions
 * for the Webhook Settings panel.
 *
 * @module webhook-settings/dom-helpers
 */

export function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string>,
  children?: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (key === 'className') {
        el.className = value;
      } else {
        el.setAttribute(key, value);
      }
    }
  }
  if (children) {
    for (const child of children) {
      if (typeof child === 'string') {
        el.appendChild(document.createTextNode(child));
      } else {
        el.appendChild(child);
      }
    }
  }
  return el;
}

export function createSvgIcon(pathD: string, viewBox = '0 0 24 24'): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');

  const paths = pathD.split('|');
  for (const d of paths) {
    if (d.startsWith('L:')) {
      // Line element: L:x1,y1,x2,y2
      const coords = d.split(':')[1];
      if (!coords) continue;
      const [x1, y1, x2, y2] = coords.split(',');
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', x1 ?? '0');
      line.setAttribute('y1', y1 ?? '0');
      line.setAttribute('x2', x2 ?? '0');
      line.setAttribute('y2', y2 ?? '0');
      svg.appendChild(line);
    } else if (d.startsWith('P:')) {
      // Polyline: P:points
      const points = d.split(':')[1];
      if (!points) continue;
      const polyline = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      polyline.setAttribute('points', points);
      svg.appendChild(polyline);
    } else if (d.startsWith('R:')) {
      // Rect: R:x,y,w,h,rx,ry
      const coords = d.split(':')[1];
      if (!coords) continue;
      const [x, y, w, h, rx, ry] = coords.split(',');
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rect.setAttribute('x', x ?? '0');
      rect.setAttribute('y', y ?? '0');
      rect.setAttribute('width', w ?? '0');
      rect.setAttribute('height', h ?? '0');
      if (rx) rect.setAttribute('rx', rx);
      if (ry) rect.setAttribute('ry', ry);
      svg.appendChild(rect);
    } else if (d.startsWith('C:')) {
      // Circle: C:cx,cy,r
      const coords = d.split(':')[1];
      if (!coords) continue;
      const [cx, cy, r] = coords.split(',');
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', cx ?? '0');
      circle.setAttribute('cy', cy ?? '0');
      circle.setAttribute('r', r ?? '0');
      svg.appendChild(circle);
    } else {
      // Path element
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    }
  }
  return svg;
}

// Icon definitions using our safe format
export const ICON_PATHS = {
  close: 'L:18,6,6,18|L:6,6,18,18',
  check: 'P:20 6 9 17 4 12',
  plus: 'L:12,5,12,19|L:5,12,19,12',
  trash: 'P:3 6 5 6 21 6|M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
  edit: 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7|M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z',
  play: 'M5 3l14 9-14 9V3z',
  link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71|M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  key: 'M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4',
  copy: 'R:9,9,13,13,2,2|M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  zap: 'M13 2L3 14h9l-1 8 10-12h-9l1-8z',
  home: 'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
};
