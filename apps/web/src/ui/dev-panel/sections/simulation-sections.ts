/**
 * Dev Panel Waveform, Loading, Streaks, Network, Storage & Ambient/Weather Sections
 */

import { circadianManager } from '../../../services/circadian-manager.js';
import { getCurrentSeason, getCurrentWeather } from '../../weather-effects.ui.js';
import { ICONS } from '../icons.js';

function renderWaveformLoadingStreakSections(): string {
  return `
      <!-- Waveform Testing -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.music} Waveform States</h3>
        <p class="dev-section__desc">Test waveform visualization states</p>
        <div class="dev-subsection">
          <span class="dev-label">Waveform Mode</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Idle" class="dev-expression-btn dev-expression-btn--waveform" data-waveform="idle" title="Idle state">${ICONS.sleepy} Idle</button>
            <button aria-label="Listening" class="dev-expression-btn dev-expression-btn--waveform" data-waveform="listening" title="Listening state">${ICONS.mic} Listening</button>
            <button aria-label="Volume" class="dev-expression-btn dev-expression-btn--waveform" data-waveform="speaking-low" title="Low intensity speaking">${ICONS.volumeLow} Speaking Low</button>
            <button aria-label="Volume" class="dev-expression-btn dev-expression-btn--waveform" data-waveform="speaking-med" title="Medium intensity speaking">${ICONS.volumeHigh} Speaking Med</button>
            <button aria-label="Volume" class="dev-expression-btn dev-expression-btn--waveform" data-waveform="speaking-high" title="High intensity speaking">${ICONS.speaker} Speaking High</button>
            <button aria-label="Thinking" class="dev-expression-btn dev-expression-btn--waveform" data-waveform="thinking" title="Thinking state">${ICONS.thinking} Thinking</button>
          </div>
        </div>
      </section>

      <!-- Loading & Skeleton States -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.refresh} Loading States</h3>
        <p class="dev-section__desc">Test skeleton loaders and loading indicators</p>
        <div class="dev-subsection">
          <span class="dev-label">Loading UI</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Avatar skeleton" class="dev-expression-btn dev-expression-btn--loading" data-loading="skeleton-avatar" title="Avatar skeleton">${ICONS.user} Avatar Skeleton</button>
            <button aria-label="Team skeleton" class="dev-expression-btn dev-expression-btn--loading" data-loading="skeleton-team" title="Team skeleton">${ICONS.users} Team Skeleton</button>
            <button aria-label="Spinner" class="dev-expression-btn dev-expression-btn--loading" data-loading="spinner" title="Show spinner">${ICONS.hourglass} Spinner</button>
            <button aria-label="Confirm" class="dev-expression-btn dev-expression-btn--loading" data-loading="clear" title="Clear loading states">${ICONS.check} Clear All</button>
          </div>
        </div>
      </section>

      <!-- Streak Celebrations -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.sparkles} Streak Milestones</h3>
        <p class="dev-section__desc">Test all streak celebration levels</p>
        <div class="dev-subsection">
          <span class="dev-label">Streak Days</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="3 Days" class="dev-expression-btn dev-expression-btn--streak" data-streak="3" title="3-day streak">${ICONS.activity} 3 Days</button>
            <button aria-label="7 Days" class="dev-expression-btn dev-expression-btn--streak" data-streak="7" title="7-day streak">${ICONS.activity} 7 Days</button>
            <button aria-label="14 Days" class="dev-expression-btn dev-expression-btn--streak" data-streak="14" title="14-day streak">${ICONS.calendar} 14 Days</button>
            <button aria-label="30 Days" class="dev-expression-btn dev-expression-btn--streak" data-streak="30" title="30-day streak">${ICONS.moon} 30 Days</button>
            <button aria-label="60 Days" class="dev-expression-btn dev-expression-btn--streak" data-streak="60" title="60-day streak">${ICONS.star} 60 Days</button>
            <button aria-label="90 Days" class="dev-expression-btn dev-expression-btn--streak" data-streak="90" title="90-day streak">${ICONS.trophy} 90 Days</button>
            <button aria-label="365 Days!" class="dev-expression-btn dev-expression-btn--streak" data-streak="365" title="365-day streak">${ICONS.crown} 365 Days!</button>
          </div>
        </div>
      </section>
  `;
}

function renderNetworkStorageAmbientSections(): string {
  const currentWeather = getCurrentWeather();
  const currentPeriod = circadianManager.getCurrentPeriod();
  const storageCount = Object.keys(localStorage).filter((k) => k.startsWith('ferni')).length;

  return `
      <!-- Network Simulation -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.zap} Network Simulation</h3>
        <p class="dev-section__desc">Simulate network conditions</p>
        <div class="dev-subsection">
          <span class="dev-label">Connection Quality & Latency</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Excellent" class="dev-expression-btn dev-expression-btn--network" data-network="excellent" title="Excellent connection">${ICONS.signalStrength} Excellent</button>
            <button aria-label="Good" class="dev-expression-btn dev-expression-btn--network" data-network="good" title="Good connection">${ICONS.signalStrength} Good</button>
            <button aria-label="Poor" class="dev-expression-btn dev-expression-btn--network" data-network="poor" title="Poor connection">${ICONS.signalStrength} Poor</button>
            <button aria-label="Offline" class="dev-expression-btn dev-expression-btn--network" data-network="offline" title="Offline mode">${ICONS.xCircle} Offline</button>
            <button aria-label="0ms" class="dev-expression-btn dev-expression-btn--latency" data-latency="0" title="No latency">${ICONS.zap} 0ms</button>
            <button aria-label="200ms" class="dev-expression-btn dev-expression-btn--latency" data-latency="200" title="200ms latency">${ICONS.turtle} 200ms</button>
            <button aria-label="500ms" class="dev-expression-btn dev-expression-btn--latency" data-latency="500" title="500ms latency">${ICONS.sloth} 500ms</button>
            <button aria-label="1000ms" class="dev-expression-btn dev-expression-btn--latency" data-latency="1000" title="1s latency">${ICONS.snail} 1000ms</button>
          </div>
        </div>
      </section>

      <!-- Storage & Data -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.unlock} Storage & Data</h3>
        <p class="dev-section__desc">View and manage app storage</p>
        <div class="dev-storage-info" id="dev-storage-info">
          <div class="dev-storage-item">
            <span class="dev-storage-key">localStorage items:</span>
            <span class="dev-storage-value" id="storage-count">${storageCount}</span>
          </div>
        </div>
        <div class="dev-subsection">
          <span class="dev-label">Actions</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="View Storage" class="dev-expression-btn dev-expression-btn--storage" data-storage="view" title="View all storage">${ICONS.eye} View Storage</button>
            <button aria-label="Clear Cache" class="dev-expression-btn dev-expression-btn--storage" data-storage="clear-cache" title="Clear cache">${ICONS.brush} Clear Cache</button>
            <button aria-label="Clear Marketplace" class="dev-expression-btn dev-expression-btn--storage" data-storage="clear-marketplace" title="Clear installed marketplace agents">${ICONS.store} Clear Marketplace</button>
            <button aria-label="Clear ALL" class="dev-expression-btn dev-expression-btn--storage" data-storage="clear-all" title="Clear ALL data (careful!)">${ICONS.alertTriangle} Clear ALL</button>
            <button aria-label="Upload" class="dev-expression-btn dev-expression-btn--storage" data-storage="export" title="Export storage to console">${ICONS.upload} Export</button>
          </div>
        </div>
      </section>

      <!-- Ambient, Weather, Circadian & Warmth -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.sparkles} Ambient Effects</h3>
        <p class="dev-section__desc">Toggle ambient backgrounds, weather, circadian & warmth</p>
        <div class="dev-subsection">
          <span class="dev-label">Effects & Avatar Weather (${getCurrentSeason()})</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Particles" class="dev-expression-btn dev-expression-btn--ambient" data-ambient="particles" title="Toggle particles">${ICONS.sparkles} Particles</button>
            <button aria-label="Ambient Glow" class="dev-expression-btn dev-expression-btn--ambient" data-ambient="glow" title="Toggle ambient glow">${ICONS.star} Ambient Glow</button>
            <button aria-label="Aurora" class="dev-expression-btn dev-expression-btn--ambient" data-ambient="aurora" title="Toggle aurora">${ICONS.aurora} Aurora</button>
            <button aria-label="All Off" class="dev-expression-btn dev-expression-btn--ambient" data-ambient="off" title="Turn off all effects">${ICONS.ban} All Off</button>
            <button aria-label="Seasonal Moment" class="dev-expression-btn dev-expression-btn--weather dev-expression-btn--primary" data-weather="moment" title="Play brief seasonal moment">${ICONS.sparkles} Seasonal Moment</button>
            <button class="dev-expression-btn dev-expression-btn--weather ${currentWeather === 'snow' ? 'active' : ''}" data-weather="snow" title="Snow around avatar">${ICONS.snowflake}</button>
            <button class="dev-expression-btn dev-expression-btn--weather ${currentWeather === 'rain' ? 'active' : ''}" data-weather="rain" title="Rain">${ICONS.cloudRain}</button>
            <button class="dev-expression-btn dev-expression-btn--weather ${currentWeather === 'leaves' ? 'active' : ''}" data-weather="leaves" title="Falling leaves">${ICONS.leaf}</button>
            <button class="dev-expression-btn dev-expression-btn--weather ${currentWeather === 'petals' ? 'active' : ''}" data-weather="petals" title="Cherry blossoms">${ICONS.flower}</button>
            <button class="dev-expression-btn dev-expression-btn--weather ${currentWeather === 'fireflies' ? 'active' : ''}" data-weather="fireflies" title="Fireflies">${ICONS.bug}</button>
            <button class="dev-expression-btn dev-expression-btn--weather" data-weather="none" title="Stop">${ICONS.x}</button>
          </div>
        </div>
        <div class="dev-subsection">
          <span class="dev-label">${ICONS.moon} Circadian Period (${currentPeriod || 'auto'})</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button class="dev-expression-btn dev-expression-btn--circadian ${currentPeriod === 'earlyMorning' ? 'active' : ''}" data-circadian="earlyMorning" title="Dawn">${ICONS.sunrise} Dawn</button>
            <button class="dev-expression-btn dev-expression-btn--circadian ${currentPeriod === 'morning' ? 'active' : ''}" data-circadian="morning" title="Morning">${ICONS.sun} Morning</button>
            <button class="dev-expression-btn dev-expression-btn--circadian ${currentPeriod === 'midday' ? 'active' : ''}" data-circadian="midday" title="Midday">${ICONS.sun} Midday</button>
            <button class="dev-expression-btn dev-expression-btn--circadian ${currentPeriod === 'afternoon' ? 'active' : ''}" data-circadian="afternoon" title="Afternoon">${ICONS.sun} Afternoon</button>
            <button class="dev-expression-btn dev-expression-btn--circadian ${currentPeriod === 'evening' ? 'active' : ''}" data-circadian="evening" title="Evening">${ICONS.sunset} Evening</button>
            <button class="dev-expression-btn dev-expression-btn--circadian ${currentPeriod === 'night' ? 'active' : ''}" data-circadian="night" title="Night">${ICONS.moon} Night</button>
            <button class="dev-expression-btn dev-expression-btn--circadian ${currentPeriod === 'lateNight' ? 'active' : ''}" data-circadian="lateNight" title="Late Night">${ICONS.moon} Late Night</button>
            <button class="dev-expression-btn dev-expression-btn--circadian ${currentPeriod === 'deepNight' ? 'active' : ''}" data-circadian="deepNight" title="Deep Night">${ICONS.sparkles} Deep Night</button>
            <button class="dev-expression-btn dev-expression-btn--circadian" data-circadian="auto" title="Reset to Auto">${ICONS.refresh} Auto</button>
          </div>
        </div>
        <div class="dev-subsection">
          <span class="dev-label">${ICONS.heart} Relationship Warmth</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button class="dev-expression-btn dev-expression-btn--warmth" data-warmth="first-meeting" title="First Meeting">1. First Meeting</button>
            <button class="dev-expression-btn dev-expression-btn--warmth" data-warmth="getting-started" title="Getting Started">2. Getting Started</button>
            <button class="dev-expression-btn dev-expression-btn--warmth" data-warmth="building-trust" title="Building Trust">3. Building Trust</button>
            <button class="dev-expression-btn dev-expression-btn--warmth" data-warmth="established" title="Established">4. Established</button>
            <button class="dev-expression-btn dev-expression-btn--warmth" data-warmth="deep-partnership" title="Deep Partnership">5. Deep Partnership</button>
            <button class="dev-expression-btn dev-expression-btn--warmth dev-expression-btn--primary" data-warmth="celebrate" title="Trigger Warmth Celebration">${ICONS.sparkles} Celebration</button>
          </div>
        </div>
      </section>
  `;
}

export function renderSimulationSections(): string {
  return [renderWaveformLoadingStreakSections(), renderNetworkStorageAmbientSections()].join('\n');
}
