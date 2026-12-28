/**
 * Registers tellOwnerDone as this process's owner reporter
 * (services/owner-reports/reporter.ts), so workflows and other contexts below
 * outreach can report finished work. Imported for its side effect by the
 * agent's job executor and the UI server's scheduled jobs.
 *
 * @module services/outreach/owner-report-register
 */
import { useOwnerReporter } from '../owner-reports/index.js';
import { tellOwnerDone } from './owner-report-senders.js';

useOwnerReporter(tellOwnerDone);
