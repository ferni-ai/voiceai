import { describe, expect, it } from 'vitest';
import {
  classifyIntent,
  generateSemanticMessage,
  inferRelationshipStage,
  quickGenerate,
} from '../semantic-message-system.js';

describe('semantic-message-system', () => {
  it('classifies high-priority and emotional message intents accurately', () => {
    expect(classifyIntent('wish her a happy birthday')).toBe('birthday_wish');
    expect(classifyIntent('say good morning to Mom')).toBe('morning_greeting');
    expect(classifyIntent('tell her I love her')).toBe('express_love');
    expect(classifyIntent('ask about the garage door sensor calibration')).toBe('custom');
  });

  it('infers relationship stages across family, friends, and new contacts', () => {
    expect(inferRelationshipStage('Mother')).toBe('deep');
    expect(inferRelationshipStage('best friend')).toBe('established');
    expect(inferRelationshipStage('colleague')).toBe('building');
    expect(inferRelationshipStage('dentist')).toBe('new');
  });

  it('generates structured message and SSML output via quickGenerate', () => {
    const result = quickGenerate('say good morning', 'Mom', 'mother', 'Seth', false);
    expect(result.metadata.intent).toBe('morning_greeting');
    expect(result.metadata.relationshipStage).toBe('deep');
    expect(result.message.length).toBeGreaterThan(10);
    expect(result.ssmlMessage).toContain('<break time="0.5s"/>');
    expect(result.components.opening.length).toBeGreaterThan(0);
    expect(result.components.close.length).toBeGreaterThan(0);
  });

  it('falls back to originalRequest for custom intents', () => {
    const result = generateSemanticMessage({
      originalRequest: 'Let her know the package arrived on the porch.',
      intent: 'custom',
      sender: { userId: 'u1', userName: 'Seth' },
      recipient: { contactName: 'Elena', relationship: 'neighbor', stage: 'building' },
      time: {
        timeOfDay: 'afternoon',
        dayOfWeek: 'Tuesday',
        isWeekend: false,
        season: 'spring',
        isHolidaySeason: false,
      },
      isVoicemail: true,
    });

    expect(result.components.mainMessage).toBe('Let her know the package arrived on the porch.');
    expect(result.message).toContain('package arrived on the porch');
  });
});
