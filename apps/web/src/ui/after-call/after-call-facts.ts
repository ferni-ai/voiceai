/**
 * Interactive remembered-facts list for the after-call card.
 *
 * Parity with iOS RememberCard (apps/ios-native/App/MemoryViews.swift):
 * each fact learned from the call renders with 44px-tall "Not quite" (inline
 * edit/correction via PATCH /api/memories/remembered/:id) and "Forget"
 * (DELETE /api/memories/remembered/:id) actions, plus honest inline error
 * recovery if either request fails.
 *
 * @module ui/after-call/after-call-facts
 */

import { t } from '../../i18n/index.js';
import {
  buildEditorRow,
  buildFactRow,
  createFactElement,
} from './after-call-fact-rows.js';
import {
  cleanCorrection,
  correctCallRemembered,
  forgetCallRemembered,
  splitDetail,
  type RememberedCallItem,
} from './call-remembered.js';

export interface FactsSectionCallbacks {
  /** Called whenever facts change (correction, removal, or editor toggle) so layout can re-anchor. */
  onChange: (remainingCount: number) => void;
  /** Called when entering or leaving inline edit mode (pauses auto-dismiss while editing). */
  onEditingChange: (editing: boolean) => void;
}

export interface FactsListController {
  element: HTMLElement;
  setFacts: (facts: readonly RememberedCallItem[]) => void;
  getCount: () => number;
}

interface FactsState {
  items: RememberedCallItem[];
  editingId: string | null;
  draft: string;
  busyId: string | null;
  problem: string | null;
  statusNotice: string | null;
}

interface RenderActions {
  onStartEdit: (item: RememberedCallItem) => void;
  onCancelEdit: (item: RememberedCallItem) => void;
  onDraftChange: (value: string) => void;
  onSave: (item: RememberedCallItem, value: string) => void;
  onForget: (item: RememberedCallItem) => void;
}

function renderFactsContainer(
  container: HTMLElement,
  state: FactsState,
  actions: RenderActions,
  focusSelector?: string
): void {
  container.replaceChildren();

  if (state.items.length > 0) {
    const list = createFactElement('ul', 'after-call-facts');
    list.setAttribute('role', 'list');
    for (const item of state.items) {
      const row =
        state.editingId === item.id
          ? buildEditorRow(item, {
              draft: state.draft,
              isBusy: state.busyId === item.id,
              onDraftChange: actions.onDraftChange,
              onCancel: () => actions.onCancelEdit(item),
              onSave: (value) => actions.onSave(item, value),
            })
          : buildFactRow(item, {
              isBusy: state.busyId === item.id,
              onEdit: () => actions.onStartEdit(item),
              onForget: () => actions.onForget(item),
            });
      list.appendChild(row);
    }
    container.appendChild(list);
  }

  if (state.statusNotice) {
    const status = createFactElement('p', 'after-call-status', state.statusNotice);
    status.setAttribute('role', 'status');
    container.appendChild(status);
  }

  if (state.problem) {
    const alert = createFactElement('p', 'after-call-problem', state.problem);
    alert.setAttribute('role', 'alert');
    container.appendChild(alert);
  }

  if (focusSelector) {
    container.querySelector<HTMLElement>(focusSelector)?.focus({ preventScroll: true });
  }
}

/**
 * Creates a self-contained controller for interactive post-call remembered facts.
 * All item text is rendered via textContent (never HTML).
 */
export function createFactsList(
  initialFacts: readonly RememberedCallItem[],
  callbacks: FactsSectionCallbacks
): FactsListController {
  const state: FactsState = {
    items: [...initialFacts],
    editingId: null,
    draft: '',
    busyId: null,
    problem: null,
    statusNotice: null,
  };
  const container = createFactElement('div', 'after-call-facts-container');

  const notifyEditing = (nextEditingId: string | null): void => {
    const wasEditing = state.editingId !== null;
    state.editingId = nextEditingId;
    if (wasEditing !== (state.editingId !== null)) callbacks.onEditingChange(state.editingId !== null);
  };

  const render = (focusSelector?: string): void => {
    renderFactsContainer(container, state, actions, focusSelector);
  };

  const handleSave = async (item: RememberedCallItem): Promise<void> => {
    if (state.busyId !== null) return;
    const clean = cleanCorrection(state.draft);
    if (!clean) return;

    state.busyId = item.id;
    state.problem = null;
    state.statusNotice = null;
    render();

    const result = await correctCallRemembered(item.id, clean);
    state.busyId = null;

    if (result.status === 'corrected') {
      state.items = state.items.map((existing) => (existing.id === item.id ? result.fact : existing));
      notifyEditing(null);
      render(`[data-fact-id="${result.fact.id}"] .after-call-fact-edit`);
    } else if (result.status === 'not-kept') {
      state.items = state.items.filter((existing) => existing.id !== item.id);
      state.statusNotice = t('app.credentialNotKept', "I didn't keep that, and forgot the old one.");
      notifyEditing(null);
      render();
    } else if (result.status === 'gone') {
      state.items = state.items.filter((existing) => existing.id !== item.id);
      notifyEditing(null);
      render();
    } else {
      state.problem = t('afterCall.saveFailed', "Couldn't save that. Try again?");
      render('.after-call-edit-input');
    }
    callbacks.onChange(state.items.length);
  };

  const handleForget = async (item: RememberedCallItem): Promise<void> => {
    if (state.busyId !== null) return;
    const before = state.items;
    state.items = state.items.filter((existing) => existing.id !== item.id);
    if (state.editingId === item.id) notifyEditing(null);
    state.problem = null;
    state.statusNotice = null;
    state.busyId = item.id;
    render();
    callbacks.onChange(state.items.length);

    const outcome = await forgetCallRemembered(item.id);
    state.busyId = null;

    if (outcome === 'failed') {
      state.items = before;
      state.problem = t('afterCall.forgetFailed', "Couldn't forget that. Try again?");
      render(`[data-fact-id="${item.id}"] .after-call-fact-forget`);
    } else {
      render();
    }
    callbacks.onChange(state.items.length);
  };

  const actions: RenderActions = {
    onStartEdit: (item) => {
      state.draft = splitDetail(item.detail).value;
      state.problem = null;
      state.statusNotice = null;
      notifyEditing(item.id);
      render('.after-call-edit-input');
      callbacks.onChange(state.items.length);
    },
    onCancelEdit: (item) => {
      state.problem = null;
      notifyEditing(null);
      render(`[data-fact-id="${item.id}"] .after-call-fact-edit`);
      callbacks.onChange(state.items.length);
    },
    onDraftChange: (value) => {
      state.draft = value;
    },
    onSave: (item, value) => {
      state.draft = value;
      void handleSave(item);
    },
    onForget: (item) => {
      void handleForget(item);
    },
  };

  render();

  return {
    element: container,
    setFacts: (nextFacts: readonly RememberedCallItem[]) => {
      state.items = [...nextFacts];
      if (state.editingId && !state.items.some((item) => item.id === state.editingId)) {
        notifyEditing(null);
      }
      render();
      callbacks.onChange(state.items.length);
    },
    getCount: () => state.items.length,
  };
}
