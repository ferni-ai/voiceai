/**
 * Whether this process runs on a deployed host, where memory must persist.
 *
 * Production sets NODE_ENV=production. The dev UI host (Cloud Run ferni-ui-dev) runs with
 * NODE_ENV=staging and FIRESTORE_DATABASE=ferni-dev, so a NODE_ENV check alone sent it to the
 * in-memory stores: saves answered 200, were lost on restart and differed across instances.
 * Cloud Run sets K_SERVICE on every service, so it counts as deployed too. Local runs and
 * tests have neither and keep the in-memory stores.
 *
 * @module memory/runtime/deployed-host
 */
export function isDeployedHost(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === 'production' || Boolean(env.K_SERVICE);
}
