import { expect, it, vi } from 'vitest';

const loaded = vi.hoisted(() => ({ memory: false }));

vi.mock('../../../memory/index.js', () => {
  loaded.memory = true;
  return {};
});
vi.mock('../contact-relationship-service.js', () => ({}));
vi.mock('../../identity/contacts/contacts-management.js', () => ({}));

it('importing person removal does not load the memory stores into the contact routes', async () => {
  await import('../person-removal.js');
  expect(loaded.memory).toBe(false);
});
