/**
 * Workflow Template Catalog Types
 *
 * Pure structural types for built-in workflow template definitions so catalog
 * modules remain decoupled from L1 store modules while staying structurally
 * assignable to `WorkflowTemplate`.
 *
 * @module services/workflows/templates/template-types
 */

import type { TemplateIconName } from './template-icons.js';

export type TemplateCategory =
  | 'morning_routine'
  | 'work_productivity'
  | 'health_fitness'
  | 'home_automation'
  | 'financial'
  | 'social'
  | 'travel'
  | 'evening_routine'
  | 'custom';

export interface TemplateVariable {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'time' | 'location';
  label: string;
  description?: string;
  defaultValue: unknown;
  required: boolean;
}

type BuiltinTemplateTrigger =
  | { type: 'time'; schedule: string; timezone?: string }
  | {
      type: 'calendar';
      triggerOn: 'event_start' | 'event_end' | 'event_reminder';
      calendarId?: string;
      eventFilter?: { titleContains?: string; isAllDay?: boolean };
      offsetMinutes?: number;
    }
  | {
      type: 'location';
      locationName?: string;
      latitude?: number;
      longitude?: number;
      radiusMeters: number;
      triggerOn: 'enter' | 'exit' | 'both';
    }
  | { type: 'event'; eventName: string; conditions?: Record<string, unknown> };

type BuiltinTemplateActionType =
  | 'speak_message'
  | 'custom'
  | 'log_habit'
  | 'send_notification'
  | 'control_lights'
  | 'set_thermostat'
  | 'add_reminder';

interface BuiltinTemplateAction {
  id: string;
  type: BuiltinTemplateActionType;
  name: string;
  params: Record<string, unknown>;
}

export interface BuiltinTemplateDefinition {
  id: string;
  name: string;
  description: string;
  category: TemplateCategory;
  icon: TemplateIconName;
  trigger: BuiltinTemplateTrigger;
  conditions: never[];
  actions: BuiltinTemplateAction[];
  variables: TemplateVariable[];
  estimatedTimeToSetup: string;
  tags: string[];
  popularity: number;
  featured: boolean;
  requiredIntegrations: string[];
  requiredPermissions: string[];
}
