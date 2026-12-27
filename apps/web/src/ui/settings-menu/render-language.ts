import { getLocale, SUPPORTED_LOCALES, t } from '../../i18n/index.js';
import { ICONS } from './icons.js';

export function renderLanguageSelector(languageExpanded: boolean): string {
  const currentLocale = getLocale();
  const currentLang = SUPPORTED_LOCALES.find((l) => l.code === currentLocale);
  const expandedClass = languageExpanded ? 'settings-menu__item--expanded' : '';

  return `
    <div class="settings-menu__language-selector">
      <button aria-label="${t(languageExpanded ? 'menu.collapseSection' : 'menu.expandSection', { title: t('menu.items.language') })}" class="settings-menu__item settings-menu__item--expandable ${expandedClass}" data-action="toggle-language">
        <span class="settings-menu__icon">${ICONS.globe}</span>
        <span class="settings-menu__label">${t('menu.items.language')}</span>
        <span class="settings-menu__language-current">
          <span class="settings-menu__language-tag" aria-hidden="true">${currentLang?.tag || ''}</span>
          <span class="settings-menu__language-name">${currentLang?.nativeName || currentLocale}</span>
        </span>
        <span class="settings-menu__chevron">${ICONS.chevronRight}</span>
      </button>
      ${
        languageExpanded
          ? `
        <div class="settings-menu__language-list-inner">
          ${SUPPORTED_LOCALES.map(
            (lang) => `
            <button aria-label="${lang.code === currentLocale ? t('menu.languageCurrent', { language: lang.nativeName }) : lang.nativeName}"
              class="settings-menu__language-option ${lang.code === currentLocale ? 'settings-menu__language-option--active' : ''}"
              data-action="set-language"
              data-locale="${lang.code}"
            >
              <span class="settings-menu__language-tag" aria-hidden="true">${lang.tag}</span>
              <span class="settings-menu__language-name">${lang.nativeName}</span>
              ${lang.code === currentLocale ? '<span class="settings-menu__language-check">✓</span>' : ''}
            </button>
          `
          ).join('')}
        </div>
      `
          : ''
      }
    </div>
  `;
}
