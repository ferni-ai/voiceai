import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it, vi } from 'vitest';
import { CORE_I18N_NAMESPACES } from '../../src/i18n/core-namespaces.js';
import {
  loadCoreTranslationsChunk,
  loadPanelTranslationsChunks,
} from '../../src/i18n/locale-loaders.js';

describe('i18n core/panel split', () => {
  it('partitions every top-level namespace in en-US.json losslessly across core and panels', async () => {
    const full = JSON.parse(
      readFileSync(resolve(__dirname, '../../src/i18n/locales/en-US.json'), 'utf8')
    ) as Record<string, unknown>;

    const core = await loadCoreTranslationsChunk('en-US');
    const panels = await loadPanelTranslationsChunks('en-US');

    const coreKeys = Object.keys(core);
    const panelKeys = Object.keys(panels);

    expect(coreKeys.length).toBeGreaterThan(20);
    expect(panelKeys.length).toBeGreaterThan(100);

    // Disjoint: no namespace duplicated between core and panel chunks
    for (const key of coreKeys) {
      expect(CORE_I18N_NAMESPACES.has(key)).toBe(true);
      expect(panels).not.toHaveProperty(key);
    }

    // Complete: union matches the source locale file exactly
    expect([...coreKeys, ...panelKeys].sort()).toEqual(Object.keys(full).sort());
  });

  it('loads only core namespaces first when includePanels is false, then merges panels on demand', async () => {
    vi.resetModules();
    const i18n = await import('../../src/i18n/index.js');

    await i18n.setLocale('en-US', { reload: false, includePanels: false });

    // Core shell key is available immediately
    expect(i18n.t('common.today')).not.toBe('common.today');
    // Panel-only namespace key is not loaded yet
    expect(i18n.t('chronicle.title')).toBe('chronicle.title');

    // On-demand panel load merges panel namespaces into active dictionary
    await i18n.ensurePanelTranslations('en-US');
    expect(i18n.t('chronicle.title')).not.toBe('chronicle.title');
  });
});
