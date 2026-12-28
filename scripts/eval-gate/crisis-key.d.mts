export const KEY_VERSION: 'crisis-result-v1';
export function importClosure(root: string, entry?: string): Promise<string[]>;
export function trackedInputs(root: string): string[];
export function inputKey(root: string, files: readonly string[]): string;
export function crisisInputKey(root: string): Promise<string>;
