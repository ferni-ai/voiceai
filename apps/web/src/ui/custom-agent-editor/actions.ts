/**
 * Custom Agent Editor Actions & Event Handlers
 *
 * Handles click delegation, tab input/slider bindings, memory CRUD,
 * voice selection, agent persistence, and deletion.
 *
 * @module custom-agent-editor/actions
 */

import { t } from '../../i18n/index.js';
import {
  addMemory,
  type CustomAgent,
  type CustomAgentPersonality,
  deleteMemory,
  dispatchCustomAgentEvent,
  getCustomAgent,
  selectPreMadeVoice,
  updateCustomAgent,
} from '../../services/custom-agent.service.js';
import { createLogger } from '../../utils/logger.js';
import { confirmDelete } from '../confirm-modal.ui.js';
import { openMemoryInput, toAddMemoryRequest } from '../memory-input-modal.ui.js';
import { soundUI } from '../sound.ui.js';
import { updateEditorHeader } from './modal-shell.js';
import type { EditorState, EditorTabId, MemoryCategory } from './types.js';

const log = createLogger('AgentEditor');

export interface EditorActionContext {
  state: EditorState;
  renderTab: () => void;
  closeEditor: () => Promise<void>;
}

export function attachEditorTabListeners(state: EditorState): void {
  const content = state.modal?.querySelector('#editor-content');
  if (!content) return;

  content.querySelectorAll('input, textarea').forEach((input) => {
    input.addEventListener('input', (e) => {
      const target = e.target as HTMLInputElement | HTMLTextAreaElement;
      const id = target.id;

      if (!state.currentAgent) return;

      if (id === 'agent-name') {
        state.currentAgent.name = target.value;
      } else if (id === 'agent-display-name') {
        state.currentAgent.displayName = target.value;
      } else if (id === 'agent-description') {
        state.currentAgent.description = target.value;
      }

      state.hasUnsavedChanges = true;
    });
  });

  content.querySelectorAll('.editor-slider').forEach((slider) => {
    slider.addEventListener('input', (e) => {
      const target = e.target as HTMLInputElement;
      const key = target.dataset.personality;
      const value = parseInt(target.value, 10) / 100;

      if (!state.currentAgent || !key) return;

      if (key in state.currentAgent.personality) {
        (state.currentAgent.personality as unknown as Record<string, number>)[key] = value;
      } else if (key === 'speed' && state.currentAgent.voice?.settings) {
        state.currentAgent.voice.settings.speed = 0.5 + value;
      } else if (key === 'stability' && state.currentAgent.voice?.settings) {
        state.currentAgent.voice.settings.stability = value;
      }

      const label = target.closest('.editor-slider-group')?.querySelector('.editor-slider-value');
      if (label) {
        label.textContent = `${Math.round(value * 100)}%`;
      }

      state.hasUnsavedChanges = true;
    });
  });
}

async function handleAddMemory(ctx: EditorActionContext): Promise<void> {
  const result = await openMemoryInput();
  if (result && ctx.state.currentAgent) {
    try {
      await addMemory(ctx.state.currentAgent.id, toAddMemoryRequest(result));
      const updated = await getCustomAgent(ctx.state.currentAgent.id);
      if (updated) {
        ctx.state.currentAgent = updated;
        ctx.renderTab();
      }
      const { toast } = await import('../whisper.ui.js');
      toast.success(t('toasts.memoryAdded'));
    } catch (err) {
      log.error('Failed to add memory:', err);
      const { toast } = await import('../whisper.ui.js');
      toast.error("Couldn't add memory");
    }
  }
}

async function handleDeleteMemory(
  ctx: EditorActionContext,
  memoryId: string,
  category: MemoryCategory
): Promise<void> {
  if (!ctx.state.currentAgent) return;

  const confirmed = await confirmDelete('this memory');
  if (!confirmed) return;

  try {
    await deleteMemory(ctx.state.currentAgent.id, memoryId);
    const memories = ctx.state.currentAgent.memories;
    if (category === 'journalEntries' && memories.journalEntries) {
      memories.journalEntries = memories.journalEntries.filter((m) => m.id !== memoryId);
    } else if (category === 'stories') {
      memories.stories = memories.stories.filter((m) => m.id !== memoryId);
    } else if (category === 'wisdom') {
      memories.wisdom = memories.wisdom.filter((m) => m.id !== memoryId);
    } else if (category === 'sharedMoments') {
      memories.sharedMoments = memories.sharedMoments.filter((m) => m.id !== memoryId);
    }
    ctx.renderTab();
    const { toast } = await import('../whisper.ui.js');
    toast.success(t('toasts.memoryDeleted'));
  } catch (err) {
    log.error('Failed to delete memory:', err);
    const { toast } = await import('../whisper.ui.js');
    toast.error("Couldn't delete memory");
  }
}

async function handleVoiceSelect(ctx: EditorActionContext, voiceId: string): Promise<void> {
  if (!ctx.state.currentAgent) return;

  try {
    await selectPreMadeVoice(ctx.state.currentAgent.id, voiceId);
    ctx.state.currentAgent.voice.voiceId = voiceId;
    ctx.state.currentAgent.voice.type = 'selected';
    ctx.state.currentAgent.voice.status = 'ready';
    ctx.renderTab();
    const { toast } = await import('../whisper.ui.js');
    toast.success(t('toasts.voiceUpdated'));
  } catch (err) {
    log.error('Failed to select voice:', err);
    const { toast } = await import('../whisper.ui.js');
    toast.error("Couldn't update voice");
  }
}

async function saveChanges(ctx: EditorActionContext): Promise<void> {
  const agent = ctx.state.currentAgent;
  if (!agent) return;

  const saveBtn = ctx.state.modal?.querySelector('#save-btn') as HTMLButtonElement;
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<span class="spinner"></span> Saving...';
  }

  try {
    await updateCustomAgent(agent.id, {
      name: agent.name,
      displayName: agent.displayName,
      description: agent.description,
      status: agent.status,
      personality: agent.personality,
      voice: agent.voice,
    });

    ctx.state.hasUnsavedChanges = false;
    updateEditorHeader(ctx.state.modal, agent);
    dispatchCustomAgentEvent('custom-agent:updated', { agentId: agent.id });

    const { toast } = await import('../whisper.ui.js');
    toast.success(t('toasts.infoChangesSaved'));
    soundUI.play('success');
  } catch (err) {
    log.error('Failed to save changes:', err);
    const { toast } = await import('../whisper.ui.js');
    toast.error("Couldn't save changes");
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.innerHTML = 'Save Changes';
    }
  }
}

async function deleteAgent(ctx: EditorActionContext): Promise<void> {
  const agent = ctx.state.currentAgent;
  if (!agent) return;

  const confirmed = await confirmDelete(agent.displayName || agent.name, {
    message: `You'll lose all memories and voice data. This cannot be undone.`,
  });

  if (!confirmed) return;

  try {
    const { deleteCustomAgent } = await import('../../services/custom-agent.service.js');
    await deleteCustomAgent(agent.id);

    dispatchCustomAgentEvent('custom-agent:deleted', { agentId: agent.id });

    ctx.state.hasUnsavedChanges = false;
    await ctx.closeEditor();

    const { toast } = await import('../whisper.ui.js');
    toast.success(t('toasts.agentDeleted'));
  } catch (err) {
    log.error('Failed to delete agent:', err);
    const { toast } = await import('../whisper.ui.js');
    toast.error("Couldn't delete agent");
  }
}

export function handleEditorClick(e: Event, ctx: EditorActionContext): void {
  const target = e.target as HTMLElement;
  const { state } = ctx;

  const tab = target.closest('.editor-tab') as HTMLElement;
  if (tab) {
    const tabId = tab.dataset.tab as EditorTabId;
    if (tabId && tabId !== state.activeTab) {
      state.activeTab = tabId;
      ctx.renderTab();
      soundUI.play('click');
    }
    return;
  }

  const action = target.closest('[data-action]')?.getAttribute('data-action');
  if (action === 'close' || action === 'cancel') void ctx.closeEditor();
  else if (action === 'save') void saveChanges(ctx);
  else if (action === 'delete') void deleteAgent(ctx);
  else if (action === 'add-memory') void handleAddMemory(ctx);

  const statusOption = target.closest('[data-status]') as HTMLElement;
  if (statusOption && state.currentAgent) {
    state.currentAgent.status = statusOption.dataset.status as CustomAgent['status'];
    state.hasUnsavedChanges = true;
    ctx.renderTab();
    soundUI.play('click');
  }

  const deleteMemoryBtn = target.closest('[data-delete-memory]') as HTMLElement;
  if (deleteMemoryBtn) {
    const memoryId = deleteMemoryBtn.dataset.deleteMemory;
    const category = deleteMemoryBtn.dataset.category as MemoryCategory;
    if (memoryId && category) void handleDeleteMemory(ctx, memoryId, category);
  }

  const voiceCard = target.closest('[data-voice-id]') as HTMLElement;
  if (voiceCard && state.currentAgent && voiceCard.dataset.voiceId) {
    void handleVoiceSelect(ctx, voiceCard.dataset.voiceId);
  }

  const traitBtn = target.closest('[data-trait]') as HTMLElement;
  if (traitBtn && state.currentAgent && traitBtn.dataset.trait) {
    const traits = state.currentAgent.personality.traits;
    const index = traits.indexOf(traitBtn.dataset.trait);
    if (index >= 0) traits.splice(index, 1);
    else traits.push(traitBtn.dataset.trait);
    state.hasUnsavedChanges = true;
    traitBtn.classList.toggle('editor-trait--selected');
    soundUI.play('click');
  }

  const profileBtn = target.closest('[data-profile]') as HTMLElement;
  if (profileBtn && state.currentAgent) {
    state.currentAgent.personality.cognitiveProfile =
      profileBtn.dataset.profile as CustomAgentPersonality['cognitiveProfile'];
    state.hasUnsavedChanges = true;
    state.modal?.querySelectorAll('[data-profile]').forEach((p) => {
      p.classList.toggle('editor-profile--selected', p === profileBtn);
    });
    soundUI.play('click');
  }
}
