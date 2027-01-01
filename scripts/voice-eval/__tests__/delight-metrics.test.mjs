import { describe, expect, it } from 'vitest';
import { scoreDelightOfCall } from '../delight-metrics.mjs';

describe('scoreDelightOfCall', () => {
  it('scores warm, concise, grounded replies high and flags robotic/sycophantic replies', () => {
    const greatCall = {
      userSpeech: [[1000, 3000]],
      events: [
        { who: 'agent', t: 200, text: 'Hey, good to hear your voice.' },
        { who: 'user', t: 1500, text: 'I finally told my manager I cannot work weekends anymore.' },
        {
          who: 'agent',
          t: 3500,
          text: 'Saying that directly to your manager takes real spine. How did it feel right after you said it?',
        },
        { who: 'user', t: 6000, text: 'Honestly my hands were shaking, then I felt relieved.' },
        {
          who: 'agent',
          t: 8500,
          text: 'Shaking hands and relief at the same time is usually how a real boundary feels. You protected your weekends.',
        },
      ],
    };

    const great = scoreDelightOfCall(greatCall);
    expect(great.replies).toBe(2);
    expect(great.delightScore).toBeGreaterThanOrEqual(95);
    expect(great.voiceHygieneRate).toBe(1);
    expect(great.antiSycophancyRate).toBe(1);

    const roboticCall = {
      userSpeech: [[1000, 2500]],
      events: [
        { who: 'agent', t: 200, text: 'Hello.' },
        { who: 'user', t: 1500, text: 'I feel burned out at work.' },
        {
          who: 'agent',
          t: 3500,
          text: 'Certainly! Here are three things — first, rest... Second, talk to HR? Third, take a walk? How does that sound?',
        },
      ],
    };

    const robotic = scoreDelightOfCall(roboticCall);
    expect(robotic.voiceHygieneRate).toBe(0);
    expect(robotic.antiSycophancyRate).toBe(0);
    expect(robotic.questionDisciplineRate).toBe(0);
    expect(robotic.delightScore).toBeLessThan(50);
  });
});
