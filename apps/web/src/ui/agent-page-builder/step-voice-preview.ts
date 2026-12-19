/**
 * Voice upload, preview card, and footer step builders for Agent Page Builder.
 *
 * @module agent-page-builder/step-voice-preview
 */

import { t } from '../../i18n/index.js';
import { createElement, createSvgElement, UPLOAD_ICON_SVG } from './dom-helpers.js';
import type { BuilderStep, StepRenderContext } from './types.js';

export function buildVoiceStep(container: HTMLElement, ctx: StepRenderContext): void {
  const dropzone = createElement('div', {
    className: 'voice-upload',
    id: 'voice-dropzone',
  });

  dropzone.appendChild(createSvgElement(UPLOAD_ICON_SVG));
  dropzone.appendChild(
    createElement('p', { className: 'voice-upload-text' }, [t('agentPageBuilder.voiceDropzone')])
  );
  dropzone.appendChild(
    createElement('p', { className: 'voice-upload-hint' }, [t('agentPageBuilder.voiceFormats')])
  );

  const fileInput = createElement('input', {
    type: 'file',
    id: 'voice-file',
    accept: '.mp3,.wav,.m4a,audio/*',
  });
  fileInput.hidden = true;
  dropzone.appendChild(fileInput);

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('dragover');
  });
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    const files = e.dataTransfer?.files;
    if (files?.[0]) ctx.handleAudioFile(files[0]);
  });
  fileInput.addEventListener('change', () => {
    if (fileInput.files?.[0]) ctx.handleAudioFile(fileInput.files[0]);
  });

  container.appendChild(dropzone);

  if (ctx.audioFile) {
    const info = createElement('div', { className: 'voice-file-info' });
    info.appendChild(createElement('span', { className: 'voice-file-name' }, [ctx.audioFile.name]));
    const removeBtn = createElement('button', { className: 'voice-file-remove' }, [
      t('agentPageBuilder.removeAudio'),
    ]);
    removeBtn.addEventListener('click', () => ctx.clearAudioFile());
    info.appendChild(removeBtn);
    container.appendChild(info);
  }

  const skipLink = createElement('a', { className: 'skip-link' }, [t('agentPageBuilder.skipStep')]);
  skipLink.addEventListener('click', () => ctx.goNext());
  container.appendChild(skipLink);
}

export function buildPreviewStep(container: HTMLElement, ctx: StepRenderContext): void {
  const agent = ctx.config.agent ?? {
    id: '',
    name: '',
    initials: '',
    tagline: '',
    description: '',
  };
  const brand = ctx.config.brand ?? { primary: ctx.defaultPrimaryColor };
  const subdomain = ctx.config.subdomain || ctx.generateSubdomain();

  const card = createElement('div', { className: 'preview-card' });

  const previewHeader = createElement('div', { className: 'preview-header' });
  previewHeader.style.background = `linear-gradient(135deg, ${brand.primary}20, ${brand.primary}05)`;

  const avatar = createElement('div', { className: 'preview-avatar' }, [agent.initials || 'AI']);
  avatar.style.background = brand.primary;
  previewHeader.appendChild(avatar);

  previewHeader.appendChild(
    createElement('h3', { className: 'preview-name' }, [
      agent.name || t('agentPageBuilder.defaultAgentName'),
    ])
  );
  previewHeader.appendChild(
    createElement('p', { className: 'preview-tagline' }, [
      agent.tagline || t('agentPageBuilder.defaultTagline'),
    ])
  );
  card.appendChild(previewHeader);

  const details = createElement('div', { className: 'preview-details' });

  const colorRow = createElement('div', { className: 'preview-row' });
  colorRow.appendChild(
    createElement('span', { className: 'preview-label' }, [t('agentPageBuilder.brandColor')])
  );
  const colorValue = createElement('span', { className: 'preview-value' }, [brand.primary]);
  colorValue.style.color = brand.primary;
  colorRow.appendChild(colorValue);
  details.appendChild(colorRow);

  const voiceRow = createElement('div', { className: 'preview-row' });
  voiceRow.appendChild(
    createElement('span', { className: 'preview-label' }, [t('agentPageBuilder.stepVoice')])
  );
  voiceRow.appendChild(
    createElement('span', { className: 'preview-value' }, [
      ctx.audioFile ? t('agentPageBuilder.voiceCustom') : t('agentPageBuilder.voiceDefault'),
    ])
  );
  details.appendChild(voiceRow);

  const themeRow = createElement('div', { className: 'preview-row' });
  themeRow.appendChild(
    createElement('span', { className: 'preview-label' }, [t('agentPageBuilder.theme')])
  );
  themeRow.appendChild(
    createElement('span', { className: 'preview-value' }, [t('agentPageBuilder.themeZen')])
  );
  details.appendChild(themeRow);

  card.appendChild(details);
  container.appendChild(card);

  const subdomainGroup = createElement('div', { className: 'form-group' });
  subdomainGroup.style.marginTop = 'var(--space-lg)';
  subdomainGroup.appendChild(
    createElement('label', { className: 'form-label' }, [t('agentPageBuilder.urlLabel')])
  );

  const wrapper = createElement('div', { className: 'subdomain-input-wrapper' });
  wrapper.appendChild(createElement('span', { className: 'subdomain-prefix' }, ['https://']));

  const subdomainInput = createElement('input', {
    type: 'text',
    id: 'subdomain',
    className: 'subdomain-input',
    placeholder: t('agentPageBuilder.subdomainPlaceholder'),
    value: subdomain,
  });
  subdomainInput.addEventListener('input', () => {
    const value = subdomainInput.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
    subdomainInput.value = value;
    ctx.config.subdomain = value;
  });
  wrapper.appendChild(subdomainInput);

  wrapper.appendChild(createElement('span', { className: 'subdomain-suffix' }, ['.ferni.ai']));
  subdomainGroup.appendChild(wrapper);
  subdomainGroup.appendChild(
    createElement('p', { className: 'form-hint' }, [t('agentPageBuilder.urlHint')])
  );
  container.appendChild(subdomainGroup);
}

export function buildFooter(
  footer: HTMLElement,
  currentStep: BuilderStep,
  isDeploying: boolean,
  onBack: () => void,
  onNext: () => void,
  onDeploy: () => void
): void {
  footer.replaceChildren();

  const isFirst = currentStep === 'agent';
  const isLast = currentStep === 'preview';

  if (isDeploying) {
    footer.appendChild(createElement('div'));
    const deploying = createElement('div', { className: 'deploying' });
    deploying.appendChild(createElement('span', { className: 'spinner' }));
    deploying.appendChild(createElement('span', {}, [t('agentPageBuilder.deploying')]));
    footer.appendChild(deploying);
    return;
  }

  const backBtn = createElement('button', { className: 'btn btn-secondary' }, [t('common.back')]);
  if (isFirst) {
    backBtn.disabled = true;
  } else {
    backBtn.addEventListener('click', onBack);
  }
  footer.appendChild(backBtn);

  if (isLast) {
    const deployBtn = createElement('button', { className: 'btn btn-primary btn-deploy' }, [
      t('agentPageBuilder.deployPage'),
    ]);
    deployBtn.addEventListener('click', onDeploy);
    footer.appendChild(deployBtn);
  } else {
    const nextBtn = createElement('button', { className: 'btn btn-primary' }, [
      t('common.continue'),
    ]);
    nextBtn.addEventListener('click', onNext);
    footer.appendChild(nextBtn);
  }
}
