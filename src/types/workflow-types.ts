/**
 * Pure Workflow Domain Types (L2 Shared Kernel)
 *
 * Extracted from L1 `services/stores/workflow-store.ts` so L3 workflow execution
 * and template services depend on shared-kernel domain types rather than platform
 * persistence adapters.
 *
 * @module types/workflow-types
 */

export type TriggerType =
  'time' | 'phrase' | 'event' | 'location' | 'calendar' | 'device' | 'webhook';

export type WorkflowStatus = 'active' | 'paused' | 'disabled' | 'error';

export interface TimeTrigger {
  type: 'time';
  schedule: string;
  timezone?: string;
}

export interface PhraseTrigger {
  type: 'phrase';
  phrases: string[];
  requireExactMatch: boolean;
}

export interface EventTrigger {
  type: 'event';
  eventName: string;
  conditions?: Record<string, unknown>;
}

export interface LocationTrigger {
  type: 'location';
  locationName?: string;
  latitude?: number;
  longitude?: number;
  radiusMeters: number;
  triggerOn: 'enter' | 'exit' | 'both';
}

export interface CalendarTrigger {
  type: 'calendar';
  triggerOn: 'event_start' | 'event_end' | 'event_reminder';
  calendarId?: string;
  eventFilter?: {
    titleContains?: string;
    isAllDay?: boolean;
  };
  offsetMinutes?: number;
}

export interface DeviceTrigger {
  type: 'device';
  deviceId: string;
  deviceType: string;
  condition: {
    property: string;
    operator: 'equals' | 'not_equals' | 'greater_than' | 'less_than' | 'changes_to';
    value: unknown;
  };
}

export interface WebhookTrigger {
  type: 'webhook';
  webhookId: string;
  secretKey: string;
}

export type WorkflowTrigger =
  | TimeTrigger
  | PhraseTrigger
  | EventTrigger
  | LocationTrigger
  | CalendarTrigger
  | DeviceTrigger
  | WebhookTrigger;

export type ActionType =
  | 'send_text'
  | 'send_email'
  | 'add_task'
  | 'complete_task'
  | 'add_reminder'
  | 'play_music'
  | 'set_thermostat'
  | 'control_lights'
  | 'lock_doors'
  | 'request_ride'
  | 'order_groceries'
  | 'log_habit'
  | 'send_notification'
  | 'speak_message'
  | 'set_variable'
  | 'wait'
  | 'condition'
  | 'webhook'
  | 'custom';

export interface WorkflowAction {
  id: string;
  type: ActionType;
  name: string;
  params: Record<string, unknown>;
  condition?: {
    variable: string;
    operator: 'equals' | 'not_equals' | 'contains' | 'greater_than' | 'less_than' | 'is_set';
    value?: unknown;
    thenActions?: string[];
    elseActions?: string[];
  };
  waitSeconds?: number;
  onError?: 'continue' | 'stop' | 'retry';
  maxRetries?: number;
}

export interface WorkflowCondition {
  variable: string;
  operator: 'equals' | 'not_equals' | 'contains' | 'greater_than' | 'less_than' | 'is_set';
  value?: unknown;
}

export interface Workflow {
  id: string;
  userId: string;
  name: string;
  description?: string;
  status: WorkflowStatus;
  trigger: WorkflowTrigger;
  conditions: WorkflowCondition[];
  actions: WorkflowAction[];
  variables: Record<string, unknown>;
  category?: string;
  tags: string[];
  icon?: string;
  color?: string;
  runCount: number;
  lastRunAt?: string;
  lastRunStatus?: 'success' | 'partial' | 'failed';
  lastError?: string;
  isTemplate: boolean;
  templateId?: string;
  createdAt: string;
  updatedAt: string;
}
