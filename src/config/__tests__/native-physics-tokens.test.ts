import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

interface SpringToken {
  tension: number;
  friction: number;
  mass: number;
}

interface PhysicsTokenFile {
  physics: {
    springs: Record<string, SpringToken | string>;
  };
  fluidMotion: {
    breathing: {
      scale: [number, number];
      duration: string;
    };
    morphing: {
      duration: string;
    };
  };
}

function isSpringToken(value: SpringToken | string): value is SpringToken {
  return typeof value === 'object' && value !== null && 'tension' in value;
}

function parseSeconds(raw: string): number {
  if (raw.endsWith('ms')) return Number.parseFloat(raw) / 1000;
  return Number.parseFloat(raw);
}

describe('cross-platform native physics tokens', () => {
  const physicsJson = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'design-system/tokens/physics.json'), 'utf8')
  ) as PhysicsTokenFile;
  const swiftSource = fs.readFileSync(
    path.join(
      ROOT,
      'apps/ios-native/Packages/FerniDesign/Sources/FerniDesign/Tokens/FerniPhysics.swift'
    ),
    'utf8'
  );
  const kotlinSource = fs.readFileSync(
    path.join(ROOT, 'apps/android-native/app/src/main/java/ai/ferni/nativeapp/ui/FerniPhysics.kt'),
    'utf8'
  );

  it('syncs every spring token from design-system/tokens/physics.json into iOS Swift and Android Kotlin', () => {
    const springEntries = Object.entries(physicsJson.physics.springs).filter(
      (entry): entry is [string, SpringToken] => isSpringToken(entry[1])
    );
    expect(springEntries.length).toBeGreaterThanOrEqual(6);

    for (const [name, spring] of springEntries) {
      const swiftLine = `public static let ${name} = FerniSpringToken(tension: ${spring.tension}, friction: ${spring.friction}, mass: ${spring.mass})`;
      const kotlinLine = `val ${name} = FerniSpringSpec(tension = ${spring.tension}f, friction = ${spring.friction}f, mass = ${spring.mass}f)`;
      expect(swiftSource).toContain(swiftLine);
      expect(kotlinSource).toContain(kotlinLine);
    }
  });

  it('syncs breathing & crisis/reduce-motion living presence invariants across iOS and Android', () => {
    const [scaleMin, scaleMax] = physicsJson.fluidMotion.breathing.scale;
    const breathSeconds = parseSeconds(physicsJson.fluidMotion.breathing.duration);
    const breathMs = Math.round(breathSeconds * 1000);
    const handoffSeconds = parseSeconds(physicsJson.fluidMotion.morphing.duration);

    expect(swiftSource).toContain(`breathMinScale: Double = ${scaleMin}`);
    expect(swiftSource).toContain(`breathMaxScale: Double = ${scaleMax}`);
    expect(swiftSource).toContain(`breathDurationSeconds: Double = ${breathSeconds}`);
    expect(swiftSource).toContain(`handoffCrossfadeSeconds: Double = ${handoffSeconds}`);
    expect(swiftSource).toContain('!reduceMotion && !isCrisisHeld');

    expect(kotlinSource).toContain(`BREATH_MIN_SCALE: Float = ${scaleMin}f`);
    expect(kotlinSource).toContain(`BREATH_MAX_SCALE: Float = ${scaleMax}f`);
    expect(kotlinSource).toContain(`BREATH_DURATION_MS: Int = ${breathMs}`);
    expect(kotlinSource).toContain('!reduceMotion && !hadCrisis');
  });

  it('wires real production iOS and Android UI callers to FerniPresencePhysics', () => {
    const iosRoom = fs.readFileSync(
      path.join(ROOT, 'apps/ios-native/Packages/FerniDesign/Sources/FerniDesign/Tokens/Room.swift'),
      'utf8'
    );
    const androidAvatar = fs.readFileSync(
      path.join(ROOT, 'apps/android-native/app/src/main/java/ai/ferni/nativeapp/ui/FerniAvatar.kt'),
      'utf8'
    );

    expect(iosRoom).toContain('FerniPresencePhysics.handoffCrossfadeSeconds');
    expect(androidAvatar).toContain('FerniPresencePhysics.BREATH_MIN_SCALE');
    expect(androidAvatar).toContain('FerniPresencePhysics.BREATH_MAX_SCALE');
    expect(androidAvatar).toContain('FerniPresencePhysics.BREATH_DURATION_MS');
    expect(androidAvatar).toContain('FerniPresencePhysics.allowsLivingPresence');
  });
});
