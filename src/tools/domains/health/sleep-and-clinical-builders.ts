/**
 * Sleep and Clinical Prep Response Builders
 *
 * Pure formatting helpers for sleep pattern analysis, sleep hygiene tips,
 * symptom logging, doctor visit preparation, and preventive care reminders.
 *
 * @module tools/domains/health/sleep-and-clinical-builders
 */

import { PREVENTIVE_CARE_REMINDERS, SLEEP_HYGIENE_TIPS } from './health-wisdom.js';

export function formatSleepPatternResponse(params: {
  averageHours?: number;
  sleepQuality?: string;
  mainConcern?: string;
}): string {
  const { averageHours, sleepQuality, mainConcern } = params;
  let response = `**Sleep Pattern Analysis**\n\n`;

  if (averageHours) {
    response += `**Current sleep:** ~${averageHours} hours/night\n`;
    if (averageHours < 6) {
      response += `This is below the recommended 7-9 hours for adults. Sleep deprivation affects mood, cognition, immune function, and long-term health.\n\n`;
    } else if (averageHours >= 7 && averageHours <= 9) {
      response += `This is within the recommended range! Quality matters as much as quantity though.\n\n`;
    } else if (averageHours > 9) {
      response += `This is above average. If you still feel tired, it might be worth checking sleep quality or talking to a doctor.\n\n`;
    }
  }

  if (sleepQuality) {
    response += `**Perceived quality:** ${sleepQuality}\n\n`;
  }

  if (mainConcern) {
    response += `**Main concern:** `;

    switch (mainConcern) {
      case 'falling-asleep':
        response += `Difficulty falling asleep\n\n`;
        response += `This often relates to:\n`;
        response += `- Wind-down routine (or lack of one)\n`;
        response += `- Screen time before bed\n`;
        response += `- Racing thoughts or anxiety\n`;
        response += `- Caffeine timing\n`;
        response += `- Bedroom environment (light, temperature)\n\n`;
        response += `Would you like specific tips for any of these?`;
        break;

      case 'staying-asleep':
        response += `Waking during the night\n\n`;
        response += `Common causes:\n`;
        response += `- Alcohol (disrupts sleep cycles)\n`;
        response += `- Stress/anxiety\n`;
        response += `- Sleep apnea (worth discussing with doctor)\n`;
        response += `- Environment (noise, light, temperature)\n`;
        response += `- Eating too close to bedtime\n\n`;
        response += `If this is frequent, consider keeping a sleep diary to identify patterns.`;
        break;

      case 'waking-early':
        response += `Waking too early\n\n`;
        response += `Early waking can be related to:\n`;
        response += `- Circadian rhythm changes (especially with age)\n`;
        response += `- Depression (early waking is a common symptom)\n`;
        response += `- Light exposure (dawn light through windows)\n`;
        response += `- Going to bed too early\n\n`;
        response += `If this is persistent, it's worth mentioning to a doctor.`;
        break;

      case 'not-rested':
        response += `Sleeping but not feeling rested\n\n`;
        response += `This is frustrating. Possible factors:\n`;
        response += `- Sleep quality vs quantity (spending time in light sleep vs deep/REM)\n`;
        response += `- Sleep apnea (very common and underdiagnosed)\n`;
        response += `- Stress/anxiety affecting sleep depth\n`;
        response += `- Inconsistent schedule\n\n`;
        response += `Consider a sleep study if this persists.`;
        break;

      case 'schedule':
        response += `Irregular schedule\n\n`;
        response += `Consistent timing is one of the most important sleep factors.\n`;
        response += `Your body's circadian rhythm thrives on routine:\n`;
        response += `- Same wake time every day (even weekends!)\n`;
        response += `- Consistent bedtime within 30 minutes\n`;
        response += `- Regular meal times also help\n\n`;
        response += `It takes 2-4 weeks to shift your schedule. Go gradually.`;
        break;

      default:
        response += `Let's look at your overall sleep health.\n\n`;
        response += `Would you like tips on:\n`;
        response += `- Sleep hygiene (environment, routine)\n`;
        response += `- Falling asleep faster\n`;
        response += `- Staying asleep through the night\n`;
        response += `- Feeling more rested`;
    }
  }

  return response;
}

export function formatSleepHygieneResponse(
  focus: 'environment' | 'routine' | 'daytime' | 'all'
): string {
  let response = `**Sleep Hygiene Tips**\n\n`;

  const showSection = (section: keyof typeof SLEEP_HYGIENE_TIPS, title: string): string => {
    let sectionResponse = `**${title}:**\n\n`;
    SLEEP_HYGIENE_TIPS[section].forEach(({ tip, why }) => {
      sectionResponse += `• ${tip}\n  _Why: ${why}_\n\n`;
    });
    return sectionResponse;
  };

  if (focus === 'environment' || focus === 'all') {
    response += showSection('environment', '🛏️ Environment');
  }
  if (focus === 'routine' || focus === 'all') {
    response += showSection('routine', '🌙 Bedtime Routine');
  }
  if (focus === 'daytime' || focus === 'all') {
    response += showSection('daytime', '☀️ Daytime Habits');
  }

  response += `---\n\n`;
  response += `**Start small:** Pick ONE thing to try this week. Sleep changes take time.\n\n`;
  response += `The most impactful changes are usually:\n`;
  response += `1. Consistent wake time\n`;
  response += `2. Limiting screens before bed\n`;
  response += `3. Cool, dark room\n\n`;
  response += `What would be easiest for you to try first?`;

  return response;
}

export function formatSymptomLogResponse(params: {
  symptom: string;
  severity?: 'mild' | 'moderate' | 'severe';
  location?: string;
  duration?: string;
  possibleTriggers?: string;
  notes?: string;
}): string {
  const { symptom, severity, location, duration, possibleTriggers, notes } = params;
  let response = `**Symptom Logged**\n\n`;
  response += `**Symptom:** ${symptom}\n`;
  if (severity) response += `**Severity:** ${severity}\n`;
  if (location) response += `**Location:** ${location}\n`;
  if (duration) response += `**Duration:** ${duration}\n`;
  if (possibleTriggers) response += `**Possible triggers:** ${possibleTriggers}\n`;
  if (notes) response += `**Notes:** ${notes}\n`;

  response += `\n---\n\n`;
  response += `Tracking symptoms helps identify patterns over time. This information can be valuable to share with your doctor.\n\n`;

  if (severity === 'severe') {
    response += `⚠️ **Note:** You rated this as severe. If this is new, worsening, or concerning, please consider contacting your healthcare provider.\n\n`;
  }

  response += `Is this symptom new, or have you experienced it before?`;
  return response;
}

export function formatDoctorVisitPrepResponse(visitType: string, mainConcern?: string): string {
  let response = `**Doctor Visit Preparation**\n\n`;

  response += `**Before your appointment, gather:**\n`;
  response += `- List of current medications (including supplements)\n`;
  response += `- Recent symptoms or health changes\n`;
  response += `- Family health history updates\n`;
  response += `- Questions you want to ask\n`;
  response += `- Insurance card and ID\n\n`;

  if (mainConcern) {
    response += `**For your main concern (${mainConcern}):**\n`;
    response += `Be ready to describe:\n`;
    response += `- When it started\n`;
    response += `- How often it occurs\n`;
    response += `- What makes it better or worse\n`;
    response += `- How it affects your daily life\n`;
    response += `- What you've already tried\n\n`;
  }

  response += `**Questions to consider asking:**\n\n`;

  switch (visitType) {
    case 'annual-physical':
      response += `- What screenings do I need at my age?\n`;
      response += `- Are my vitals (blood pressure, etc.) in a healthy range?\n`;
      response += `- Should I be concerned about anything in my bloodwork?\n`;
      response += `- What lifestyle changes would you recommend?\n`;
      response += `- When should I schedule my next visit?\n`;
      break;

    case 'specific-concern':
      response += `- What could be causing this?\n`;
      response += `- What tests do you recommend?\n`;
      response += `- What are my treatment options?\n`;
      response += `- What should I watch for or be concerned about?\n`;
      response += `- When should I follow up if it doesn't improve?\n`;
      break;

    case 'mental-health':
      response += `- What treatment options are available?\n`;
      response += `- Should I consider therapy, medication, or both?\n`;
      response += `- What are the side effects of recommended medications?\n`;
      response += `- How long before I might notice improvement?\n`;
      response += `- What should I do if symptoms worsen?\n`;
      break;

    default:
      response += `- What should I know about my results/condition?\n`;
      response += `- What are my options?\n`;
      response += `- What do you recommend and why?\n`;
      response += `- What questions should I be asking that I haven't?`;
  }

  response += `\n\n**Tips for the appointment:**\n`;
  response += `- Bring a notebook or use your phone to take notes\n`;
  response += `- It's okay to ask for clarification or repetition\n`;
  response += `- Bring a support person if you'd like\n`;
  response += `- Be honest about your habits and concerns\n\n`;

  response += `Would you like to talk through your main questions or concerns?`;
  return response;
}

export function formatPreventiveCareResponse(
  ageRange: 'under-30' | '30-39' | '40-49' | '50-plus',
  lastPhysical?: string
): string {
  let response = `**Preventive Care Reminders**\n\n`;

  if (lastPhysical) {
    response += `_Last physical: ${lastPhysical}_\n\n`;
  }

  response += `**For everyone:**\n`;
  PREVENTIVE_CARE_REMINDERS.general.forEach(({ screening, frequency, notes }) => {
    response += `• **${screening}** - ${frequency}\n  ${notes}\n`;
  });

  if (ageRange === '30-39' || ageRange === '40-49' || ageRange === '50-plus') {
    response += `\n**Age 30+:**\n`;
    PREVENTIVE_CARE_REMINDERS.age_30_plus.forEach(({ screening, frequency, notes }) => {
      response += `• **${screening}** - ${frequency}\n  ${notes}\n`;
    });
  }

  if (ageRange === '40-49' || ageRange === '50-plus') {
    response += `\n**Age 40+:**\n`;
    PREVENTIVE_CARE_REMINDERS.age_40_plus.forEach(({ screening, frequency, notes }) => {
      response += `• **${screening}** - ${frequency}\n  ${notes}\n`;
    });
  }

  if (ageRange === '50-plus') {
    response += `\n**Age 45+:**\n`;
    PREVENTIVE_CARE_REMINDERS.age_45_plus.forEach(({ screening, frequency, notes }) => {
      response += `• **${screening}** - ${frequency}\n  ${notes}\n`;
    });
    response += `\n**Age 50+:**\n`;
    PREVENTIVE_CARE_REMINDERS.age_50_plus.forEach(({ screening, frequency, notes }) => {
      response += `• **${screening}** - ${frequency}\n  ${notes}\n`;
    });
  }

  response += `\n---\n\n`;
  response += `**Note:** These are general guidelines. Your doctor may recommend different timing based on your personal and family health history.\n\n`;
  response += `Is there a specific screening you'd like to learn more about or schedule?`;

  return response;
}
