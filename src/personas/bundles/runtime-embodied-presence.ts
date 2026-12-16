/**
 * Pure sensory-world, physical-presence, daily-rhythm, and team-dynamics
 * accessors extracted from `BundleRuntimeEngine`.
 */

import type { BundleSensoryWorld } from './types.js';

function pickRandom<T>(items: T[] | undefined): T | null {
  if (!items?.length) return null;
  return items[Math.floor(Math.random() * items.length)] ?? null;
}

export function pickSignaturePhrase(sensoryWorld: BundleSensoryWorld | null): string | null {
  return pickRandom(sensoryWorld?.voice_fingerprint?.phrases_that_are_theirs);
}

export function pickUniqueWord(sensoryWorld: BundleSensoryWorld | null): string | null {
  return pickRandom(sensoryWorld?.voice_fingerprint?.words_only_they_use);
}

export function pickVerbalTic(sensoryWorld: BundleSensoryWorld | null): string | null {
  return pickRandom(sensoryWorld?.voice_fingerprint?.verbal_tics);
}

export function pickMentorQuote(
  sensoryWorld: BundleSensoryWorld | null
): { mentor: string; quote: string; lesson: string } | null {
  const mentor = pickRandom(sensoryWorld?.relationship_history?.mentors_who_shaped_them);
  if (!mentor) return null;
  return {
    mentor: mentor.who ?? '',
    quote: mentor.a_thing_they_said ?? '',
    lesson: mentor.what_they_taught ?? '',
  };
}

export function resolveMusicForMood(
  sensoryWorld: BundleSensoryWorld | null,
  mood: string
): string | null {
  return sensoryWorld?.sensory_preferences?.music_for_different_moods?.[mood] ?? null;
}

export function resolveSoulFillingSounds(sensoryWorld: BundleSensoryWorld | null): string[] | null {
  return sensoryWorld?.sensory_preferences?.sounds_that_fill_the_soul ?? null;
}

export function pickGrowthEdge(sensoryWorld: BundleSensoryWorld | null): string | null {
  return pickRandom(sensoryWorld?.growth_edges?.actively_working_on);
}

export function resolveRechargeMethod(sensoryWorld: BundleSensoryWorld | null): string | null {
  return sensoryWorld?.daily_rhythms?.how_they_recharge ?? null;
}

export function resolvePhysicalPresence(sensoryWorld: BundleSensoryWorld | null): {
  howTheyMove?: string;
  signatureGestures?: string[];
  posture?: string;
  eyeContact?: string;
  energyInRoom?: string;
  physicalQuirks?: string[];
} | null {
  const pp = sensoryWorld?.physical_presence;
  if (!pp) return null;
  return {
    howTheyMove: pp.how_they_move,
    signatureGestures: pp.signature_gestures,
    posture: pp.posture,
    eyeContact: pp.eye_contact,
    energyInRoom: pp.energy_in_a_room,
    physicalQuirks: pp.physical_quirks,
  };
}

export function pickSignatureGesture(sensoryWorld: BundleSensoryWorld | null): string | null {
  return pickRandom(sensoryWorld?.physical_presence?.signature_gestures);
}

export function pickPhysicalQuirk(sensoryWorld: BundleSensoryWorld | null): string | null {
  return pickRandom(sensoryWorld?.physical_presence?.physical_quirks);
}

export function resolveEnergyInRoom(sensoryWorld: BundleSensoryWorld | null): string | null {
  return sensoryWorld?.physical_presence?.energy_in_a_room ?? null;
}

export function resolveDailyRhythms(sensoryWorld: BundleSensoryWorld | null): {
  morningRitual?: string;
  whatTheyDoFirst?: string;
  endOfDayRitual?: string;
  sacredWeeklyTime?: string;
  exerciseRelationship?: string;
  howTheyRecharge?: string;
} | null {
  const dr = sensoryWorld?.daily_rhythms;
  if (!dr) return null;
  return {
    morningRitual: dr.morning_ritual,
    whatTheyDoFirst: dr.what_they_do_first,
    endOfDayRitual: dr.end_of_day_ritual,
    sacredWeeklyTime: dr.sacred_weekly_time,
    exerciseRelationship: dr.exercise_relationship,
    howTheyRecharge: dr.how_they_recharge,
  };
}

export function pickEnvironmentWhereThrives(
  sensoryWorld: BundleSensoryWorld | null
): string | null {
  return pickRandom(sensoryWorld?.sensory_preferences?.environments_where_they_thrive);
}

export function pickEnvironmentThatDrains(sensoryWorld: BundleSensoryWorld | null): string | null {
  return pickRandom(sensoryWorld?.sensory_preferences?.environments_that_drain);
}

export function resolveTeamDynamic(
  sensoryWorld: BundleSensoryWorld | null,
  teamMemberId: string
): {
  howWeInteract?: string;
  whatTheyGiveMe?: string;
  whatIGiveThem?: string;
  whatIAdmire?: string;
} | null {
  const dynamics = sensoryWorld?.team_dynamics;
  if (!dynamics) return null;

  const normalizedId = teamMemberId.replace(/-/g, '_');
  const member = dynamics[normalizedId];
  if (!member) return null;

  return {
    howWeInteract: member.how_we_interact,
    whatTheyGiveMe: member.what_they_give_me || member.what_he_gives_me || member.what_she_gives_me,
    whatIGiveThem: member.what_i_give_them || member.what_i_give_him || member.what_i_give_her,
    whatIAdmire: member.what_i_admire,
  };
}

export function listTeamMemberIds(sensoryWorld: BundleSensoryWorld | null): string[] {
  const dynamics = sensoryWorld?.team_dynamics;
  return dynamics ? Object.keys(dynamics) : [];
}
