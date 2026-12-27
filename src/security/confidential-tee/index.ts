/**
 * Public entry point for "Ferni Vault" Confidential GPU TEE (OpenPcc).
 *
 * @module security/confidential-tee
 */

export {
  isFerniVaultTeeEnabled,
  isSensitiveVaultWorkload,
  routeVaultWorkload,
} from './vault-router.js';
