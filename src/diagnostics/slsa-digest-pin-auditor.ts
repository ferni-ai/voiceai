/**
 * SLSA Supply-Chain & Digest-Pinning Auditor
 *
 * Pure static auditor for Dockerfiles (`@sha256:` base image pinning, non-root
 * `USER`) and Terraform IaC manifests (isolated `ferni-prod`/`ferni-dev` GCP
 * projects, GCS remote state backend, and restricted Cloud Run ingress).
 *
 * @module diagnostics/slsa-digest-pin-auditor
 */

type SupplyChainSeverity = 'critical' | 'warning';
type SupplyChainVerdict = 'compliant' | 'warnings_only' | 'non_compliant';
type SupplyChainRuleId =
  | 'DOCKER_UNPINNED_IMAGE'
  | 'DOCKER_FLOATING_LATEST'
  | 'DOCKER_MISSING_NON_ROOT_USER'
  | 'TF_SHARED_GCP_PROJECT'
  | 'TF_MISSING_GCS_BACKEND'
  | 'TF_OPEN_CLOUD_RUN_INGRESS';

export interface DockerfileInput {
  path: string;
  content: string;
}

export interface TerraformInput {
  path: string;
  content: string;
  environment?: 'prod' | 'dev' | 'staging';
}

interface SupplyChainAuditInput {
  dockerfiles: DockerfileInput[];
  terraformFiles?: TerraformInput[];
  forbiddenProjects?: string[];
  requireNonRootUser?: boolean;
  requireGcsBackend?: boolean;
}

interface SupplyChainFinding {
  ruleId: SupplyChainRuleId;
  severity: SupplyChainSeverity;
  filePath: string;
  line: number;
  message: string;
  remediation: string;
}

interface SupplyChainAuditReport {
  verdict: SupplyChainVerdict;
  slsaReadinessScore: number;
  summary: {
    dockerfilesScanned: number;
    terraformFilesScanned: number;
    totalFromStatements: number;
    pinnedFromStatements: number;
    digestPinCoveragePct: number;
    criticalCount: number;
    warningCount: number;
  };
  findings: SupplyChainFinding[];
}

const DEFAULT_FORBIDDEN_PROJECTS = ['johnb-2025'];
const SHA256_DIGEST_RE = /@sha256:[0-9a-f]{64}$/i;
const FROM_DIRECTIVE_RE = /^\s*FROM\s+(?:--platform=\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?/i;
const USER_DIRECTIVE_RE = /^\s*USER\s+(\S+)/i;

interface DockerScanState {
  declaredStages: Set<string>;
  findings: SupplyChainFinding[];
  totalFrom: number;
  pinnedFrom: number;
  lastStageUser: string | null;
  lastStageFromLine: number;
}

function classifyFromImage(
  imageRef: string,
  filePath: string,
  line: number
): { pinned: boolean; finding: SupplyChainFinding | null } {
  if (SHA256_DIGEST_RE.test(imageRef)) return { pinned: true, finding: null };
  const isFloating = imageRef.toLowerCase().endsWith(':latest') || !imageRef.includes(':');
  return {
    pinned: false,
    finding: {
      ruleId: isFloating ? 'DOCKER_FLOATING_LATEST' : 'DOCKER_UNPINNED_IMAGE',
      severity: 'critical',
      filePath,
      line,
      message: isFloating
        ? `Base image "${imageRef}" uses a floating tag instead of an immutable @sha256 digest`
        : `Base image "${imageRef}" is tag-only and not digest-pinned`,
      remediation: isFloating
        ? 'Pin base image to <repo>:<tag>@sha256:<64-hex-digest>'
        : `Append @sha256:<64-hex-digest> to "${imageRef}" for reproducible SLSA builds`,
    },
  };
}

function processDockerfileLine(
  state: DockerScanState,
  rawLine: string,
  filePath: string,
  lineNum: number
): void {
  const fromMatch = FROM_DIRECTIVE_RE.exec(rawLine);
  if (fromMatch) {
    const imageRef = fromMatch[1] ?? '';
    const stageAlias = fromMatch[2]?.toLowerCase();
    state.lastStageFromLine = lineNum;
    state.lastStageUser = null;
    if (stageAlias) state.declaredStages.add(stageAlias);

    const lowerRef = imageRef.toLowerCase();
    if (lowerRef === 'scratch' || state.declaredStages.has(lowerRef)) return;

    state.totalFrom += 1;
    const check = classifyFromImage(imageRef, filePath, lineNum);
    if (check.pinned) state.pinnedFrom += 1;
    if (check.finding) state.findings.push(check.finding);
    return;
  }

  const userMatch = USER_DIRECTIVE_RE.exec(rawLine);
  if (userMatch) state.lastStageUser = (userMatch[1] ?? '').toLowerCase();
}

function scanSingleDockerfile(
  doc: DockerfileInput,
  requireNonRootUser: boolean
): { totalFrom: number; pinnedFrom: number; findings: SupplyChainFinding[] } {
  const state: DockerScanState = {
    declaredStages: new Set<string>(),
    findings: [],
    totalFrom: 0,
    pinnedFrom: 0,
    lastStageUser: null,
    lastStageFromLine: 0,
  };
  const lines = doc.content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i] ?? '';
    const trimmed = rawLine.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue;
    processDockerfileLine(state, rawLine, doc.path, i + 1);
  }
  const runsAsRoot =
    state.lastStageUser === null || state.lastStageUser === 'root' || state.lastStageUser === '0';
  if (requireNonRootUser && state.lastStageFromLine > 0 && runsAsRoot) {
    state.findings.push({
      ruleId: 'DOCKER_MISSING_NON_ROOT_USER',
      severity: 'warning',
      filePath: doc.path,
      line: state.lastStageFromLine,
      message: 'Final Docker runtime stage runs as root (missing non-root USER directive)',
      remediation: 'Add a non-root USER (e.g. USER node or USER 65532:65532) in the final stage',
    });
  }
  return { totalFrom: state.totalFrom, pinnedFrom: state.pinnedFrom, findings: state.findings };
}

function collectTerraformLineFindings(
  rawLine: string,
  filePath: string,
  line: number,
  forbiddenProjects: Set<string>
): SupplyChainFinding[] {
  const findings: SupplyChainFinding[] = [];
  for (const proj of forbiddenProjects) {
    if (rawLine.includes(`"${proj}"`) || rawLine.includes(`'${proj}'`)) {
      findings.push({
        ruleId: 'TF_SHARED_GCP_PROJECT',
        severity: 'critical',
        filePath,
        line,
        message: `Terraform manifest references shared blast-radius GCP project "${proj}"`,
        remediation: 'Migrate resource to isolated ferni-prod or ferni-dev GCP project',
      });
    }
  }
  if (/INGRESS_TRAFFIC_ALL/.test(rawLine) || /--ingress(?:=|\s+)all\b/.test(rawLine)) {
    findings.push({
      ruleId: 'TF_OPEN_CLOUD_RUN_INGRESS',
      severity: 'warning',
      filePath,
      line,
      message:
        'Cloud Run service permits unrestricted public ingress instead of External HTTPS LB + Cloud Armor WAF',
      remediation:
        'Restrict ingress to INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER behind Cloud Armor WAF',
    });
  }
  return findings;
}

function scanSingleTerraform(
  tf: TerraformInput,
  forbiddenProjects: Set<string>,
  requireGcsBackend: boolean
): SupplyChainFinding[] {
  const lines = tf.content.split(/\r?\n/);
  const findings: SupplyChainFinding[] = [];
  let hasGcsBackend = false;
  let hasTerraformBlock = false;
  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i] ?? '';
    const trimmed = rawLine.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#') || trimmed.startsWith('//')) continue;
    if (/^\s*terraform\s*\{/.test(rawLine)) hasTerraformBlock = true;
    if (/backend\s+"gcs"\s*\{/.test(rawLine)) hasGcsBackend = true;
    findings.push(...collectTerraformLineFindings(rawLine, tf.path, i + 1, forbiddenProjects));
  }
  if (requireGcsBackend && hasTerraformBlock && !hasGcsBackend) {
    findings.push({
      ruleId: 'TF_MISSING_GCS_BACKEND',
      severity: 'critical',
      filePath: tf.path,
      line: 1,
      message: 'Terraform root block does not configure a remote GCS state backend',
      remediation: 'Add backend "gcs" { bucket = "..." prefix = "..." } inside terraform {}',
    });
  }
  return findings;
}

export function auditSupplyChainDigestPinning(
  input: SupplyChainAuditInput
): SupplyChainAuditReport {
  const requireNonRoot = input.requireNonRootUser ?? true;
  const requireGcs = input.requireGcsBackend ?? true;
  const forbidden = new Set(
    (input.forbiddenProjects && input.forbiddenProjects.length > 0
      ? input.forbiddenProjects
      : DEFAULT_FORBIDDEN_PROJECTS
    ).map((p) => p.trim())
  );

  const findings: SupplyChainFinding[] = [];
  let totalFrom = 0;
  let pinnedFrom = 0;
  for (const doc of input.dockerfiles) {
    const res = scanSingleDockerfile(doc, requireNonRoot);
    totalFrom += res.totalFrom;
    pinnedFrom += res.pinnedFrom;
    findings.push(...res.findings);
  }
  const tfFiles = input.terraformFiles ?? [];
  for (const tf of tfFiles) {
    findings.push(...scanSingleTerraform(tf, forbidden, requireGcs));
  }

  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const digestPinCoveragePct =
    totalFrom === 0 ? 100 : Math.round((pinnedFrom / totalFrom) * 10000) / 100;
  const slsaReadinessScore = Math.max(
    0,
    Math.min(100, 100 - criticalCount * 25 - warningCount * 8)
  );
  const verdict: SupplyChainVerdict =
    criticalCount > 0 ? 'non_compliant' : warningCount > 0 ? 'warnings_only' : 'compliant';

  return {
    verdict,
    slsaReadinessScore,
    summary: {
      dockerfilesScanned: input.dockerfiles.length,
      terraformFilesScanned: tfFiles.length,
      totalFromStatements: totalFrom,
      pinnedFromStatements: pinnedFrom,
      digestPinCoveragePct,
      criticalCount,
      warningCount,
    },
    findings,
  };
}
