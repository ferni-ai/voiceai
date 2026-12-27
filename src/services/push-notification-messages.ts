/**
 * What push notifications say: each persona's ritual reminders and the streak
 * milestone lines. Each persona speaks strictly in their own domain with zero
 * emojis and warm, human phrasing.
 *
 * @module services/push-notification-messages
 */

// ============================================================================
// PERSONA-SPECIFIC MESSAGES
// ============================================================================

export const RITUAL_REMINDER_MESSAGES: Record<string, string[]> = {
  ferni: [
    'How are things feeling today? Ready for a quick whole-life check-in?',
    'Good morning. Want a quiet minute to check in on what matters today?',
    'Thinking of you today. Ready for our check-in whenever you have a moment?',
  ],
  maya: [
    "Two minutes is all it takes. Ready for today's tiny habit?",
    'Small steps keep the rhythm going. Ready for a quick two-minute practice?',
    'Even two minutes counts today. Ready to check in on your habit?',
  ],
  alex: [
    "Quick check on today's top priorities. Ready to lock in the plan?",
    "Two minutes to clear the deck and set today's focus. Ready?",
    'Time to line up your top priorities so the day runs smoothly.',
  ],
  jordan: [
    'Your next milestone is on the horizon. Ready to map out the next step?',
    "Let's check in on your upcoming plans and keep the momentum moving.",
    'Big moments take light prep. Ready for a quick planning check-in?',
  ],
  peter: [
    'Got a few open research threads waiting. Ready to look at the numbers?',
    "Time to check the patterns and follow up on what you've been digging into.",
    'Ready for a quick look at your research notes and open questions?',
  ],
  nayan: [
    'Take a quiet minute to step back and see what actually matters today.',
    'A calm pause for perspective before the day picks up speed.',
    "When you have a quiet moment, let's reflect on what's sitting with you.",
  ],
};

export const STREAK_MILESTONE_MESSAGES: Record<number, string> = {
  3: "Three days in a row. You're building real momentum.",
  7: 'One full week of showing up. That rhythm is taking hold.',
  14: 'Two weeks of steady consistency. Quiet effort adds up.',
  21: 'Three weeks in. This is starting to feel like part of who you are.',
  30: 'A full month of showing up for yourself. Worth pausing to notice that.',
  50: "Fifty days of sticking with it. You've reshaped your routine.",
  100: 'One hundred days of consistency. That kind of follow-through is rare.',
};
