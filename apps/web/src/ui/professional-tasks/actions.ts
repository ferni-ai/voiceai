import { t } from '../../i18n/index.js';
import { updateCustomAgent, type CustomAgent } from '../../services/custom-agent.service.js';
import type { DomainExpertise, ProfessionalTasksActionContext } from './types.js';

function getDomains(agent: CustomAgent): DomainExpertise[] {
  return (agent.memories?.wisdom || []) as unknown as DomainExpertise[];
}

async function saveSkills(
  agent: CustomAgent,
  values: string[],
  successKey: string,
  errorKey: string,
  logMsg: string,
  ctx: ProfessionalTasksActionContext
): Promise<void> {
  const { toast } = await import('../whisper.ui.js');
  try {
    await updateCustomAgent(agent.id, { personality: { ...agent.personality, values } });
    toast.success(t(successKey));
    await ctx.onReload(agent.id);
  } catch (err) {
    ctx.log.error(logMsg, err);
    toast.error(t(errorKey));
  }
}

async function saveDomains(
  agent: CustomAgent,
  domains: DomainExpertise[],
  successKey: string,
  errorKey: string,
  logMsg: string,
  ctx: ProfessionalTasksActionContext
): Promise<void> {
  const { toast } = await import('../whisper.ui.js');
  try {
    const wisdom = domains as unknown as typeof agent.memories.wisdom;
    await updateCustomAgent(agent.id, { memories: { ...agent.memories, wisdom } });
    toast.success(t(successKey));
    await ctx.onReload(agent.id);
  } catch (err) {
    ctx.log.error(logMsg, err);
    toast.error(t(errorKey));
  }
}

async function handleAddSkill(ctx: ProfessionalTasksActionContext): Promise<void> {
  const agent = ctx.getAgent();
  const skill = prompt(t('professionalTasks.promptSkill'));
  if (!skill || !agent) return;
  const currentSkills = agent.personality?.values || [];
  await saveSkills(
    agent,
    [...currentSkills, skill],
    'toasts.skillAdded',
    'toasts.couldNotSave',
    'Failed to add skill:',
    ctx
  );
}

async function handleAddDomain(ctx: ProfessionalTasksActionContext): Promise<void> {
  const agent = ctx.getAgent();
  const name = prompt(t('professionalTasks.promptDomainName'));
  if (!name || !agent) return;
  const description = prompt(t('professionalTasks.promptDomainDescription')) || '';
  await saveDomains(
    agent,
    [...getDomains(agent), { name, description }],
    'toasts.domainAdded',
    'toasts.couldNotSave',
    'Failed to add domain:',
    ctx
  );
}

async function handleEditSkill(e: Event, ctx: ProfessionalTasksActionContext): Promise<void> {
  e.stopPropagation();
  const index = parseInt((e.currentTarget as HTMLElement).dataset.index || '0', 10);
  const agent = ctx.getAgent();
  if (!agent) return;

  const skills = agent.personality?.values || [];
  const currentSkill = skills[index];
  const newSkill = prompt(t('professionalTasks.promptEditSkill'), currentSkill);
  if (!newSkill || newSkill === currentSkill) return;

  const updated = [...skills];
  updated[index] = newSkill;
  await saveSkills(
    agent,
    updated,
    'toasts.skillUpdated',
    'toasts.couldNotSave',
    'Failed to edit skill:',
    ctx
  );
}

async function handleDeleteSkill(e: Event, ctx: ProfessionalTasksActionContext): Promise<void> {
  e.stopPropagation();
  const index = parseInt((e.currentTarget as HTMLElement).dataset.index || '0', 10);
  const agent = ctx.getAgent();
  if (!agent) return;

  const skills = agent.personality?.values || [];
  if (!confirm(t('professionalTasks.confirmRemoveSkill', { skill: String(skills[index]) }))) return;

  await saveSkills(
    agent,
    skills.filter((_, i) => i !== index),
    'toasts.skillRemoved',
    'professionalTasks.couldNotRemove',
    'Failed to delete skill:',
    ctx
  );
}

async function handleEditDomain(e: Event, ctx: ProfessionalTasksActionContext): Promise<void> {
  e.stopPropagation();
  const index = parseInt((e.currentTarget as HTMLElement).dataset.index || '0', 10);
  const agent = ctx.getAgent();
  if (!agent) return;

  const domains = getDomains(agent);
  const currentDomain = domains[index];
  if (!currentDomain) return;

  const newName = prompt(t('professionalTasks.promptDomainNameShort'), currentDomain.name);
  if (!newName) return;
  const newDescription =
    prompt(t('professionalTasks.promptDescription'), currentDomain.description || '') || '';

  const updated = [...domains];
  updated[index] = { name: newName, description: newDescription };
  await saveDomains(
    agent,
    updated,
    'toasts.domainUpdated',
    'toasts.couldNotSave',
    'Failed to edit domain:',
    ctx
  );
}

async function handleDeleteDomain(e: Event, ctx: ProfessionalTasksActionContext): Promise<void> {
  e.stopPropagation();
  const index = parseInt((e.currentTarget as HTMLElement).dataset.index || '0', 10);
  const agent = ctx.getAgent();
  if (!agent) return;

  const domains = getDomains(agent);
  const domainToDelete = domains[index];
  if (
    !domainToDelete ||
    !confirm(t('professionalTasks.confirmRemoveDomain', { domain: domainToDelete.name }))
  ) {
    return;
  }

  await saveDomains(
    agent,
    domains.filter((_, i) => i !== index),
    'toasts.domainRemoved',
    'professionalTasks.couldNotRemove',
    'Failed to delete domain:',
    ctx
  );
}

async function openTwinWithLog(
  logLabel: string,
  value: string | undefined,
  ctx: ProfessionalTasksActionContext
): Promise<void> {
  const agent = ctx.getAgent();
  if (!agent) return;

  ctx.onClose();
  const { openTalkToTwin } = await import('../talk-to-twin.ui.js');
  await openTalkToTwin(agent.id);
  ctx.log.debug(logLabel, value);
}

export function attachProfessionalTasksListeners(
  tasksModal: HTMLElement,
  ctx: ProfessionalTasksActionContext
): void {
  tasksModal.querySelector('.professional-close-btn')?.addEventListener('click', ctx.onClose);
  tasksModal.querySelector('.professional-tasks-backdrop')?.addEventListener('click', ctx.onClose);

  const escHandler = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      ctx.onClose();
      document.removeEventListener('keydown', escHandler);
    }
  };
  document.addEventListener('keydown', escHandler);

  tasksModal.querySelector('[data-action="add-skill"]')?.addEventListener('click', () => {
    void handleAddSkill(ctx);
  });
  tasksModal.querySelector('[data-action="add-domain"]')?.addEventListener('click', () => {
    void handleAddDomain(ctx);
  });

  tasksModal.querySelectorAll('[data-action="edit-skill"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      void handleEditSkill(e, ctx);
    });
  });
  tasksModal.querySelectorAll('[data-action="delete-skill"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      void handleDeleteSkill(e, ctx);
    });
  });
  tasksModal.querySelectorAll('[data-action="edit-domain"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      void handleEditDomain(e, ctx);
    });
  });
  tasksModal.querySelectorAll('[data-action="delete-domain"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      void handleDeleteDomain(e, ctx);
    });
  });
  tasksModal.querySelectorAll('[data-action="start-task"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      void openTwinWithLog('Starting task:', (e.currentTarget as HTMLElement).dataset.task, ctx);
    });
  });

  // templates: click, Enter or Space
  tasksModal.querySelectorAll<HTMLElement>('[data-action="use-template"]').forEach((card) => {
    card.addEventListener('click', (e) => {
      const id = (e.currentTarget as HTMLElement).dataset.templateId;
      void openTwinWithLog('Using template:', id, ctx);
    });
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        card.click();
      }
    });
  });
}
