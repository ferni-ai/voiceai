/**
 * Workflow Template Library
 *
 * Pre-built workflow templates for common life automation scenarios.
 * Users can browse, customize, and activate these templates (categories:
 * TemplateCategory). `icon` is a brand icon name, never a glyph.
 *
 * Template definitions live in sibling `*-templates.ts` catalog modules;
 * this module owns the `TemplateLibrary` registry, search, instantiation,
 * and singleton lifecycle.
 *
 * @module services/workflows/templates/template-library
 */

import { createLogger } from '../../../utils/safe-logger.js';
import type {
  WorkflowTrigger,
  WorkflowAction,
  WorkflowCondition,
  Workflow,
} from '../../../types/workflow-types.js';
import type { TemplateIconName } from './template-icons.js';
import { DAILY_ROUTINE_TEMPLATES } from './daily-routine-templates.js';
import { EVENT_AND_LOCATION_TEMPLATES } from './event-and-location-templates.js';
import { HOME_AND_LIFE_TEMPLATES } from './home-and-life-templates.js';
import { MINDFULNESS_TEMPLATES } from './mindfulness-templates.js';
import type { TemplateCategory, TemplateVariable } from './template-types.js';

export type { TemplateCategory } from './template-types.js';

const log = createLogger({ module: 'template-library' });

// ============================================================================
// TYPES
// ============================================================================

export interface WorkflowTemplate {
  id: string;
  name: string;
  description: string;
  category: TemplateCategory;
  icon: TemplateIconName;

  // The workflow definition
  trigger: WorkflowTrigger;
  conditions: WorkflowCondition[];
  actions: WorkflowAction[];

  // Customization options
  variables: TemplateVariable[];

  // Template metadata
  estimatedTimeToSetup: string; // e.g., "2 minutes"
  tags: string[];
  popularity: number;
  featured: boolean;

  // Requirements
  requiredIntegrations: string[];
  requiredPermissions: string[];
}

// ============================================================================
// TEMPLATE DEFINITIONS
// ============================================================================

const WORKFLOW_TEMPLATES: WorkflowTemplate[] = [
  ...DAILY_ROUTINE_TEMPLATES,
  ...HOME_AND_LIFE_TEMPLATES,
  ...MINDFULNESS_TEMPLATES,
  ...EVENT_AND_LOCATION_TEMPLATES,
];

// ============================================================================
// TEMPLATE LIBRARY CLASS
// ============================================================================

export class TemplateLibrary {
  private templates = new Map<string, WorkflowTemplate>();

  constructor() {
    // Load built-in templates
    for (const template of WORKFLOW_TEMPLATES) {
      this.templates.set(template.id, template);
    }
    log.info({ count: this.templates.size }, 'Template library initialized');
  }

  // ==========================================================================
  // QUERIES
  // ==========================================================================

  /**
   * Get all templates
   */
  getAll(): WorkflowTemplate[] {
    return Array.from(this.templates.values());
  }

  /**
   * Get template by ID
   */
  getById(templateId: string): WorkflowTemplate | undefined {
    return this.templates.get(templateId);
  }

  /**
   * Get templates by category
   */
  getByCategory(category: TemplateCategory): WorkflowTemplate[] {
    return this.getAll().filter((t) => t.category === category);
  }

  /**
   * Get featured templates
   */
  getFeatured(): WorkflowTemplate[] {
    return this.getAll()
      .filter((t) => t.featured)
      .sort((a, b) => b.popularity - a.popularity);
  }

  /**
   * Search templates
   */
  search(query: string): WorkflowTemplate[] {
    const lowerQuery = query.toLowerCase();
    return this.getAll().filter(
      (t) =>
        t.name.toLowerCase().includes(lowerQuery) ||
        t.description.toLowerCase().includes(lowerQuery) ||
        t.tags.some((tag) => tag.toLowerCase().includes(lowerQuery))
    );
  }

  /**
   * Get popular templates
   */
  getPopular(limit = 10): WorkflowTemplate[] {
    return this.getAll()
      .sort((a, b) => b.popularity - a.popularity)
      .slice(0, limit);
  }

  // ==========================================================================
  // INSTANTIATION
  // ==========================================================================

  /**
   * Create a workflow from a template
   */
  createFromTemplate(
    templateId: string,
    userId: string,
    variables: Record<string, unknown> = {}
  ): Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'> | null {
    const template = this.templates.get(templateId);
    if (!template) {
      return null;
    }

    // Apply variables to trigger
    const trigger = this.applyVariables(template.trigger, variables);

    // Apply variables to actions
    const actions = template.actions.map((action) => ({
      ...action,
      params: this.applyVariablesToObject(action.params, variables),
    }));

    return {
      userId,
      name: template.name,
      description: template.description,
      status: 'paused', // Start paused so user can review
      trigger,
      conditions: template.conditions,
      actions,
      variables,
      category: template.category,
      tags: [...template.tags],
      icon: template.icon,
      runCount: 0,
      isTemplate: false,
      templateId,
    };
  }

  /**
   * Apply variables to a trigger
   */
  private applyVariables(
    trigger: WorkflowTrigger,
    variables: Record<string, unknown>
  ): WorkflowTrigger {
    if (trigger.type === 'time') {
      const time = variables.wakeTime || variables.exerciseTime || variables.bedtime;
      if (typeof time === 'string') {
        const [hours, minutes] = time.split(':').map(Number);
        return {
          ...trigger,
          schedule: `${minutes} ${hours} * * *`,
        };
      }
    }
    return trigger;
  }

  /**
   * Apply variables to an object (recursive)
   */
  private applyVariablesToObject(
    obj: Record<string, unknown>,
    variables: Record<string, unknown>
  ): Record<string, unknown> {
    const result: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(obj)) {
      if (typeof value === 'string') {
        result[key] = this.interpolateString(value, variables);
      } else if (typeof value === 'object' && value !== null) {
        result[key] = this.applyVariablesToObject(value as Record<string, unknown>, variables);
      } else {
        result[key] = value;
      }
    }

    return result;
  }

  /**
   * Interpolate variables in a string
   */
  private interpolateString(str: string, variables: Record<string, unknown>): string {
    return str.replace(/\{\{(\w+)\}\}/g, (_, name) => {
      const value = variables[name];
      return value !== undefined ? String(value) : `{{${name}}}`;
    });
  }

  // ==========================================================================
  // CATEGORIES
  // ==========================================================================

  /**
   * Get all categories with counts
   */
  getCategories(): Array<{ category: TemplateCategory; count: number; label: string }> {
    const counts = new Map<TemplateCategory, number>();

    for (const template of this.templates.values()) {
      counts.set(template.category, (counts.get(template.category) || 0) + 1);
    }

    const labels: Record<TemplateCategory, string> = {
      morning_routine: 'Morning routines',
      work_productivity: 'Focus & flow',
      health_fitness: 'Taking care of yourself',
      home_automation: 'Your home',
      financial: 'Money stuff',
      social: 'Staying connected',
      travel: 'Getting around',
      evening_routine: 'Wind-down rituals',
      custom: 'Start from scratch',
    };

    return Array.from(counts.entries()).map(([category, count]) => ({
      category,
      count,
      label: labels[category],
    }));
  }
}

// ============================================================================
// SINGLETON
// ============================================================================

let templateLibraryInstance: TemplateLibrary | null = null;

export function getTemplateLibrary(): TemplateLibrary {
  if (!templateLibraryInstance) {
    templateLibraryInstance = new TemplateLibrary();
  }
  return templateLibraryInstance;
}

export function resetTemplateLibrary(): void {
  templateLibraryInstance = null;
}
