/**
 * Imported first by stages.ts. Every stage run reads case files (stage-cases/ when no --cases is
 * given), so, as on longmem's --cases runs (quiet-logs.ts), only warnings and errors are logged:
 * the memory code's info logs would print the case lines. Runs before any module that logs loads.
 */
import { quietLogs } from './quiet-logs.js';

quietLogs(process.env);
