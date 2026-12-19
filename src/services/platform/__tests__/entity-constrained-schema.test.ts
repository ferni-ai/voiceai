import { describe, expect, it } from 'vitest';
import {
  compileEntityConstrainedSchema,
  verifyEntityGroundedPayload,
  type ConstrainedToolBlueprint,
  type VerifiedOntologyEntity,
} from '../entity-constrained-schema.js';

const SEND_MESSAGE_BLUEPRINT: ConstrainedToolBlueprint = {
  toolName: 'send_grounded_message',
  description: 'Send a message strictly to a verified active contact entity.',
  entityFields: [
    {
      fieldName: 'recipientContactId',
      entityKind: 'contact',
      required: true,
      description: 'Verified contact entity ID',
    },
  ],
  plainFields: [
    {
      fieldName: 'message',
      type: 'string',
      required: true,
      description: 'Message body',
    },
  ],
};

const LIVE_ENTITIES: readonly VerifiedOntologyEntity[] = [
  { id: 'contact_mom', kind: 'contact', displayLabel: 'Mom', active: true },
  { id: 'contact_old', kind: 'contact', displayLabel: 'Archived', active: false },
  { id: 'acct_checking', kind: 'financial_account', displayLabel: 'Checking', active: true },
];

describe('entity-constrained-schema', () => {
  it('binds active entity IDs into strict enum schemas and blocks hallucinated or inactive IDs', () => {
    const compiled = compileEntityConstrainedSchema(SEND_MESSAGE_BLUEPRINT, LIVE_ENTITIES);

    expect(compiled.executable).toBe(true);
    expect(compiled.inputSchema.properties.recipientContactId?.enum).toEqual(['contact_mom']);
    expect(compiled.inputSchema.additionalProperties).toBe(false);

    const ok = verifyEntityGroundedPayload(SEND_MESSAGE_BLUEPRINT, LIVE_ENTITIES, {
      recipientContactId: 'contact_mom',
      message: 'Running 5 min late',
    });
    expect(ok.valid).toBe(true);

    const hallucinated = verifyEntityGroundedPayload(SEND_MESSAGE_BLUEPRINT, LIVE_ENTITIES, {
      recipientContactId: 'contact_hallucinated_999',
      message: 'Hello',
    });
    expect(hallucinated.valid).toBe(false);
    expect(hallucinated.violations[0]).toContain('Ungrounded contact ID');

    const wrongKind = verifyEntityGroundedPayload(SEND_MESSAGE_BLUEPRINT, LIVE_ENTITIES, {
      recipientContactId: 'acct_checking',
      message: 'Hello',
    });
    expect(wrongKind.valid).toBe(false);
  });

  it('marks tools non-executable when a required entity kind has zero active grounded entities', () => {
    const compiled = compileEntityConstrainedSchema(SEND_MESSAGE_BLUEPRINT, [
      { id: 'acct_checking', kind: 'financial_account', displayLabel: 'Checking', active: true },
    ]);
    expect(compiled.executable).toBe(false);
    expect(compiled.ungroundedRequiredFields).toEqual(['recipientContactId']);
  });
});
