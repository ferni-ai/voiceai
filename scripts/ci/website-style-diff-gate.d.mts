export const REFACTOR_LABEL: string;
/** Every reason the style-diff job fails; empty when it passes. `report` is null when missing. */
export function gateErrors(report: unknown, labels: string[]): string[];
