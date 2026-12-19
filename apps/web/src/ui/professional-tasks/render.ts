import { t } from '../../i18n/index.js';
import type { CustomAgent } from '../../services/custom-agent.service.js';
import type { DomainExpertise, TaskTemplate } from './types.js';

function getDefaultTaskTemplates(): TaskTemplate[] {
  return [
    {
      id: 'email',
      name: t('professionalTasks.templates.email'),
      description: t('professionalTasks.templates.emailDesc'),
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>`,
      prompt: t('professionalTasks.templates.emailPrompt'),
    },
    {
      id: 'meeting',
      name: t('professionalTasks.templates.meeting'),
      description: t('professionalTasks.templates.meetingDesc'),
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
      prompt: t('professionalTasks.templates.meetingPrompt'),
    },
    {
      id: 'summary',
      name: t('professionalTasks.templates.summary'),
      description: t('professionalTasks.templates.summaryDesc'),
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`,
      prompt: t('professionalTasks.templates.summaryPrompt'),
    },
    {
      id: 'plan',
      name: t('professionalTasks.templates.plan'),
      description: t('professionalTasks.templates.planDesc'),
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>`,
      prompt: t('professionalTasks.templates.planPrompt'),
    },
  ];
}

function renderQuickActionsSection(): string {
  return `<!-- Quick Actions -->
          <section class="professional-section">
            <div class="professional-section-header">
              <h3 class="professional-section-title">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
                </svg>
                ${t('professionalTasks.quickActions')}
              </h3>
            </div>
            <div class="professional-quick-actions">
              <button class="professional-quick-action" data-action="start-task" data-task="brainstorm">
                <div class="professional-quick-action-icon">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="10"/>
                    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/>
                    <path d="M12 17h.01"/>
                  </svg>
                </div>
                <span class="professional-quick-action-label">${t('professionalTasks.brainstorm')}</span>
              </button>
              <button class="professional-quick-action" data-action="start-task" data-task="review">
                <div class="professional-quick-action-icon">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                    <polyline points="14 2 14 8 20 8"/>
                    <line x1="16" y1="13" x2="8" y2="13"/>
                    <line x1="16" y1="17" x2="8" y2="17"/>
                  </svg>
                </div>
                <span class="professional-quick-action-label">${t('professionalTasks.reviewWork')}</span>
              </button>
              <button class="professional-quick-action" data-action="start-task" data-task="draft">
                <div class="professional-quick-action-icon">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                  </svg>
                </div>
                <span class="professional-quick-action-label">${t('professionalTasks.draftContent')}</span>
              </button>
              <button class="professional-quick-action" data-action="start-task" data-task="analyze">
                <div class="professional-quick-action-icon">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="18" y1="20" x2="18" y2="10"/>
                    <line x1="12" y1="20" x2="12" y2="4"/>
                    <line x1="6" y1="20" x2="6" y2="14"/>
                  </svg>
                </div>
                <span class="professional-quick-action-label">${t('professionalTasks.analyzeData')}</span>
              </button>
            </div>
          </section>`;
}

function renderSkillsSection(skills: string[]): string {
  return `<!-- Skills -->
          <section class="professional-section">
            <div class="professional-section-header">
              <h3 class="professional-section-title">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10"/>
                  <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>
                </svg>
                ${t('professionalTasks.skillsExpertise')}
              </h3>
              <button class="professional-add-btn" data-action="add-skill">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19"></line>
                  <line x1="5" y1="12" x2="19" y2="12"></line>
                </svg>
                ${t('professionalTasks.addSkill')}
              </button>
            </div>
            ${skills.length === 0 ? `
              <div class="professional-empty-state">
                <div class="professional-empty-icon">
                  <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <circle cx="12" cy="12" r="10"/>
                    <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>
                  </svg>
                </div>
                <h4 class="professional-empty-title">${t('professionalTasks.noSkills')}</h4>
                <p class="professional-empty-text">${t('professionalTasks.noSkillsDesc')}</p>
              </div>
            ` : `
              <div class="professional-skills-grid">
                ${skills.map((s, idx) => `
                  <span class="professional-skill-tag">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                    ${s}
                    <span class="skill-actions">
                      <button aria-label="${t('accessibility.edit')}" class="skill-action-btn edit" data-action="edit-skill" data-index="${idx}" title="${t('professionalTasks.editSkill')}">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                        </svg>
                      </button>
                      <button aria-label="${t('accessibility.delete')}" class="skill-action-btn delete" data-action="delete-skill" data-index="${idx}" title="${t('professionalTasks.deleteSkill')}">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <line x1="18" y1="6" x2="6" y2="18"/>
                          <line x1="6" y1="6" x2="18" y2="18"/>
                        </svg>
                      </button>
                    </span>
                  </span>
                `).join('')}
              </div>
            `}
          </section>`;
}

function renderDomainsSection(domains: DomainExpertise[]): string {
  return `<!-- Domain Expertise -->
          <section class="professional-section">
            <div class="professional-section-header">
              <h3 class="professional-section-title">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
                  <line x1="3" y1="9" x2="21" y2="9"/>
                  <line x1="9" y1="21" x2="9" y2="9"/>
                </svg>
                ${t('professionalTasks.domainKnowledge')}
              </h3>
              <button class="professional-add-btn" data-action="add-domain">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19"></line>
                  <line x1="5" y1="12" x2="19" y2="12"></line>
                </svg>
                ${t('professionalTasks.addDomain')}
              </button>
            </div>
            ${domains.length === 0 ? `
              <div class="professional-empty-state">
                <div class="professional-empty-icon">
                  <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
                    <line x1="3" y1="9" x2="21" y2="9"/>
                  </svg>
                </div>
                <h4 class="professional-empty-title">${t('professionalTasks.noDomains')}</h4>
                <p class="professional-empty-text">${t('professionalTasks.noDomainsDesc')}</p>
              </div>
            ` : domains.map((d, idx) => `
              <div class="professional-domain-card">
                <div class="professional-domain-header">
                  <h4 class="professional-domain-title">${d.name}</h4>
                  <div class="professional-domain-actions">
                    <button aria-label="${t('accessibility.edit')}" class="professional-domain-action-btn edit" data-action="edit-domain" data-index="${idx}" title="${t('professionalTasks.editDomain')}">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                      </svg>
                    </button>
                    <button aria-label="${t('accessibility.delete')}" class="professional-domain-action-btn delete" data-action="delete-domain" data-index="${idx}" title="${t('professionalTasks.deleteDomain')}">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M3 6h18"/>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                      </svg>
                    </button>
                  </div>
                </div>
                ${d.description ? `<p class="professional-domain-description">${d.description}</p>` : ''}
              </div>
            `).join('')}
          </section>`;
}

function renderTemplatesSection(taskTemplates: TaskTemplate[]): string {
  return `<!-- Task Templates -->
          <section class="professional-section">
            <div class="professional-section-header">
              <h3 class="professional-section-title">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                  <line x1="16" y1="2" x2="16" y2="6"/>
                  <line x1="8" y1="2" x2="8" y2="6"/>
                  <line x1="3" y1="10" x2="21" y2="10"/>
                </svg>
                ${t('professionalTasks.taskTemplates')}
              </h3>
            </div>
            ${taskTemplates.map((tmpl) => `
              <div class="professional-task-card" data-action="use-template" role="button" tabindex="0" data-template-id="${tmpl.id}">
                <div class="professional-task-icon">
                  ${tmpl.icon}
                </div>
                <div class="professional-task-info">
                  <p class="professional-task-name">${tmpl.name}</p>
                  <p class="professional-task-description">${tmpl.description}</p>
                </div>
                <div class="professional-task-arrow">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="9 18 15 12 9 6"/>
                  </svg>
                </div>
              </div>
            `).join('')}
          </section>`;
}

export function renderProfessionalTasks(agent: CustomAgent): string {
  const skills = agent.personality?.values || [];
  const domains = (agent.memories?.wisdom || []) as unknown as DomainExpertise[];
  const taskTemplates = getDefaultTaskTemplates();

  return `
    <div class="professional-tasks-overlay">
      <div class="professional-tasks-backdrop"></div>
      <div class="professional-tasks-modal" role="dialog" aria-labelledby="professional-title">
        <header class="professional-tasks-header">
          <div class="professional-tasks-title">
            <span class="professional-tasks-eyebrow">${t('professionalTasks.assistant')}</span>
            <h2 class="professional-tasks-name" id="professional-title">${agent.displayName || agent.name}</h2>
          </div>
          <button class="professional-close-btn" aria-label="${t('accessibility.closeTasks')}">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </header>
        
        <div class="professional-tasks-content">
          ${renderQuickActionsSection()}

          ${renderSkillsSection(skills)}

          ${renderDomainsSection(domains)}

          ${renderTemplatesSection(taskTemplates)}
        </div>
      </div>
    </div>
  `;
}
