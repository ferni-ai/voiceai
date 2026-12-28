/**
 * Build-time switches for ferni.ai, read from the build's environment. Each is
 * off unless its variable is "on", so a plain build is the site as it was.
 *
 * HERO_VOICE_ORB (#5367): the hero's "Hear Ferni say hello" plays a recorded
 * greeting with captions while the orb moves with his voice. Off: it asks the
 * landing TTS route for the greeting on every tap, as before.
 */
module.exports = {
  heroVoiceOrb: process.env.HERO_VOICE_ORB === 'on',
};
