/**
 * DOM event bindings for the Your People relationship hub panel.
 *
 * @module ui/your-people/events
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { closeOnEscape } from '../../utils/accessibility.js';
import { apiFetch } from '../../utils/api-helpers.js';
import { openAddPerson } from '../add-person.ui.js';
import { openImportContacts } from '../import-contacts.ui.js';
import { openRelationshipInsights } from '../relationship-insights.ui.js';
import { toast } from '../whisper.ui.js';
import { settleWithin } from '../your-people-groups.js';
import { parseNudgesResponse, type Nudge } from '../your-people-nudges.js';
import type { Person, YourPeopleEventHandlers, YourPeopleState } from './types.js';

export interface PeopleLoadResult {
  people: Person[];
  nudges: Nudge[];
  error: string | null;
}

export async function fetchPeopleData(
  onError: (err: unknown) => void
): Promise<PeopleLoadResult> {
  try {
    let people: Person[] = [];
    let error: string | null = null;
    let nudges: Nudge[] = [];

    const contactsRes = await settleWithin(apiFetch('/api/contacts'));
    if (contactsRes.ok) {
      const contactsData = (await contactsRes.json()) as Person[] | { contacts?: Person[] };
      people = Array.isArray(contactsData) ? contactsData : (contactsData.contacts ?? []);
    } else {
      error = t('yourPeople.loadError');
    }

    const nudgesRes = await settleWithin(apiFetch('/api/contacts/nudges'));
    if (nudgesRes.ok) {
      nudges = parseNudgesResponse(await nudgesRes.json());
    }

    return { people, nudges, error };
  } catch (err) {
    onError(err);
    return { people: [], nudges: [], error: t('yourPeople.loadErrorRetry') };
  }
}

export function bindYourPeopleEvents(
  panelContainer: HTMLElement,
  handlers: YourPeopleEventHandlers
): () => void {
  panelContainer.querySelector('.yp-close')?.addEventListener('click', handlers.onClose);
  panelContainer
    .querySelector('.your-people-backdrop')
    ?.addEventListener('click', handlers.onClose);

  panelContainer.querySelector('.yp-error-retry')?.addEventListener('click', () => {
    handlers.onRetry();
  });

  const searchInput = panelContainer.querySelector('.yp-search-input') as HTMLInputElement;
  searchInput?.addEventListener('input', (e) => {
    handlers.onSearchChange((e.target as HTMLInputElement).value);
  });

  panelContainer.querySelectorAll('.yp-filter').forEach((btn) => {
    btn.addEventListener('click', () => {
      const filter = btn.getAttribute('data-filter') as YourPeopleState['activeFilter'];
      if (filter) {
        handlers.onFilterChange(filter);
      }
    });
  });

  panelContainer.querySelectorAll('.yp-nudge').forEach((nudge) => {
    const handleNudgeActivation = () => {
      const contactId = nudge.getAttribute('data-contact-id');
      if (contactId) {
        handlers.onOpenPerson(contactId);
      }
    };
    nudge.addEventListener('click', handleNudgeActivation);
    nudge.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ') {
        e.preventDefault();
        handleNudgeActivation();
      }
    });
  });

  panelContainer.querySelectorAll('.yp-person').forEach((person) => {
    const handlePersonActivation = () => {
      const contactId = person.getAttribute('data-contact-id');
      if (contactId) {
        handlers.onOpenPerson(contactId);
      }
    };
    person.addEventListener('click', handlePersonActivation);
    person.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ') {
        e.preventDefault();
        handlePersonActivation();
      }
    });
  });

  panelContainer.querySelectorAll('[data-action="add-person"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openAddPerson({
        onSuccess: () => {
          handlers.onReload();
        },
      });
    });
  });

  panelContainer.querySelectorAll('[data-action="import-contacts"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openImportContacts({
        onSuccess: (count) => {
          toast.success(tp('toasts.contactsImported', count));
          handlers.onReload();
        },
      });
    });
  });

  panelContainer.querySelector('#yp-insights-btn')?.addEventListener('click', () => {
    openRelationshipInsights({
      onSelectPerson: (contactId) => {
        handlers.onOpenPerson(contactId);
      },
    });
  });

  // One Escape closes one dialog: the top one, not every dialog stacked under it
  return closeOnEscape(panelContainer, handlers.isOpen, handlers.onClose);
}
