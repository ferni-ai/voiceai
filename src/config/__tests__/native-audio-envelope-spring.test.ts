import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

interface OrganicSpring {
  tension: number;
  friction: number;
  mass: number;
}

interface PhysicsTokens {
  physics: {
    springs: {
      organic: OrganicSpring;
    };
  };
}

describe('native iOS and Android audio-envelope spring presence', () => {
  const physicsJson = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'design-system/tokens/physics.json'), 'utf8')
  ) as PhysicsTokens;
  const { tension, friction, mass } = physicsJson.physics.springs.organic;

  const iosSpring = fs.readFileSync(
    path.join(
      ROOT,
      'apps/ios-native/Packages/FerniDesign/Sources/FerniDesign/Alive/AudioEnvelopeSpring.swift'
    ),
    'utf8'
  );
  const iosRig = fs.readFileSync(
    path.join(
      ROOT,
      'apps/ios-native/Packages/FerniDesign/Sources/FerniDesign/Alive/AliveRig.swift'
    ),
    'utf8'
  );
  const androidSpring = fs.readFileSync(
    path.join(
      ROOT,
      'apps/android-native/app/src/main/java/ai/ferni/nativeapp/ui/FerniAudioSpring.kt'
    ),
    'utf8'
  );
  const androidAvatar = fs.readFileSync(
    path.join(ROOT, 'apps/android-native/app/src/main/java/ai/ferni/nativeapp/ui/FerniAvatar.kt'),
    'utf8'
  );

  it('syncs organic 2nd-order spring constants across physics.json, iOS Swift, and Android Kotlin', () => {
    expect(iosSpring).toContain(`stiffness: Double = ${tension}`);
    expect(iosSpring).toContain(`damping: Double = ${friction}`);
    expect(iosSpring).toContain(`mass: Double = ${mass}`);
    expect(iosSpring).toContain('maxScaleDelta: Double = 0.032');
    expect(iosSpring).toContain('inhaleImpulseVelocity: Double = 0.24');

    expect(androidSpring).toContain(`STIFFNESS: Float = ${tension}f`);
    expect(androidSpring).toContain(`DAMPING: Float = ${friction}f`);
    expect(androidSpring).toContain(`MASS: Float = ${mass}f`);
    expect(androidSpring).toContain('MAX_SCALE_DELTA: Float = 0.032f');
    expect(androidSpring).toContain('INHALE_IMPULSE_VELOCITY: Float = 0.24f');
  });

  it('clamps audio-envelope spring motion to calm neutral under Reduce Motion and Crisis Hold', () => {
    expect(iosSpring).toContain('if reduceMotion || isSuppressed');
    expect(androidSpring).toContain('if (reduceMotion || hadCrisis)');
  });

  it('wires real production iOS AliveRig and Android FerniAvatar callers off by default', () => {
    expect(iosRig).toContain('public var audioEnvelopeSpringEnabled = false');
    expect(iosRig).toContain('audioSpring.step(');
    expect(androidAvatar).toContain('audioSpringEnabled: Boolean = false');
    expect(androidAvatar).toContain('audioSpring.step(');
  });
});
