/**
 * Vibe Controller Header, Presets & Music Section Renderers
 *
 * @module vibe-controller/sections-presets-music
 */

import { DURATION } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import type { MusicAction } from '../vibe-controller.api.js';
import { createElement, createSvgIcon, ICONS } from './dom-helpers.js';
import { getActivityVibes, getPrimaryVibes } from './presets.js';
import type { LoadingState, VibePresetUI, VibeState } from './types.js';

export function renderHeader(onClose: () => void): HTMLElement {
  const header = createElement('div', { className: 'vibe-header' });

  const left = createElement('div', { className: 'vibe-header__left' });
  left.appendChild(
    createElement('span', { className: 'vibe-header__eyebrow' }, [
      t('vibe.eyebrow', 'Your Environment'),
    ])
  );
  left.appendChild(
    createElement('h2', { className: 'vibe-header__title' }, [t('vibe.title', 'Set the Vibe')])
  );
  header.appendChild(left);

  const closeBtn = createElement('button', {
    className: 'vibe-close',
    'aria-label': t('common.close', 'Close'),
  });
  closeBtn.appendChild(createSvgIcon(ICONS.close));
  closeBtn.addEventListener('click', onClose);
  header.appendChild(closeBtn);

  return header;
}

export interface PresetsRenderContext {
  state: VibeState;
  loadingState: LoadingState;
  activityVibesExpanded: boolean;
  onToggleActivityVibes: (expanded: boolean) => void;
  onActivatePreset: (preset: VibePresetUI) => Promise<void>;
}

export function renderPresets(ctx: PresetsRenderContext): HTMLElement {
  const wrapper = createElement('div', { className: 'vibe-presets-wrapper' });

  const primaryGrid = createElement('div', { className: 'vibe-presets' });
  for (const preset of getPrimaryVibes()) {
    const isActive = ctx.state.activePreset === preset.id;
    const isLoading = ctx.loadingState.activatingPreset === preset.id;
    const card = createElement('button', {
      className: `vibe-preset ${isActive ? 'vibe-preset--active' : ''} ${isLoading ? 'vibe-preset--loading' : ''}`,
      'aria-label': `${preset.name}: ${preset.description}`,
      'data-preset': preset.id,
    });

    const icon = createElement('div', { className: 'vibe-preset__icon' });
    icon.appendChild(createSvgIcon(preset.icon));
    card.appendChild(icon);
    card.appendChild(createElement('span', { className: 'vibe-preset__name' }, [preset.name]));

    card.addEventListener('click', () => {
      void ctx.onActivatePreset(preset);
    });
    primaryGrid.appendChild(card);
  }
  wrapper.appendChild(primaryGrid);

  let expanded = ctx.activityVibesExpanded;
  const moreVibesLabel = expanded
    ? t('vibe.fewerVibes', 'Fewer vibes')
    : t('vibe.moreVibes', 'More vibes');

  const moreToggle = createElement('button', {
    className: `vibe-more-toggle ${expanded ? 'vibe-more-toggle--expanded' : ''}`,
    'aria-expanded': expanded ? 'true' : 'false',
  });
  moreToggle.appendChild(document.createTextNode(moreVibesLabel));
  moreToggle.appendChild(createSvgIcon(ICONS.chevronDown));
  wrapper.appendChild(moreToggle);

  const activityGrid = createElement('div', {
    className: `vibe-activity-grid ${expanded ? 'vibe-activity-grid--visible' : ''}`,
  });

  for (const preset of getActivityVibes()) {
    const isActive = ctx.state.activePreset === preset.id;
    const isLoading = ctx.loadingState.activatingPreset === preset.id;
    const card = createElement('button', {
      className: `vibe-activity ${isActive ? 'vibe-activity--active' : ''} ${isLoading ? 'vibe-activity--loading' : ''}`,
      'aria-label': `${preset.name}: ${preset.description}`,
      'data-preset': preset.id,
    });

    const icon = createElement('div', { className: 'vibe-activity__icon' });
    icon.appendChild(createSvgIcon(preset.icon));
    card.appendChild(icon);
    card.appendChild(createElement('span', { className: 'vibe-activity__name' }, [preset.name]));

    card.addEventListener('click', () => {
      void ctx.onActivatePreset(preset);
    });
    activityGrid.appendChild(card);
  }
  wrapper.appendChild(activityGrid);

  moreToggle.addEventListener('click', () => {
    expanded = !expanded;
    ctx.onToggleActivityVibes(expanded);
    activityGrid.classList.toggle('vibe-activity-grid--visible', expanded);
    moreToggle.classList.toggle('vibe-more-toggle--expanded', expanded);
    moreToggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');

    const firstChild = moreToggle.firstChild;
    if (firstChild) {
      firstChild.textContent = expanded
        ? t('vibe.fewerVibes', 'Fewer vibes')
        : t('vibe.moreVibes', 'More vibes');
    }
  });

  return wrapper;
}

export function renderMusicSection(
  state: VibeState,
  loadingState: LoadingState,
  onControlMusic: (action: MusicAction, volume?: number) => void
): HTMLElement {
  const section = createElement('div', { className: 'vibe-section' });

  const header = createElement('div', { className: 'vibe-section__header' });
  const iconWrapper = createElement('div', { className: 'vibe-section__icon' });
  iconWrapper.appendChild(createSvgIcon(ICONS.music));
  header.appendChild(iconWrapper);
  header.appendChild(
    createElement('h3', { className: 'vibe-section__title' }, [t('vibe.music.title', 'Music')])
  );
  header.appendChild(
    createElement(
      'span',
      {
        className: `vibe-section__status ${state.music.playing ? 'vibe-section__status--connected' : ''}`,
      },
      [
        state.music.playing
          ? t('vibe.music.playing', 'Playing')
          : t('vibe.music.paused', 'Paused'),
      ]
    )
  );
  section.appendChild(header);

  const music = createElement('div', { className: 'vibe-music' });
  const nowPlaying = createElement('div', { className: 'vibe-music__now-playing' });

  const cover = createElement('div', { className: 'vibe-music__cover' });
  cover.appendChild(createSvgIcon(ICONS.music));
  nowPlaying.appendChild(cover);

  const info = createElement('div', { className: 'vibe-music__info' });
  info.appendChild(
    createElement('div', { className: 'vibe-music__track' }, [
      state.music.track || t('vibe.music.chooseVibe', 'Choose a vibe to start music'),
    ])
  );
  info.appendChild(
    createElement('div', { className: 'vibe-music__artist' }, [
      state.music.artist || t('vibe.music.askFerni', 'Or ask Ferni to play something'),
    ])
  );
  nowPlaying.appendChild(info);

  const controls = createElement('div', { className: 'vibe-music__controls' });
  const playBtn = createElement('button', {
    className: 'vibe-music__btn',
    'aria-label': state.music.playing
      ? t('vibe.music.pause', 'Pause')
      : t('vibe.music.play', 'Play'),
  });
  playBtn.appendChild(createSvgIcon(state.music.playing ? ICONS.pause : ICONS.play));
  playBtn.addEventListener('click', () =>
    onControlMusic(state.music.playing ? 'pause' : 'resume')
  );
  controls.appendChild(playBtn);

  const skipBtn = createElement('button', {
    className: 'vibe-music__btn vibe-music__btn--secondary',
    'aria-label': t('vibe.music.skip', 'Skip'),
  });
  skipBtn.appendChild(createSvgIcon(ICONS.skipForward));
  skipBtn.addEventListener('click', () => onControlMusic('skip'));
  controls.appendChild(skipBtn);

  nowPlaying.appendChild(controls);
  music.appendChild(nowPlaying);

  const volumeControl = createElement('div', {
    className: `vibe-control ${loadingState.adjustingVolume ? 'vibe-control--loading' : ''}`,
  });
  volumeControl.appendChild(
    createElement('span', { className: 'vibe-control__label' }, [t('vibe.volume', 'Volume')])
  );

  const volumeSlider = createElement('input', {
    className: 'vibe-control__slider',
    type: 'range',
    min: '0',
    max: '100',
    value: String(state.music.volume),
    'aria-label': t('vibe.volume', 'Volume'),
  });

  const volumeValue = createElement('span', { className: 'vibe-control__value' }, [
    `${state.music.volume}%`,
  ]);

  let volumeTimeout: ReturnType<typeof setTimeout> | null = null;
  volumeSlider.addEventListener('input', () => {
    state.music.volume = parseInt(volumeSlider.value, 10);
    volumeValue.textContent = `${state.music.volume}%`;
    if (volumeTimeout) clearTimeout(volumeTimeout);
    volumeTimeout = setTimeout(() => {
      onControlMusic('volume', state.music.volume);
    }, DURATION.FAST);
  });

  volumeControl.appendChild(volumeSlider);
  volumeControl.appendChild(volumeValue);
  music.appendChild(volumeControl);

  section.appendChild(music);
  return section;
}
