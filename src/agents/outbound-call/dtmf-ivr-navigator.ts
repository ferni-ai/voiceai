/**
 * Telephony v2 DTMF tone generation & IVR menu tree navigation.
 *
 * Parses spoken IVR menus, tracks visited menu hashes to prevent infinite loops,
 * selects goal-matching or human-operator digits, and dispatches RFC 4733 DTMF
 * tones through an injected transport port.
 *
 * Strictly gated behind `TELEPHONY_V2_IVR_HOLD` (off by default).
 *
 * @module agents/outbound-call/dtmf-ivr-navigator
 */

import { createHash } from 'node:crypto';
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'telephony-dtmf-ivr' });

export type DtmfDigit =
  '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '*' | '#' | 'A' | 'B' | 'C' | 'D';

const DTMF_CHARS = '0123456789*#ABCD';

function dtmfCodeOf(digit: DtmfDigit): number {
  return DTMF_CHARS.indexOf(digit);
}

const WORD_DIGIT_LIST =
  'zero=0,oh=0,one=1,two=2,three=3,four=4,five=5,six=6,seven=7,eight=8,nine=9,star=*,asterisk=*,pound=#,hash=#';
const WORD_TO_DIGIT: Readonly<Record<string, DtmfDigit>> = Object.fromEntries(
  WORD_DIGIT_LIST.split(',').map((entry) => entry.split('=') as [string, DtmfDigit])
);

const HUMAN_OPERATOR_KEYWORDS =
  'representative,operator,agent,person,human,someone,reception,front desk,support'.split(',');

interface IvrMenuOption {
  readonly digit: DtmfDigit;
  readonly label: string;
}

export interface DtmfToneSender {
  readonly sendDtmf: (digit: DtmfDigit, code: number, durationMs: number) => Promise<void>;
}

type IvrNavigatorState =
  'idle' | 'navigating' | 'human_requested' | 'loop_detected' | 'max_depth_reached';

interface IvrNavigationDecision {
  readonly action: 'press_digit' | 'request_operator' | 'wait' | 'escalate_stuck' | 'noop_flag_off';
  readonly digit?: DtmfDigit;
  readonly code?: number;
  readonly state: IvrNavigatorState;
  readonly depth: number;
  readonly reason: string;
}

interface DtmfNavigatorOptions {
  readonly callId: string;
  readonly maxDepth?: number;
  readonly maxPromptRepeats?: number;
  readonly toneDurationMs?: number;
  readonly interDigitPauseMs?: number;
  readonly env?: Env;
}

export function isTelephonyV2IvrHoldEnabled(env?: Env): boolean {
  return flagOn('TELEPHONY_V2_IVR_HOLD', env);
}

function toDtmfDigit(raw: string): DtmfDigit | null {
  const token = raw.trim().toLowerCase();
  if (Object.hasOwn(WORD_TO_DIGIT, token)) return WORD_TO_DIGIT[token];
  const upper = raw.trim().toUpperCase();
  return upper.length === 1 && DTMF_CHARS.includes(upper) ? (upper as DtmfDigit) : null;
}

function hashPrompt(prompt: string): string {
  const normalized = prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return createHash('sha256').update(normalized).digest('hex').slice(0, 12);
}

function parseMenuOptions(promptText: string): readonly IvrMenuOption[] {
  const found: IvrMenuOption[] = [];
  const seenDigits = new Set<DtmfDigit>();
  const digitWord = '(?:[0-9*#]|zero|one|two|three|four|five|six|seven|eight|nine|star|pound|hash)';
  const pressForRe = new RegExp(
    `\\b(?:press|dial|enter)\\s+(${digitWord})\\s+(?:for|to)\\s+([^,.;!?\\n]{2,80})`,
    'gi'
  );
  const forPressRe = new RegExp(
    `\\b(?:for|to)\\s+([^,.;!?\\n]{2,80}?)[,;]?\\s+(?:please\\s+)?(?:press|dial|enter)\\s+(${digitWord})\\b`,
    'gi'
  );
  const pushOption = (rawDigit: string, rawLabel: string): void => {
    const digit = toDtmfDigit(rawDigit);
    const label = rawLabel.trim().toLowerCase();
    if (digit && label && !seenDigits.has(digit)) {
      seenDigits.add(digit);
      found.push({ digit, label });
    }
  };
  for (const m of promptText.matchAll(pressForRe)) pushOption(m[1] ?? '', m[2] ?? '');
  for (const m of promptText.matchAll(forPressRe)) pushOption(m[2] ?? '', m[1] ?? '');
  return found;
}

function stemToken(word: string): string {
  const clean = word.trim().toLowerCase();
  if (clean.length <= 4) return clean;
  if (clean.endsWith('ing')) return clean.slice(0, -3);
  if (clean.endsWith('ed')) return clean.slice(0, -2);
  if (clean.endsWith('e') || clean.endsWith('s')) return clean.slice(0, -1);
  return clean;
}

function scoreOption(label: string, keywords: readonly string[]): number {
  let score = 0;
  for (const kw of keywords) {
    const clean = kw.trim().toLowerCase();
    if (!clean) continue;
    if (label.includes(clean)) score += 2;
    else {
      const stem = stemToken(clean);
      if (stem.length > 3 && label.includes(stem)) score += 2;
      else if (clean.split(/\s+/).some((p) => p.length > 2 && label.includes(stemToken(p)))) {
        score += 1;
      }
    }
  }
  return score;
}

export class DtmfIvrNavigator {
  private readonly callId: string;
  private readonly maxDepth: number;
  private readonly maxPromptRepeats: number;
  private readonly toneDurationMs: number;
  private readonly interDigitPauseMs: number;
  private readonly env?: Env;
  private readonly visitedPrompts = new Map<string, number>();
  private readonly history: DtmfDigit[] = [];
  private state: IvrNavigatorState = 'idle';
  private operatorTried = false;

  constructor(options: DtmfNavigatorOptions) {
    this.callId = options.callId;
    this.maxDepth = options.maxDepth ?? 8;
    this.maxPromptRepeats = options.maxPromptRepeats ?? 2;
    this.toneDurationMs = options.toneDurationMs ?? 160;
    this.interDigitPauseMs = options.interDigitPauseMs ?? 80;
    this.env = options.env;
  }

  static parseMenu(promptText: string): readonly IvrMenuOption[] {
    return parseMenuOptions(promptText);
  }

  getState(): IvrNavigatorState {
    return this.state;
  }

  getSentDigits(): readonly DtmfDigit[] {
    return [...this.history];
  }

  private makeDecision(
    action: IvrNavigationDecision['action'],
    reason: string,
    digit?: DtmfDigit
  ): IvrNavigationDecision {
    return {
      action,
      digit,
      code: digit ? dtmfCodeOf(digit) : undefined,
      state: this.state,
      depth: this.history.length,
      reason,
    };
  }

  decideNextAction(promptText: string, goalKeywords: readonly string[]): IvrNavigationDecision {
    if (!isTelephonyV2IvrHoldEnabled(this.env)) {
      return this.makeDecision('noop_flag_off', 'flag_off');
    }
    if (this.history.length >= this.maxDepth) {
      this.state = 'max_depth_reached';
      log.warn(
        { callId: this.callId, depth: this.history.length, state: this.state },
        'IVR max depth reached'
      );
      return this.makeDecision('escalate_stuck', 'max_depth');
    }

    const promptHash = hashPrompt(promptText);
    const repeatCount = (this.visitedPrompts.get(promptHash) ?? 0) + 1;
    this.visitedPrompts.set(promptHash, repeatCount);

    if (repeatCount > this.maxPromptRepeats) {
      this.state = 'loop_detected';
      if (!this.operatorTried) {
        this.operatorTried = true;
        log.warn(
          { callId: this.callId, promptHash, repeatCount, state: this.state, fallbackDigit: '0' },
          'IVR loop detected; requesting operator'
        );
        return this.makeDecision('request_operator', 'ivr_loop_operator_fallback', '0');
      }
      log.warn(
        { callId: this.callId, promptHash, repeatCount, state: this.state },
        'IVR loop unrecoverable'
      );
      return this.makeDecision('escalate_stuck', 'ivr_loop');
    }

    const options = parseMenuOptions(promptText);
    let best: { option: IvrMenuOption; score: number } | null = null;
    for (const option of options) {
      const score = scoreOption(option.label, goalKeywords);
      if (score > 0 && (!best || score > best.score)) best = { option, score };
    }
    if (best) {
      this.state = 'navigating';
      const digit = best.option.digit;
      log.info(
        {
          callId: this.callId,
          promptHash,
          optionCount: options.length,
          selectedDigit: digit,
          depth: this.history.length,
        },
        'IVR goal option matched'
      );
      return this.makeDecision('press_digit', 'goal_matched', digit);
    }

    const humanOption = options.find((opt) => scoreOption(opt.label, HUMAN_OPERATOR_KEYWORDS) > 0);
    if (humanOption) {
      this.state = 'human_requested';
      this.operatorTried = true;
      log.info(
        {
          callId: this.callId,
          promptHash,
          optionCount: options.length,
          selectedDigit: humanOption.digit,
        },
        'IVR human representative option selected'
      );
      return this.makeDecision('request_operator', 'operator_option_matched', humanOption.digit);
    }

    return this.makeDecision('wait', 'no_matching_option');
  }

  async sendToneSequence(digits: readonly DtmfDigit[], sender: DtmfToneSender): Promise<number> {
    if (!isTelephonyV2IvrHoldEnabled(this.env)) return 0;
    let sent = 0;
    for (let i = 0; i < digits.length; i += 1) {
      const digit = digits[i]!;
      await sender.sendDtmf(digit, dtmfCodeOf(digit), this.toneDurationMs);
      this.history.push(digit);
      sent += 1;
      if (i + 1 < digits.length && this.interDigitPauseMs > 0) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, this.interDigitPauseMs);
        });
      }
    }
    log.info(
      { callId: this.callId, sentCount: sent, depth: this.history.length },
      'Sent DTMF tone sequence'
    );
    return sent;
  }

  async navigateTurn(
    promptText: string,
    goalKeywords: readonly string[],
    sender: DtmfToneSender
  ): Promise<IvrNavigationDecision> {
    const decision = this.decideNextAction(promptText, goalKeywords);
    if (
      (decision.action === 'press_digit' || decision.action === 'request_operator') &&
      decision.digit
    ) {
      await this.sendToneSequence([decision.digit], sender);
    }
    return decision;
  }
}
