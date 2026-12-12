/**
 * RESOURCE_SITES is the house-facts list of helping websites. Every helpline the referral flow
 * offers names its site, so each of those sites must be on the list: a site the list drops, or
 * an old site put back in place of the one the referral now names, goes red here.
 */
import { describe, expect, it } from 'vitest';

import { REFERRAL_RESOURCES } from '../../../../services/principal-alignment/human-referral.js';
import { RESOURCE_SITES } from '../helplines.js';

const onTheList = (url: string): boolean => {
  const host = new URL(url).hostname;
  return RESOURCE_SITES.some((site) => host === site || host.endsWith(`.${site}`));
};

describe('RESOURCE_SITES', () => {
  it('lists the site of every helpline the referral flow offers', () => {
    const sites = Object.values(REFERRAL_RESOURCES)
      .flat()
      .flatMap((r) => (r.phone && r.url ? [r.url] : []));
    expect(sites.length).toBeGreaterThan(0);
    expect(sites.filter((url) => !onTheList(url))).toEqual([]);
  });
});
