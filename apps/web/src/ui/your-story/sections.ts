import { t } from '../../i18n/index.js';
import { timeOfDayGreeting } from '../../i18n/time-of-day.js';
import type { YourStoryData } from '../visualizations/index.js';
import { el, svg } from './dom.js';

export function buildHeader(data: YourStoryData, onClose: () => void): HTMLElement {
  const header = el('header', 'your-story__header');

  const top = el('div', 'your-story__header-top');
  const titleGroup = el('div');
  const title = el('h2', 'your-story__title');
  title.textContent = timeOfDayGreeting();
  const subtitle = el('p', 'your-story__subtitle');
  subtitle.textContent = t('yourStory.subtitle');
  titleGroup.appendChild(title);
  titleGroup.appendChild(subtitle);

  const closeBtn = el('button', 'your-story__close') as HTMLButtonElement;
  closeBtn.setAttribute('aria-label', t('yourStory.aria.close'));
  closeBtn.appendChild(svg('close'));
  closeBtn.addEventListener('click', onClose);

  top.appendChild(titleGroup);
  top.appendChild(closeBtn);
  header.appendChild(top);

  const stats = el('div', 'your-story__stats');
  const statItems = [
    { icon: 'calendar', value: data.analytics.daysTogether, label: t('yourStory.stats.daysTogether') },
    { icon: 'chat', value: data.analytics.conversations, label: t('yourStory.stats.conversations') },
    { icon: 'flame', value: data.analytics.streak, label: t('yourStory.stats.dayStreak') },
  ].filter((item) => item.value !== null);

  for (const item of statItems) {
    const stat = el('div', 'your-story__stat');
    stat.appendChild(svg(item.icon));
    const value = el('span', 'your-story__stat-value');
    value.textContent = String(item.value);
    const label = el('span', 'your-story__stat-label');
    label.textContent = item.label;
    stat.appendChild(value);
    stat.appendChild(label);
    stats.appendChild(stat);
  }
  header.appendChild(stats);

  const stage = el('div', 'your-story__stage');
  const stageInfo = el('div', 'your-story__stage-info');
  const stageName = el('span', 'your-story__stage-name');
  stageName.textContent = data.stage.name;
  const progressPercent = Math.round(data.stage.progress * 100);
  const stageTagline = el('span', 'your-story__stage-tagline');
  stageTagline.textContent = `${data.stage.tagline} · ${progressPercent}%`;
  stageInfo.appendChild(stageName);
  stageInfo.appendChild(stageTagline);
  const stageProgress = el('div', 'your-story__stage-progress');
  stageProgress.setAttribute('data-progress', `${progressPercent}%`);
  const stageBar = el('div', 'your-story__stage-bar');
  stageBar.style.width = `${progressPercent}%`;
  stageProgress.appendChild(stageBar);
  stage.appendChild(stageInfo);
  stage.appendChild(stageProgress);
  header.appendChild(stage);

  if (data.milestones.length > 0) {
    const milestones = el('div', 'your-story__milestones');
    for (const m of data.milestones.slice(0, 3)) {
      const badge = el('span', 'your-story__milestone');
      badge.title = m.name;
      badge.appendChild(svg('check'));
      badge.appendChild(document.createTextNode(m.name));
      milestones.appendChild(badge);
    }
    header.appendChild(milestones);
  }

  return header;
}

export function buildDemoBanner(): HTMLElement {
  const banner = el('div', 'your-story__demo-banner');
  banner.appendChild(svg('sparkles'));
  const p = el('p');
  p.textContent = t('yourStory.demo.banner');
  banner.appendChild(p);
  return banner;
}

export function buildSections(data: YourStoryData): HTMLElement {
  const sections = el('div', 'your-story__sections');
  sections.appendChild(buildCareSection());
  sections.appendChild(buildRightNowSection(data));
  sections.appendChild(buildGrowthSection(data));
  sections.appendChild(buildWorldSection(data));
  return sections;
}

function buildCareSection(): HTMLElement {
  const section = el('section', 'your-story__section');
  const title = el('h3', 'your-story__section-title');
  title.textContent = t('yourStory.sections.care');
  section.appendChild(title);

  const hero = el('div', 'your-story__hero-viz');
  hero.id = 'viz-actions-taken';
  hero.setAttribute('data-viz', 'actions-taken');

  const loading = el('div', 'your-story__care-loading');
  loading.innerHTML = `
      <div style="text-align: center; padding: var(--viz-space-breath, 1rem); color: var(--color-text-muted, #9a8f85);">
        <p>${t('yourStory.care.loading')}</p>
      </div>
    `;
  hero.appendChild(loading);
  section.appendChild(hero);

  const insight = el('p', 'your-story__insight');
  insight.id = 'care-insight';
  insight.textContent = t('yourStory.insights.care');
  section.appendChild(insight);

  return section;
}

function buildRightNowSection(data: YourStoryData): HTMLElement {
  const section = el('section', 'your-story__section');
  const title = el('h3', 'your-story__section-title');
  title.textContent = t('yourStory.sections.rightNow');
  section.appendChild(title);

  const hero = el('div', 'your-story__hero-viz');
  hero.id = 'viz-energy-rings';
  hero.setAttribute('data-viz', 'energy-rings');
  section.appendChild(hero);

  const row = el('div', 'your-story__viz-row');
  const mood = el('div', 'your-story__compact-viz');
  mood.id = 'viz-mood-calendar';
  mood.setAttribute('data-viz', 'mood-calendar');
  const burnout = el('div', 'your-story__compact-viz');
  burnout.id = 'viz-burnout-gauge';
  burnout.setAttribute('data-viz', 'burnout-gauge');
  row.appendChild(mood);
  row.appendChild(burnout);
  section.appendChild(row);

  const dominantMood = data.moodCalendar?.summary?.dominantMood;
  if (dominantMood) {
    const insight = el('p', 'your-story__insight');
    insight.textContent = t('yourStory.insights.moodSummary', { mood: dominantMood });
    section.appendChild(insight);
  }

  return section;
}

function buildGrowthSection(data: YourStoryData): HTMLElement {
  const section = el('section', 'your-story__section');
  const title = el('h3', 'your-story__section-title');
  title.textContent = t('yourStory.sections.yourGrowth');
  section.appendChild(title);

  const hero = el('div', 'your-story__hero-viz');
  hero.id = 'viz-life-timeline';
  hero.setAttribute('data-viz', 'life-timeline');
  section.appendChild(hero);

  const row = el('div', 'your-story__viz-row');
  const radar = el('div', 'your-story__compact-viz');
  radar.id = 'viz-growth-radar';
  radar.setAttribute('data-viz', 'growth-radar');
  const arcs = el('div', 'your-story__compact-viz');
  arcs.id = 'viz-emotional-arcs';
  arcs.setAttribute('data-viz', 'emotional-arcs');
  row.appendChild(radar);
  row.appendChild(arcs);
  section.appendChild(row);

  const chapter = data.lifeTimeline?.currentChapter?.title;
  const focus = data.growthRadar?.focusArea;
  if (chapter || focus) {
    const insight = el('p', 'your-story__insight');
    const key = chapter
      ? focus
        ? 'yourStory.insights.chapterFocus'
        : 'yourStory.insights.chapterOnly'
      : 'yourStory.insights.focusOnly';
    insight.textContent = t(key, { chapter: chapter ?? '', focus: focus ?? '' });
    section.appendChild(insight);
  }

  return section;
}

function buildWorldSection(data: YourStoryData): HTMLElement {
  const section = el('section', 'your-story__section');
  const title = el('h3', 'your-story__section-title');
  title.textContent = t('yourStory.sections.yourWorld');
  section.appendChild(title);

  const hero = el('div', 'your-story__hero-viz');
  hero.id = 'viz-relationship-network';
  hero.setAttribute('data-viz', 'relationship-network');
  section.appendChild(hero);

  const row = el('div', 'your-story__viz-row your-story__viz-row--stack');
  const loops = el('div', 'your-story__compact-viz');
  loops.id = 'viz-open-loops';
  loops.setAttribute('data-viz', 'open-loops');
  const preds = el('div', 'your-story__compact-viz');
  preds.id = 'viz-predictions';
  preds.setAttribute('data-viz', 'predictions');
  row.appendChild(loops);
  row.appendChild(preds);
  section.appendChild(row);

  const insight = el('p', 'your-story__insight');
  const active = data.relationshipNetwork?.activeConnections || 0;
  const open = data.openLoops?.totalOpen || 0;
  insight.textContent = t('yourStory.insights.connections', { active, open });
  section.appendChild(insight);

  return section;
}
