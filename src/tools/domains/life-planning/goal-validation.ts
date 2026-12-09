import { sanitizePlainText, parseAmount, isValidAmount } from '../../validation.js';

const MAX_TITLE_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_NOTES_LENGTH = 5000;
const MAX_TARGET_VALUE = 100_000_000;

export function validateGoalTitle(title: unknown): {
  valid: boolean;
  sanitized?: string;
  error?: string;
} {
  if (!title || typeof title !== 'string') {
    return { valid: false, error: 'Goal title is required' };
  }
  const sanitized = sanitizePlainText(title, MAX_TITLE_LENGTH);
  if (sanitized.length < 2) {
    return { valid: false, error: 'Goal title must be at least 2 characters' };
  }
  return { valid: true, sanitized };
}

export function validateGoalDescription(desc: unknown): {
  valid: boolean;
  sanitized?: string;
  error?: string;
} {
  if (!desc) {
    return { valid: true, sanitized: '' };
  }
  if (typeof desc !== 'string') {
    return { valid: false, error: 'Description must be a string' };
  }
  return { valid: true, sanitized: sanitizePlainText(desc, MAX_DESCRIPTION_LENGTH) };
}

export function validateTargetValue(value: unknown): {
  valid: boolean;
  sanitized?: number;
  error?: string;
} {
  if (value === undefined || value === null) {
    return { valid: true };
  }
  const parsed = parseAmount(value as string | number);
  if (parsed === null || !isValidAmount(parsed, 0, MAX_TARGET_VALUE)) {
    return {
      valid: false,
      error: `Invalid target value: must be between 0 and ${MAX_TARGET_VALUE.toLocaleString()}`,
    };
  }
  return { valid: true, sanitized: parsed };
}

export function validateGoalNotes(notes: unknown): {
  valid: boolean;
  sanitized?: string;
  error?: string;
} {
  if (!notes) {
    return { valid: true, sanitized: '' };
  }
  if (typeof notes !== 'string') {
    return { valid: false, error: 'Notes must be a string' };
  }
  return { valid: true, sanitized: sanitizePlainText(notes, MAX_NOTES_LENGTH) };
}
