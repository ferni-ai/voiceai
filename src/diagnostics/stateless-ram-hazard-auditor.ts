/**
 * Multi-Container Stateless RAM-Hazard Auditor
 *
 * Pure static verifier catching single-process in-memory state assumptions
 * that silently diverge across horizontal Cloud Run replicas and LiveKit Cloud
 * voice workers (e.g. module-level `new Map()`, `new Set()`, mutable arrays,
 * or in-process rate-limit/metrics/per-caller caches without Redis backing).
 *
 * @module diagnostics/stateless-ram-hazard-auditor
 */

type RamHazardSeverity = 'critical' | 'warning';
type RamHazardVerdict = 'stateless_ready' | 'warnings_only' | 'stateful_hazard';
type RamHazardRuleId =
  | 'MODULE_MUTABLE_MAP_NO_REDIS'
  | 'MODULE_MUTABLE_SET_NO_REDIS'
  | 'MODULE_MUTABLE_ARRAY_STATE'
  | 'IN_PROCESS_RATE_LIMIT_STATE';

export interface SourceModuleInput {
  path: string;
  content: string;
}

export interface RamHazardAuditInput {
  modules: SourceModuleInput[];
  allowRedisBackedFallback?: boolean;
}

interface RamHazardFinding {
  ruleId: RamHazardRuleId;
  severity: RamHazardSeverity;
  filePath: string;
  line: number;
  symbol: string;
  message: string;
  remediation: string;
}

interface RamHazardAuditReport {
  verdict: RamHazardVerdict;
  statelessReadinessScore: number;
  summary: {
    modulesScanned: number;
    cleanModules: number;
    hazardModules: number;
    criticalCount: number;
    warningCount: number;
  };
  findings: RamHazardFinding[];
}

const TOP_LEVEL_MAP_RE =
  /^(?:export\s+)?(?:const|let)\s+([A-Za-z_][A-Za-z0-9_]*)\b[^=]*=\s*new\s+Map\b/;
const TOP_LEVEL_SET_RE =
  /^(?:export\s+)?(?:const|let)\s+([A-Za-z_][A-Za-z0-9_]*)\b[^=]*=\s*new\s+Set\b/;
const TOP_LEVEL_ARRAY_RE =
  /^(?:export\s+)?(?:const|let)\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*[^=]*\[\]\s*=\s*\[\s*\]/;
const CONSTANT_NAME_RE = /^[A-Z][A-Z0-9_]*$/;
const RATE_LIMIT_HINT_RE = /rate.?limit|quota|throttl|bucket|window|caller|session|user/i;
const REDIS_IMPORT_RE = /redis|ioredis|upstash|memorystore/i;

function isConstantLookupTable(symbol: string, rawLine: string): boolean {
  return CONSTANT_NAME_RE.test(symbol) && !rawLine.startsWith('let ');
}

function inspectMapDeclaration(
  rawLine: string,
  filePath: string,
  lineNum: number,
  skipRedisBacked: boolean
): RamHazardFinding | null {
  const mapMatch = TOP_LEVEL_MAP_RE.exec(rawLine);
  if (!mapMatch) return null;
  const symbol = mapMatch[1] ?? '';
  if (isConstantLookupTable(symbol, rawLine) || skipRedisBacked) return null;
  const isRateLimit = RATE_LIMIT_HINT_RE.test(symbol) || RATE_LIMIT_HINT_RE.test(filePath);
  return {
    ruleId: isRateLimit ? 'IN_PROCESS_RATE_LIMIT_STATE' : 'MODULE_MUTABLE_MAP_NO_REDIS',
    severity: isRateLimit ? 'critical' : 'warning',
    filePath,
    line: lineNum,
    symbol,
    message: isRateLimit
      ? `Module-level Map "${symbol}" holds caller/rate-limit/session state in process RAM without Redis`
      : `Module-level mutable Map "${symbol}" diverges across horizontal container replicas`,
    remediation: 'Back shared state with Redis/Firestore or scope it per-request/per-session',
  };
}

function inspectSetOrArrayDeclaration(
  rawLine: string,
  filePath: string,
  lineNum: number,
  skipRedisBacked: boolean
): RamHazardFinding | null {
  const setMatch = TOP_LEVEL_SET_RE.exec(rawLine);
  if (setMatch) {
    const symbol = setMatch[1] ?? '';
    if (isConstantLookupTable(symbol, rawLine) || skipRedisBacked) return null;
    return {
      ruleId: 'MODULE_MUTABLE_SET_NO_REDIS',
      severity: 'warning',
      filePath,
      line: lineNum,
      symbol,
      message: `Module-level mutable Set "${symbol}" is local to a single process replica`,
      remediation: 'Use Redis SADD/SISMEMBER or immutable ReadonlySet constants',
    };
  }

  const arrMatch = TOP_LEVEL_ARRAY_RE.exec(rawLine);
  if (!arrMatch) return null;
  const symbol = arrMatch[1] ?? '';
  if (isConstantLookupTable(symbol, rawLine)) return null;
  return {
    ruleId: 'MODULE_MUTABLE_ARRAY_STATE',
    severity: 'warning',
    filePath,
    line: lineNum,
    symbol,
    message: `Module-level mutable array "${symbol}" accumulates unbounded process-local state`,
    remediation: 'Emit metrics/events to OTel/BigQuery or store in Redis with bounded TTL',
  };
}

function inspectTopLevelLine(
  rawLine: string,
  filePath: string,
  lineNum: number,
  skipRedisBacked: boolean
): RamHazardFinding | null {
  if (rawLine.startsWith(' ') || rawLine.startsWith('\t')) return null;
  const trimmed = rawLine.trim();
  if (trimmed.length === 0 || trimmed.startsWith('//') || trimmed.startsWith('*')) return null;
  return (
    inspectMapDeclaration(rawLine, filePath, lineNum, skipRedisBacked) ??
    inspectSetOrArrayDeclaration(rawLine, filePath, lineNum, skipRedisBacked)
  );
}

function scanModule(mod: SourceModuleInput, allowRedisBackedFallback: boolean): RamHazardFinding[] {
  const skipRedisBacked = allowRedisBackedFallback && REDIS_IMPORT_RE.test(mod.content);
  const lines = mod.content.split(/\r?\n/);
  const findings: RamHazardFinding[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const finding = inspectTopLevelLine(lines[i] ?? '', mod.path, i + 1, skipRedisBacked);
    if (finding !== null) findings.push(finding);
  }
  return findings;
}

export function auditStatelessRamHazards(input: RamHazardAuditInput): RamHazardAuditReport {
  const allowRedis = input.allowRedisBackedFallback ?? true;
  const findings: RamHazardFinding[] = [];
  let hazardModules = 0;

  for (const mod of input.modules) {
    const modFindings = scanModule(mod, allowRedis);
    if (modFindings.length > 0) hazardModules += 1;
    findings.push(...modFindings);
  }

  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const statelessReadinessScore = Math.max(
    0,
    Math.min(100, 100 - criticalCount * 25 - warningCount * 10)
  );
  const verdict: RamHazardVerdict =
    criticalCount > 0 ? 'stateful_hazard' : warningCount > 0 ? 'warnings_only' : 'stateless_ready';

  return {
    verdict,
    statelessReadinessScore,
    summary: {
      modulesScanned: input.modules.length,
      cleanModules: input.modules.length - hazardModules,
      hazardModules,
      criticalCount,
      warningCount,
    },
    findings,
  };
}
