/**
 * The `domain` field a newly written fact carries.
 *
 * FACT_DOMAIN off: no field at all, so v1 and v2 writes stay byte-identical to today.
 * FACT_DOMAIN on: the classifier's domain, failing closed to the unclassified bucket.
 *
 * @module memory/writer/fact-domain-field
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { classifyFactDomain, type FactDomain } from '../domain/fact-domain.js';

export interface FactDomainField {
  readonly domain?: FactDomain;
}

export function factDomainField(attribute: string, value: string, env: Env): FactDomainField {
  return flagOn('FACT_DOMAIN', env) ? { domain: classifyFactDomain({ attribute, value }) } : {};
}
