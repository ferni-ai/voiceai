/**
 * The shape of one research insight in the wisdom domain.
 *
 * @module tools/domains/wisdom/data/research-insight
 */

export interface ResearchInsight {
  topic: string;
  finding: string;
  jackSays: string;
  source?: string;
}
