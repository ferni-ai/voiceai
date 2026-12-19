/**
 * Pure relationship insights, attention scoring, search filtering, and LLM context formatting.
 *
 * @module services/contacts/contact-relationship/insights-and-search
 */

import { daysSinceLastInteraction, formatDaysAgo } from '../last-interaction.js';
import { RELATIONSHIP_ALIASES } from '../relationship-aliases.js';
import { isRememberedContact } from '../remembered-contacts.js';
import type { ContactInsight, ContactRelationship } from './types.js';

/** Days without contact before someone needs attention (Your People's "Needs attention" too) */
export const NEEDS_ATTENTION_AFTER_DAYS = 14;

export function buildRelationshipInsights(
  contacts: readonly ContactRelationship[],
  now: Date = new Date()
): ContactInsight[] {
  const active = contacts.filter((c) => !isRememberedContact(c));
  const insights: ContactInsight[] = [];

  for (const contact of active) {
    if (
      contact.pendingFollowUp !== undefined &&
      !contact.pendingFollowUp.completed &&
      contact.pendingFollowUp.dueDate < now
    ) {
      insights.push({
        contactId: contact.contactId,
        contactName: contact.name,
        insightType: 'follow-up',
        message: `Follow-up with ${contact.name} is overdue: "${contact.pendingFollowUp.reason}"`,
        priority: contact.pendingFollowUp.priority,
        suggestedAction: `Reach out to ${contact.name}`,
      });
    }

    const daysSinceContact = daysSinceLastInteraction(contact, now);
    if (daysSinceContact === null) continue;

    if (daysSinceContact > 30 && (contact.strengthScore ?? 0) > 30) {
      insights.push({
        contactId: contact.contactId,
        contactName: contact.name,
        insightType: 'weakening',
        message: `You haven't connected with ${contact.name} in ${daysSinceContact} days`,
        priority: daysSinceContact > 60 ? 'high' : 'medium',
        suggestedAction: `Send ${contact.name} a quick message to check in`,
      });
    }

    if (
      (contact.relationship === 'family' || contact.relationship === 'friend') &&
      daysSinceContact > 14
    ) {
      insights.push({
        contactId: contact.contactId,
        contactName: contact.name,
        insightType: 'overdue',
        message: `It's been ${daysSinceContact} days since you last talked to ${contact.name}`,
        priority: 'medium',
      });
    }
  }

  const priorityOrder = { high: 0, medium: 1, low: 2 };
  insights.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);
  return insights;
}

export function selectContactsNeedingAttention(
  contacts: readonly ContactRelationship[],
  limit: number,
  now: Date = new Date()
): ContactRelationship[] {
  const active = contacts.filter((c) => !isRememberedContact(c));
  const scored = active.map((contact) => {
    const daysSinceContact = daysSinceLastInteraction(contact, now);
    const followUp = contact.pendingFollowUp;
    const overdue = followUp !== undefined && !followUp.completed && followUp.dueDate < now;
    let score = overdue ? 100 : 0;

    score += Math.min(50, daysSinceContact ?? 0);
    if (contact.relationship === 'family') score += 20;
    if (contact.relationship === 'friend') score += 10;
    if (contact.strengthScore !== undefined) score += contact.strengthScore / 5;

    return {
      contact,
      score,
      due: overdue || (daysSinceContact ?? 0) > NEEDS_ATTENTION_AFTER_DAYS,
    };
  });

  return scored
    .filter((s) => s.due)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.contact);
}

function resolveRelationshipAlias(queryLower: string): string | null {
  for (const [relType, aliases] of Object.entries(RELATIONSHIP_ALIASES)) {
    if (aliases.includes(queryLower)) {
      return relType;
    }
  }
  return null;
}

function matchesRelationshipAlias(
  contact: ContactRelationship,
  matchingRelationshipType: string | null,
  queryLower: string
): boolean {
  if (matchingRelationshipType === null || contact.relationship !== matchingRelationshipType) {
    return false;
  }
  const notesLower = contact.notes?.toLowerCase() ?? '';
  if (
    notesLower.includes(queryLower) ||
    notesLower.includes('mom') ||
    notesLower.includes('mother')
  ) {
    return true;
  }
  return queryLower === 'mom' || queryLower === 'mother' || queryLower === 'mama';
}

export function filterContactsByQuery(
  contacts: readonly ContactRelationship[],
  queryLower: string
): ContactRelationship[] {
  const matchingRelationshipType = resolveRelationshipAlias(queryLower);

  return contacts.filter((contact) => {
    if (matchesRelationshipAlias(contact, matchingRelationshipType, queryLower)) return true;
    if (contact.name.toLowerCase().includes(queryLower)) return true;
    if (contact.email?.toLowerCase().includes(queryLower) === true) return true;
    if (contact.phone?.includes(queryLower) === true) return true;
    if (contact.notes?.toLowerCase().includes(queryLower) === true) return true;
    if (contact.topics.some((t) => t.topic.toLowerCase().includes(queryLower))) return true;
    return contact.recentContext.some((c) => c.toLowerCase().includes(queryLower));
  });
}

export function formatContactContext(contact: ContactRelationship): string {
  const daysSinceContact = daysSinceLastInteraction(contact);
  const lines: string[] = [
    contact.relationship !== undefined
      ? `${contact.name} (${contact.relationship}):`
      : `${contact.name}:`,
    `- Last contact: ${formatDaysAgo(daysSinceContact) ?? 'none recorded yet (do not guess)'}`,
    `- Total interactions: ${contact.interactionCount}`,
  ];

  if (contact.strengthScore !== undefined) {
    lines.push(`- Strength: ${contact.strengthScore}/100`);
  }
  if (contact.preferredChannel !== undefined) {
    lines.push(`- Prefers: ${contact.preferredChannel}`);
  }
  if (contact.avgResponseTimeHours !== undefined && contact.avgResponseTimeHours !== 0) {
    lines.push(`- Usually responds within: ${Math.round(contact.avgResponseTimeHours)} hours`);
  }
  if (contact.topics.length > 0) {
    const topTopics = [...contact.topics]
      .sort((a, b) => b.mentionCount - a.mentionCount)
      .slice(0, 3)
      .map((t) => t.topic);
    lines.push(`- Common topics: ${topTopics.join(', ')}`);
  }
  if (contact.recentContext.length > 0) {
    lines.push('- Recent context:');
    for (const entry of contact.recentContext.slice(0, 3)) {
      lines.push(`  - ${entry}`);
    }
  }
  if (contact.pendingFollowUp !== undefined && !contact.pendingFollowUp.completed) {
    lines.push(`- PENDING FOLLOW-UP: ${contact.pendingFollowUp.reason}`);
  }

  return `${lines.join('\n')}\n`;
}
