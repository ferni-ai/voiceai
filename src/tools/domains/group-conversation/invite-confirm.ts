/**
 * What inviteParticipant reads back before the owner's yes (outreach-confirm.ts):
 * the person and the number that will ring into this call (issue #3979). It asks
 * only with GROUP_CALL on, the one state in which the tool can dial. With it off
 * the tool dials nobody and says so, and a read-back would ask a yes for a call
 * that never rings.
 *
 * @module tools/domains/group-conversation/invite-confirm
 */

import { flagOn } from '../../../config/env-flag.js';
import type { ConfirmSpec } from '../communication/outreach/outreach-confirm.js';

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export const inviteConfirm: ConfirmSpec = {
  applies: () => flagOn('GROUP_CALL'),
  // eslint-disable-next-line @typescript-eslint/require-await -- ConfirmSpec.prepare is async; this read-back needs no I/O
  prepare: async (args) => {
    const phone = text(args.phoneNumber);
    if (!phone) return "Nothing was dialed: I couldn't tell which number to call.";
    const name = text(args.name);
    const who = name ? `${name} at ${phone}` : phone;
    return { args, readBack: `a call to ${who}, to add them to this call` };
  },
};
