export interface FailureTriageVerdict {
  readonly category: 'infra_flake' | 'voice_regression' | 'code_regression' | 'unknown';
  readonly retryable: boolean;
  readonly confidence: number;
  readonly matchedRule: string | null;
  readonly summary: string;
}

export declare function triageFailureLog(rawLog: string): FailureTriageVerdict;
export declare function formatTriageMarkdown(verdict: FailureTriageVerdict): string;
