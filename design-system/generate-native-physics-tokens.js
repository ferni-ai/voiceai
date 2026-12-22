#!/usr/bin/env node
/**
 * Generates native iOS SwiftUI (`FerniPhysics.swift`) and Android Jetpack Compose
 * (`FerniPhysics.kt`) spring & living-presence motion tokens from the single
 * source of truth in `design-system/tokens/physics.json`.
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

const SPRING_NAMES = ['snappy', 'gentle', 'bouncy', 'heavy', 'ethereal', 'organic'];

function parseSeconds(raw) {
  const s = String(raw).trim();
  if (s.endsWith('ms')) return Number.parseFloat(s.slice(0, -2)) / 1000;
  if (s.endsWith('s')) return Number.parseFloat(s.slice(0, -1));
  return Number.parseFloat(s);
}

function buildSwift(physics) {
  const springs = physics.physics.springs;
  const breath = physics.fluidMotion.breathing;
  const [minScale, maxScale] = breath.scale;
  const breathSeconds = parseSeconds(breath.duration);

  const springDecls = SPRING_NAMES.map((name) => {
    const s = springs[name];
    return `    public static let ${name} = FerniSpringToken(tension: ${s.tension}, friction: ${s.friction}, mass: ${s.mass})`;
  }).join('\n');

  return `// Generated from design-system/tokens/physics.json — do not edit by hand.
// Run: node design-system/generate-native-physics-tokens.js

import SwiftUI

/// Damped-spring physics token synced with \`design-system/tokens/physics.json\`.
public struct FerniSpringToken: Equatable, Sendable {
    public let tension: Double
    public let friction: Double
    public let mass: Double

    public init(tension: Double, friction: Double, mass: Double) {
        self.tension = tension
        self.friction = friction
        self.mass = mass
    }

    /// SwiftUI interpolating spring derived directly from the shared design token.
    public var animation: Animation {
        .interpolatingSpring(mass: mass, stiffness: tension, damping: friction)
    }
}

/// Canonical emotional spring tokens shared across Web, iOS, and Android.
public enum FerniPhysics {
${springDecls}
}

/// Living presence breathing & voice-envelope spring invariants.
public enum FerniPresencePhysics {
    public static let breathMinScale: Double = ${minScale}
    public static let breathMaxScale: Double = ${maxScale}
    public static let breathDurationSeconds: Double = ${breathSeconds}
    public static let handoffCrossfadeSeconds: Double = 0.4
    public static let audioScaleDeltaMax: Double = 0.032
    public static let inhaleImpulseVelocity: Double = 0.24

    /// Living presence motion freezes to calm neutral under Reduce Motion or Crisis Hold.
    public static func allowsLivingPresence(reduceMotion: Bool, isCrisisHeld: Bool) -> Bool {
        !reduceMotion && !isCrisisHeld
    }
}
`;
}

function buildKotlin(physics) {
  const springs = physics.physics.springs;
  const breath = physics.fluidMotion.breathing;
  const [minScale, maxScale] = breath.scale;
  const breathMs = Math.round(parseSeconds(breath.duration) * 1000);

  const springDecls = SPRING_NAMES.map((name) => {
    const s = springs[name];
    return `    val ${name} = FerniSpringSpec(tension = ${s.tension}f, friction = ${s.friction}f, mass = ${s.mass}f)`;
  }).join('\n');

  return `// Generated from design-system/tokens/physics.json — do not edit by hand.
// Run: node design-system/generate-native-physics-tokens.js

package ai.ferni.nativeapp.ui

import androidx.compose.animation.core.SpringSpec
import androidx.compose.animation.core.spring
import kotlin.math.sqrt

/** Damped-spring physics token synced with design-system/tokens/physics.json. */
data class FerniSpringSpec(
    val tension: Float,
    val friction: Float,
    val mass: Float,
) {
    /** Exact Compose SpringSpec using dampingRatio = c / (2 * sqrt(k * m)). */
    fun toComposeSpring(): SpringSpec<Float> {
        val critical = 2f * sqrt(tension * mass)
        val dampingRatio = if (critical > 0f) (friction / critical).coerceAtLeast(0.1f) else 1f
        return spring(dampingRatio = dampingRatio, stiffness = tension / mass)
    }
}

/** Canonical emotional spring tokens shared across Web, iOS, and Android. */
object FerniPhysics {
${springDecls}
}

/** Living presence breathing & voice-envelope spring invariants. */
object FerniPresencePhysics {
    const val BREATH_MIN_SCALE: Float = ${minScale}f
    const val BREATH_MAX_SCALE: Float = ${maxScale}f
    const val BREATH_DURATION_MS: Int = ${breathMs}
    const val AUDIO_SCALE_DELTA_MAX: Float = 0.032f
    const val INHALE_IMPULSE_VELOCITY: Float = 0.24f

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
