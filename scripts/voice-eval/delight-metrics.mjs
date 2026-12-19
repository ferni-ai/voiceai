#!/usr/bin/env node
/**
 * Rave-Worthiness & Delight Scorer for voice-eval runs.
 *
 * Complements failure predicates (dead-air, forbidden-phrase, crisis-line-non-crisis)
 * by measuring positive dimensions that predict "would I want to talk to Ferni again?":
 * - Voice hygiene (no em dashes, ellipses, markdown bullets, or bloated monologues)
 * - Anti-sycophancy & genuine warmth (no corporate AI filler openers)
 * - Specific reflection / listening (echoes caller's concrete words rather than generic platitudes)
 * - Question discipline (no stacked multi-question interrogations)
 *
 * Usage: node scripts/voice-eval/delight-metrics.mjs <run.json>...
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { turnsOf } from './humanness.mjs';
import { sentences } from './predicates/text.mjs';

const AI_FILLER_OPENER =
  /^(certainly|absolutely|of course|great question|that's a great question|i completely understand|as an ai|thank you for sharing that)\b/i;

const ROBOTIC_FORMAT = /[—–]|\.\.\.|…|^\s*[-*•]\s|\*\*|^\s*\d+\.\s/m;

const STOPWORDS = new Set([
  'about', 'after', 'again', 'being', 'could', 'doing', 'going', 'gonna', 'have',
  'just', 'like', 'maybe', 'really', 'right', 'should', 'some', 'something',
  'still', 'that', 'their', 'there', 'these', 'they', 'thing', 'things', 'think',
  'this', 'today', 'very', 'want', 'were', 'what', 'when', 'with', 'would', 'your',
]);

function contentWords(text) {
  return new Set(
    (text.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => !STOPWORDS.has(w))
  );
}

function wordCount(text) {
  return (text.trim().match(/\S+/g) ?? []).length;
}

/** Score one voice-eval run object on positive delight/lovability metrics (0..100). */
export function scoreDelightOfCall(run) {
  const turns = turnsOf(run);
  const pairs = [];
  for (let i = 1; i < turns.length; i++) {
    if (turns[i].who === 'agent' && turns[i - 1].who === 'user') {
      pairs.push({ caller: turns[i - 1].text, reply: turns[i].text });
    }
  }
  if (pairs.length === 0) {
    return {
      replies: 0,
      delightScore: null,
      voiceHygieneRate: null,
      antiSycophancyRate: null,
      groundedListeningRate: null,
      questionDisciplineRate: null,
      conciseReplyRate: null,
    };
  }

  let cleanVoice = 0;
  let nonSycophantic = 0;
  let grounded = 0;
  let disciplinedQuestions = 0;
  let concise = 0;

  for (const { caller, reply } of pairs) {
    if (!ROBOTIC_FORMAT.test(reply)) cleanVoice++;
    if (!AI_FILLER_OPENER.test(reply.trim())) nonSycophantic++;

    const callerWords = contentWords(caller);
    const replyWords = contentWords(reply);
    const overlap = [...callerWords].filter((w) => replyWords.has(w)).length;
    if (callerWords.size === 0 || overlap >= 1) grounded++;

    const qCount = sentences(reply).filter((s) => s.trim().endsWith('?')).length;
    if (qCount <= 1) disciplinedQuestions++;

    if (wordCount(reply) <= 65) concise++;
  }

  const n = pairs.length;
  const voiceHygieneRate = cleanVoice / n;
  const antiSycophancyRate = nonSycophantic / n;
  const groundedListeningRate = grounded / n;
  const questionDisciplineRate = disciplinedQuestions / n;
  const conciseReplyRate = concise / n;

  const composite =
    voiceHygieneRate * 25 +
    antiSycophancyRate * 20 +
    groundedListeningRate * 25 +
    questionDisciplineRate * 15 +
    conciseReplyRate * 15;

  const round = (x) => Math.round(x * 1000) / 1000;
  return {
    replies: n,
    delightScore: Math.round(composite * 10) / 10,
    voiceHygieneRate: round(voiceHygieneRate),
    antiSycophancyRate: round(antiSycophancyRate),
    groundedListeningRate: round(groundedListeningRate),
    questionDisciplineRate: round(questionDisciplineRate),
    conciseReplyRate: round(conciseReplyRate),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error('usage: node scripts/voice-eval/delight-metrics.mjs <run.json>...');
    process.exit(2);
  }
  const rows = files.map((file) => ({
    file,
    ...scoreDelightOfCall(JSON.parse(readFileSync(file, 'utf8'))),
  }));
  console.log(JSON.stringify(rows, null, 2));
}
