/**
 * CLI argument parsing and help output for Synthetic E2E testing.
 *
 * @module cli/commands/synthetic-e2e/cli
 */

import type { SyntheticTestOptions } from './types.js';

export function formatHelpText(totalTests: number, geminiApiLibraryUrl: string): string {
  return `
🧪 Ferni Synthetic E2E Testing

Tests the full pipeline: LLM Routing → Tool Execution → Data Validation

Usage:
  ferni synthetic [options]

Original Categories:
  --weather      Test weather tool (routing + accuracy)
  --music        Test music tool (routing + playback)
  --storage      Test memory storage (rememberAboutUser)
  --retrieve     Test memory recall (recallFromMemory)
  --memory       Test proactive memory surfacing (Better-Than-Human)
  --predict      Test anticipatory features (Better-Than-Human)
  --backchannel  Test when NOT to call tools
  --handoff      Test persona handoffs

New Domain Categories:
  --crisis       🚨 CRITICAL: Safety detection & support (safety-critical)
  --calendar     Calendar checking & scheduling (Alex)
  --communication  Email drafting & SMS (Alex)
  --habits       Habit tracking & streaks (Maya)
  --finance      Budget & expense tracking (Maya)
  --research     Stock quotes & portfolio analysis (Peter)
  --lifeplanning Life goals & event planning (Jordan)
  --wisdom       Wisdom & values exploration (Nayan)
  --contacts     Contact lookup & management
  --telephony    Phone calls & callbacks
  --health       Medication & health tracking
  --home         Smart home & home tasks
  --grief        Grief support (handle with care)
  --career       Interview prep & resume help
  --decisions    Decision analysis

Options:
  --execute, -e  Actually execute tools (not just test routing)
  --verbose, -v  Show detailed output
  --report       Save JSON report to ./test-reports/
  --critical     Only run critical tests
  --production   Run against production API

API Key Rotation (for high-volume testing):
  The system automatically rotates through multiple API keys when rate limits are hit.
  Configure keys in .env using one of these methods:

  Method 1 - Comma-separated (recommended):
    GEMINI_API_KEYS=key1_from_project1,key2_from_project2,key3_from_project3

  Method 2 - Numbered keys:
    GEMINI_API_KEY_1=key_from_project1
    GEMINI_API_KEY_2=key_from_project2
    GEMINI_API_KEY_3=key_from_project3

  Method 3 - Legacy (single key):
    GEMINI_API_KEY=your_key

  Each key should be from a DIFFERENT GCP project to have separate quotas.
  Create new projects at: https://console.cloud.google.com/projectcreate
  Enable Gemini API at: ${geminiApiLibraryUrl}

Examples:
  ferni synthetic --weather --execute    # Test weather with real API calls
  ferni synthetic --crisis --execute     # Test safety detection (SAFETY CRITICAL)
  ferni synthetic --storage --retrieve   # Test memory lifecycle
  ferni synthetic --calendar --habits    # Test Alex + Maya domains
  ferni synthetic --critical            # Only critical tests
  ferni synthetic                       # Run all tests (${totalTests} total)
`;
}

export function parseCliArgs(args: string[]): SyntheticTestOptions {
  return {
    // Original categories
    weather: args.includes('--weather'),
    music: args.includes('--music'),
    storage: args.includes('--storage'),
    retrieve: args.includes('--retrieve'),
    memory: args.includes('--memory'),
    predict: args.includes('--predict'),
    backchannel: args.includes('--backchannel'),
    handoff: args.includes('--handoff'),
    // New domain categories
    crisis: args.includes('--crisis'),
    calendar: args.includes('--calendar'),
    communication: args.includes('--communication'),
    habits: args.includes('--habits'),
    finance: args.includes('--finance'),
    research: args.includes('--research'),
    lifeplanning: args.includes('--lifeplanning'),
    wisdom: args.includes('--wisdom'),
    contacts: args.includes('--contacts'),
    telephony: args.includes('--telephony'),
    health: args.includes('--health'),
    home: args.includes('--home'),
    grief: args.includes('--grief'),
    career: args.includes('--career'),
    decisions: args.includes('--decisions'),
    // Global options
    production: args.includes('--production'),
    verbose: args.includes('--verbose') || args.includes('-v'),
    execute: args.includes('--execute') || args.includes('-e'),
    report: args.includes('--report'),
    critical: args.includes('--critical'),
  };
}
