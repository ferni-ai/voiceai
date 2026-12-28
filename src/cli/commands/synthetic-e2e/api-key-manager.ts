/**
 * API Key Rotation Manager for Synthetic E2E testing.
 *
 * Supports multiple key sources:
 * 1. GEMINI_API_KEYS - Comma-separated list of keys
 * 2. GEMINI_API_KEY_1, GEMINI_API_KEY_2, etc. - Numbered keys
 * 3. GEMINI_API_KEY, GOOGLE_API_KEY - Legacy single keys
 *
 * @module cli/commands/synthetic-e2e/api-key-manager
 */

interface ApiKeyState {
  key: string;
  name: string;
  exhausted: boolean;
  exhaustedAt?: Date;
  requestCount: number;
}

/**
 * Manages multiple Gemini API keys with automatic rotation on rate limits.
 */
export class ApiKeyManager {
  private keys: ApiKeyState[] = [];
  private currentIndex = 0;
  private cooldownMs = 60 * 60 * 1000; // 1 hour cooldown for exhausted keys

  constructor() {
    this.loadKeys();
    if (this.keys.length === 0) {
      throw new Error(
        'No API keys found. Set GEMINI_API_KEYS (comma-separated) or GEMINI_API_KEY_1, GEMINI_API_KEY_2, etc.'
      );
    }
    console.log(
      `🔑 Loaded ${this.keys.length} API key(s): ${this.keys.map((k) => k.name).join(', ')}`
    );
  }

  private loadKeys(): void {
    // Method 1: Comma-separated GEMINI_API_KEYS
    const commaSeparated = process.env.GEMINI_API_KEYS;
    if (commaSeparated) {
      const keys = commaSeparated
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);
      keys.forEach((key, i) => {
        this.keys.push({
          key,
          name: `Project${i + 1}`,
          exhausted: false,
          requestCount: 0,
        });
      });
    }

    // Method 2: Numbered keys GEMINI_API_KEY_1, GEMINI_API_KEY_2, etc.
    for (let i = 1; i <= 10; i++) {
      const key = process.env[`GEMINI_API_KEY_${i}`];
      if (key) {
        this.keys.push({
          key,
          name: `Project${i}`,
          exhausted: false,
          requestCount: 0,
        });
      }
    }

    // Method 3: Legacy single keys (fallback)
    if (this.keys.length === 0) {
      const geminiKey = process.env.GEMINI_API_KEY;
      const googleKey = process.env.GOOGLE_API_KEY;

      if (geminiKey) {
        this.keys.push({
          key: geminiKey,
          name: 'GEMINI_API_KEY',
          exhausted: false,
          requestCount: 0,
        });
      }
      if (googleKey && googleKey !== geminiKey) {
        this.keys.push({
          key: googleKey,
          name: 'GOOGLE_API_KEY',
          exhausted: false,
          requestCount: 0,
        });
      }
    }
  }

  /**
   * Get the current active API key
   */
  getCurrentKey(): string {
    this.refreshExhaustedKeys();

    const activeKeys = this.keys.filter((k) => !k.exhausted);
    if (activeKeys.length === 0) {
      const nextReset = this.getNextResetTime();
      throw new Error(
        `All ${this.keys.length} API keys exhausted! Next reset: ${nextReset?.toLocaleTimeString() || 'unknown'}`
      );
    }

    // Find the first non-exhausted key starting from current index
    let attempts = 0;
    while (this.keys[this.currentIndex].exhausted && attempts < this.keys.length) {
      this.currentIndex = (this.currentIndex + 1) % this.keys.length;
      attempts++;
    }

    const current = this.keys[this.currentIndex];
    current.requestCount++;
    return current.key;
  }

  /**
   * Mark the current key as exhausted (rate limited)
   */
  markCurrentExhausted(): void {
    const current = this.keys[this.currentIndex];
    current.exhausted = true;
    current.exhaustedAt = new Date();
    console.log(
      `⚠️  Key ${current.name} exhausted after ${current.requestCount} requests. Rotating...`
    );

    // Rotate to next key
    this.currentIndex = (this.currentIndex + 1) % this.keys.length;

    const activeKeys = this.keys.filter((k) => !k.exhausted);
    if (activeKeys.length > 0) {
      console.log(
        `🔄 Switched to ${this.keys[this.currentIndex].name} (${activeKeys.length} keys remaining)`
      );
    }
  }

  /**
   * Check if error is a rate limit (429) error
   */
  isRateLimitError(error: unknown): boolean {
    const errorStr = String(error);
    return (
      errorStr.includes('429') ||
      errorStr.includes('RESOURCE_EXHAUSTED') ||
      errorStr.includes('quota')
    );
  }

  /**
   * Refresh exhausted keys that have cooled down
   */
  private refreshExhaustedKeys(): void {
    const now = new Date();
    for (const key of this.keys) {
      if (key.exhausted && key.exhaustedAt) {
        const elapsed = now.getTime() - key.exhaustedAt.getTime();
        if (elapsed >= this.cooldownMs) {
          console.log(`🔄 Key ${key.name} cooldown complete, re-enabling`);
          key.exhausted = false;
          key.exhaustedAt = undefined;
          key.requestCount = 0;
        }
      }
    }
  }

  private getNextResetTime(): Date | null {
    const exhaustedTimes = this.keys
      .filter(
        (k): k is ApiKeyState & { exhaustedAt: Date } => k.exhausted && Boolean(k.exhaustedAt)
      )
      .map((k) => new Date(k.exhaustedAt.getTime() + this.cooldownMs));

    if (exhaustedTimes.length === 0) return null;
    return new Date(Math.min(...exhaustedTimes.map((d) => d.getTime())));
  }

  getStats(): { total: number; active: number; exhausted: number } {
    return {
      total: this.keys.length,
      active: this.keys.filter((k) => !k.exhausted).length,
      exhausted: this.keys.filter((k) => k.exhausted).length,
    };
  }
}
