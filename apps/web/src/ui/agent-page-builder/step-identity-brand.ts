/**
 * Agent identity and brand color step builders for Agent Page Builder.
 *
 * @module agent-page-builder/step-identity-brand
 */

import { t } from '../../i18n/index.js';
import {
  createElement,
  createFormGroup,
  createFormGroupTextarea,
} from './dom-helpers.js';
import type { StepRenderContext } from './types.js';

export function buildAgentStep(container: HTMLElement, ctx: StepRenderContext): void {
  const agent = ctx.config.agent ?? {
    id: '',
    name: '',
    initials: '',
    tagline: '',
    description: '',
  };

  const nameGroup = createFormGroup(
    t('agentPageBuilder.nameLabel'),
    'agent-name',
    'text',
    agent.name,
    t('agentPageBuilder.namePlaceholder'),
    t('agentPageBuilder.nameHint')
  );
  const nameInput = nameGroup.querySelector('input') as HTMLInputElement;
  nameInput.addEventListener('input', () => {
    if (ctx.config.agent) {
      ctx.config.agent.name = nameInput.value;
      ctx.config.agent.id = nameInput.value
        .toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9-]/g, '');
      const initialsInput = container.querySelector('#agent-initials') as HTMLInputElement;
      if (initialsInput && !initialsInput.dataset.userEdited) {
        const words = nameInput.value.split(' ').filter(Boolean);
        const initials = words
          .slice(0, 2)
          .map((w) => w[0]?.toUpperCase() ?? '')
          .join('');
        initialsInput.value = initials;
        ctx.config.agent.initials = initials;
      }
    }
  });
  container.appendChild(nameGroup);

  const initialsGroup = createFormGroup(
    t('agentPageBuilder.initialsLabel'),
    'agent-initials',
    'text',
    agent.initials,
    t('agentPageBuilder.initialsPlaceholder'),
    t('agentPageBuilder.initialsHint')
  );
  const initialsInput = initialsGroup.querySelector('input') as HTMLInputElement;
  initialsInput.maxLength = 3;
  initialsInput.addEventListener('input', () => {
    initialsInput.dataset.userEdited = 'true';
    if (ctx.config.agent) {
      ctx.config.agent.initials = initialsInput.value.toUpperCase();
    }
  });
  container.appendChild(initialsGroup);

  const taglineGroup = createFormGroup(
    t('agentPageBuilder.taglineLabel'),
    'agent-tagline',
    'text',
    agent.tagline,
    t('agentPageBuilder.taglinePlaceholder'),
    t('agentPageBuilder.taglineHint')
  );
  const taglineInput = taglineGroup.querySelector('input') as HTMLInputElement;
  taglineInput.addEventListener('input', () => {
    if (ctx.config.agent) {
      ctx.config.agent.tagline = taglineInput.value;
    }
  });
  container.appendChild(taglineGroup);

  const descGroup = createFormGroupTextarea(
    t('agentPageBuilder.descriptionLabel'),
    'agent-description',
    agent.description,
    t('agentPageBuilder.descriptionPlaceholder'),
    t('agentPageBuilder.descriptionHint')
  );
  const descInput = descGroup.querySelector('textarea') as HTMLTextAreaElement;
  descInput.addEventListener('input', () => {
    if (ctx.config.agent) {
      ctx.config.agent.description = descInput.value;
    }
  });
  container.appendChild(descGroup);
}

export function buildBrandStep(container: HTMLElement, ctx: StepRenderContext): void {
  const brand = ctx.config.brand ?? { primary: ctx.defaultPrimaryColor };
  const selectedColor = brand.primary || ctx.defaultPrimaryColor;

  const group = createElement('div', { className: 'form-group' });
  group.appendChild(
    createElement('label', { className: 'form-label' }, [t('agentPageBuilder.primaryColor')])
  );

  const presets = createElement('div', { className: 'color-presets' });
  ctx.presetColors.forEach((c) => {
    const btn = createElement('button', {
      className: `color-preset ${c.value === selectedColor ? 'selected' : ''}`,
      'data-color': c.value,
      title: t(c.nameKey),
      'aria-label': t(c.nameKey),
    });
    btn.style.background = c.value;
    btn.addEventListener('click', () => {
      if (ctx.config.brand) {
        ctx.config.brand.primary = c.value;
        ctx.updateColorSelection(c.value);
        const colorInput = container.querySelector('#color-custom') as HTMLInputElement;
        const hexInput = container.querySelector('#color-hex') as HTMLInputElement;
        if (colorInput) colorInput.value = c.value;
        if (hexInput) hexInput.value = c.value;
      }
    });
    presets.appendChild(btn);
  });
  group.appendChild(presets);

  const custom = createElement('div', { className: 'color-custom' });
  const colorInput = createElement('input', {
    type: 'color',
    id: 'color-custom',
    className: 'color-input',
    value: selectedColor,
  });
  colorInput.addEventListener('input', () => {
    if (ctx.config.brand) {
      ctx.config.brand.primary = colorInput.value;
      const hexInput = container.querySelector('#color-hex') as HTMLInputElement;
      if (hexInput) hexInput.value = colorInput.value;
      ctx.updateColorSelection(colorInput.value);
    }
  });
  custom.appendChild(colorInput);

  const hexInput = createElement('input', {
    type: 'text',
    id: 'color-hex',
    className: 'form-input',
    placeholder: ctx.hexPlaceholder,
    value: selectedColor,
  });
  hexInput.style.width = '120px';
  hexInput.addEventListener('input', () => {
    const color = hexInput.value;
    if (/^#[0-9A-Fa-f]{6}$/.test(color) && ctx.config.brand) {
      ctx.config.brand.primary = color;
      colorInput.value = color;
      ctx.updateColorSelection(color);
    }
  });
  custom.appendChild(hexInput);
  group.appendChild(custom);

  group.appendChild(
    createElement('p', { className: 'form-hint' }, [t('agentPageBuilder.primaryColorHint')])
  );
  container.appendChild(group);
}
