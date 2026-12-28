#!/usr/bin/env node
/**
 * Generates the native motion tokens the apps read, from design-system/tokens/physics.json:
 * - iOS FerniPhysics.swift: the persona handoff crossfade (fluidMotion.morphing.duration),
 *   read by Tokens/Room.swift.
 * - Android FerniPhysics.kt: the avatar breath (fluidMotion.breathing scale and duration),
 *   read by ui/FerniAvatar.kt, with the living-presence check it uses.
 * Only tokens with a caller are written, and every value comes from physics.json.
 * build:design-system runs this, so `pnpm tokens:drift` fails when a committed output
 * is not what it writes.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { writeIfChanged } from './lib/write-if-changed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(__dirname);

const PHYSICS_JSON_PATH = path.join(__dirname, 'tokens/physics.json');
const SWIFT_OUT = path.join(
  ROOT,
  'apps/ios-native/Packages/FerniDesign/Sources/FerniDesign/Tokens/FerniPhysics.swift'
);
const KOTLIN_OUT = path.join(
  ROOT,
  'apps/android-native/app/src/main/java/ai/ferni/nativeapp/ui/FerniPhysics.kt'
);

/** '400ms' or '4s' in seconds; a value that doesn't parse stops the build. */
function parseSeconds(raw, key) {
  const s = String(raw).trim();
  const seconds = s.endsWith('ms')
    ? Number.parseFloat(s.slice(0, -2)) / 1000
    : Number.parseFloat(s.endsWith('s') ? s.slice(0, -1) : s);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new Error(`physics.json ${key}: "${raw}" is not a duration`);
  }
  return seconds;
}

/** The breath's [min, max] scale; anything else stops the build. */
function breathScale(breath) {
  const [min, max] = breath.scale ?? [];
  if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) {
    throw new Error(`physics.json fluidMotion.breathing.scale: ${JSON.stringify(breath.scale)}`);
  }
  return [min, max];
}

function buildSwift(physics) {
  const handoff = parseSeconds(
    physics.fluidMotion.morphing.duration,
    'fluidMotion.morphing.duration'
  );
  return `// Generated from design-system/tokens/physics.json — do not edit by hand.
// Run: node design-system/generate-native-physics-tokens.js

/// Motion tokens shared with web and Android.
public enum FerniPresencePhysics {
    /// Persona handoff crossfade (fluidMotion.morphing.duration).
    public static let handoffCrossfadeSeconds: Double = ${handoff}
}
`;
}

function buildKotlin(physics) {
  const breath = physics.fluidMotion.breathing;
  const [minScale, maxScale] = breathScale(breath);
  const breathMs = Math.round(
    parseSeconds(breath.duration, 'fluidMotion.breathing.duration') * 1000
  );
  return `// Generated from design-system/tokens/physics.json — do not edit by hand.
// Run: node design-system/generate-native-physics-tokens.js

package ai.ferni.nativeapp.ui

/** The avatar breath (fluidMotion.breathing), shared with web and iOS. */
object FerniPresencePhysics {
    const val BREATH_MIN_SCALE: Float = ${minScale}f
    const val BREATH_MAX_SCALE: Float = ${maxScale}f
    const val BREATH_DURATION_MS: Int = ${breathMs}

    /** Living presence motion freezes to calm neutral under Reduce Motion or Crisis Hold. */
    fun allowsLivingPresence(reduceMotion: Boolean, hadCrisis: Boolean): Boolean =
        !reduceMotion && !hadCrisis
}
`;
}

const raw = JSON.parse(fs.readFileSync(PHYSICS_JSON_PATH, 'utf8'));
writeIfChanged(SWIFT_OUT, buildSwift(raw));
writeIfChanged(KOTLIN_OUT, buildKotlin(raw));
console.log('Generated FerniPhysics.swift and FerniPhysics.kt from physics.json');
