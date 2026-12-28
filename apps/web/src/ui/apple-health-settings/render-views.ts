/**
 * DOM view renderers for Apple Health Settings UI.
 *
 * @module ui/apple-health-settings/render-views
 */

import { t } from '../../i18n/index.js';
import {
  clearChildren,
  createElement,
  createIcon,
  formatDistance,
  formatMinutes,
  formatTime,
  type IconName,
} from './dom-helpers.js';
import type {
  ActivitySummary,
  AppleHealthStatus,
  AppleHealthSummary,
  HeartSummary,
  SleepSummary,
} from './types.js';

function createMetric(value: string, label: string): HTMLDivElement {
  const metric = createElement('div', { className: 'apple-health-settings__metric' });
  metric.appendChild(
    createElement('div', { className: 'apple-health-settings__metric-value', textContent: value })
  );
  metric.appendChild(
    createElement('div', { className: 'apple-health-settings__metric-label', textContent: label })
  );
  return metric;
}

function createMetricSection(
  iconName: IconName,
  title: string,
  items: Array<[string, string]>
): HTMLDivElement {
  const section = createElement('div', { className: 'apple-health-settings__section' });
  const header = createElement('div', { className: 'apple-health-settings__section-header' });
  const iconDiv = createElement('div', { className: 'apple-health-settings__section-icon' });
  const icon = createIcon(iconName);
  if (icon) iconDiv.appendChild(icon);
  header.appendChild(iconDiv);
  header.appendChild(
    createElement('h3', { className: 'apple-health-settings__section-title', textContent: title })
  );
  section.appendChild(header);

  const metrics = createElement('div', { className: 'apple-health-settings__metrics' });
  for (const [value, label] of items) {
    metrics.appendChild(createMetric(value, label));
  }
  section.appendChild(metrics);
  return section;
}

function renderSleepSection(sleep: SleepSummary): HTMLDivElement {
  const items: Array<[string, string]> = [[formatMinutes(sleep.asleep), 'Time Asleep']];
  if (sleep.deep) items.push([formatMinutes(sleep.deep), 'Deep Sleep']);
  if (sleep.rem) items.push([formatMinutes(sleep.rem), 'REM']);
  if (sleep.awake) items.push([formatMinutes(sleep.awake), 'Awake']);
  return createMetricSection('moon', 'Sleep', items);
}

function renderActivitySection(activity: ActivitySummary): HTMLDivElement {
  const items: Array<[string, string]> = [
    [`${Math.round(activity.activeEnergy)} kcal`, 'Active Calories'],
  ];
  if (activity.distance) items.push([formatDistance(activity.distance), 'Distance']);
  if (activity.exerciseMinutes) items.push([`${activity.exerciseMinutes}m`, 'Exercise']);
  if (activity.standHours) items.push([`${activity.standHours}h`, 'Stand Hours']);
  return createMetricSection('activity', 'Activity', items);
}

function renderHeartSection(heart: HeartSummary): HTMLDivElement {
  const items: Array<[string, string]> = [];
  if (heart.resting) items.push([`${heart.resting} bpm`, 'Resting HR']);
  if (heart.hrv) items.push([`${heart.hrv} ms`, 'HRV']);
  return createMetricSection('heart', 'Heart', items);
}

function renderStepsSection(steps: number): HTMLDivElement {
  const stepsSection = createElement('div', { className: 'apple-health-settings__section' });
  const stepsMetric = createElement('div', {
    className: 'apple-health-settings__metric apple-health-settings__metric--large',
  });

  const stepsIconDiv = createElement('div', { className: 'apple-health-settings__metric-icon' });
  const footIcon = createIcon('footprints');
  if (footIcon) stepsIconDiv.appendChild(footIcon);
  stepsMetric.appendChild(stepsIconDiv);

  const stepsContent = createElement('div');
  stepsContent.appendChild(
    createElement('div', {
      className: 'apple-health-settings__metric-value',
      textContent: steps.toLocaleString(),
    })
  );
  stepsContent.appendChild(
    createElement('div', {
      className: 'apple-health-settings__metric-label',
      textContent: 'Steps Today',
    })
  );
  stepsMetric.appendChild(stepsContent);
  stepsSection.appendChild(stepsMetric);
  return stepsSection;
}

export function renderNotConnectedView(content: Element): void {
  clearChildren(content);

  const notConnectedDiv = createElement('div', {
    className: 'apple-health-settings__not-connected',
  });

  const iconDiv = createElement('div', {
    className: 'apple-health-settings__not-connected-icon',
  });
  const heartIcon = createIcon('heart');
  if (heartIcon) iconDiv.appendChild(heartIcon);
  notConnectedDiv.appendChild(iconDiv);

  notConnectedDiv.appendChild(createElement('h3', { textContent: 'Connect Apple Health' }));
  notConnectedDiv.appendChild(
    createElement('p', {
      textContent:
        'Sync your health data from iPhone to get personalized insights about sleep, activity, and heart rate.',
    })
  );

  const instructions = createElement('div', {
    className: 'apple-health-settings__instructions',
  });
  instructions.appendChild(createElement('h4', { textContent: 'How to connect:' }));

  const ol = createElement('ol');
  const steps = [
    'Download the Ferni iOS app',
    'Open Settings in the app',
    'Tap "Connect Apple Health"',
    'Allow access to your health data',
    'Data will sync automatically',
  ];
  steps.forEach((step) => {
    ol.appendChild(createElement('li', { textContent: step }));
  });

  instructions.appendChild(ol);
  notConnectedDiv.appendChild(instructions);
  content.appendChild(notConnectedDiv);
}

export function renderConnectedView(
  content: Element,
  status: AppleHealthStatus,
  summary: AppleHealthSummary | null,
  handlers: { onRefresh: () => void; onDisconnect: () => void }
): void {
  clearChildren(content);

  const statusBar = createElement('div', { className: 'apple-health-settings__status' });
  const statusInfo = createElement('div', { className: 'apple-health-settings__status-info' });

  const statusIconDiv = createElement('div', { className: 'apple-health-settings__status-icon' });
  const phoneIcon = createIcon('smartphone');
  if (phoneIcon) statusIconDiv.appendChild(phoneIcon);
  statusInfo.appendChild(statusIconDiv);

  const statusText = createElement('div', { className: 'apple-health-settings__status-text' });
  statusText.appendChild(
    createElement('span', {
      className: 'apple-health-settings__device-name',
      textContent: status.deviceName ?? 'iPhone',
    })
  );
  statusText.appendChild(
    createElement('span', {
      className: 'apple-health-settings__last-sync',
      textContent: status.lastSync ? `Last sync: ${formatTime(status.lastSync)}` : 'Never synced',
    })
  );
  statusInfo.appendChild(statusText);
  statusBar.appendChild(statusInfo);

  const refreshBtn = createElement('button', {
    className: 'apple-health-settings__refresh',
    attributes: { 'aria-label': 'Refresh data' },
  });
  const refreshIcon = createIcon('refresh');
  if (refreshIcon) refreshBtn.appendChild(refreshIcon);
  refreshBtn.addEventListener('click', handlers.onRefresh);
  statusBar.appendChild(refreshBtn);
  content.appendChild(statusBar);

  if (!summary) {
    const noData = createElement('div', { className: 'apple-health-settings__no-data' });
    noData.textContent = t('ui.applehealthsettings.noHealthDataSynced');
    content.appendChild(noData);
  } else {
    if (summary.steps !== undefined) content.appendChild(renderStepsSection(summary.steps));
    if (summary.sleep) content.appendChild(renderSleepSection(summary.sleep));
    if (summary.activity) content.appendChild(renderActivitySection(summary.activity));
    if (summary.heart) content.appendChild(renderHeartSection(summary.heart));
    if (summary.mindfulMinutes) {
      content.appendChild(
        createMetricSection('brain', 'Mindfulness', [
          [`${summary.mindfulMinutes}m`, 'Mindful Minutes'],
        ])
      );
    }
  }

  const disconnectBtn = createElement('button', {
    className: 'apple-health-settings__disconnect',
  });
  const unlinkIcon = createIcon('unlink');
  if (unlinkIcon) disconnectBtn.appendChild(unlinkIcon);
  disconnectBtn.appendChild(createElement('span', { textContent: 'Disconnect Apple Health' }));
  disconnectBtn.addEventListener('click', handlers.onDisconnect);
  content.appendChild(disconnectBtn);
}

export function renderLoadingView(content: Element): void {
  clearChildren(content);

  const loadingDiv = createElement('div', { className: 'apple-health-settings__loading' });
  loadingDiv.appendChild(createElement('div', { className: 'apple-health-settings__spinner' }));
  loadingDiv.appendChild(createElement('p', { textContent: 'Loading...' }));
  content.appendChild(loadingDiv);
}
