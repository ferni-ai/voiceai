/**
 * In-call Connect chip flag (#3331). Off by default.
 *
 * Only a build with `VITE_CONNECT_CHIP=true` renders the one-tap in-call
 * `/connect#i=<invite>` chip when the voice agent pushes a `connect_invite`
 * over the room data channel.
 */
export function isConnectChipOn(): boolean {
  return import.meta.env.VITE_CONNECT_CHIP === 'true';
}
