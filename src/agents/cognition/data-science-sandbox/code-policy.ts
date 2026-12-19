/**
 * Nature PHA Data-Science Sandbox Static Code Policy
 *
 * Pre-execution AST/lexical allowlist gate rejecting any network egress,
 * filesystem/shell escape, dangerous builtin, dunder traversal, or
 * non-allowlisted import before Python bytecode is ever compiled.
 *
 * @module agents/cognition/data-science-sandbox/code-policy
 */

import { createHash } from 'node:crypto';

import { createLogger } from '../../../utils/safe-logger.js';

const log = createLogger({ module: 'pha-code-policy' });

const MAX_SCRIPT_CHARS = 16_384;

/** Strict Python stdlib math/statistics allowlist. */
export const ALLOWED_SANDBOX_IMPORTS: ReadonlySet<string> = new Set([
  'math',
  'statistics',
  'json',
  'decimal',
  'fractions',
  'itertools',
  'functools',
  'collections',
  'datetime',
]);

const FORBIDDEN_MODULES: ReadonlySet<string> = new Set([
  'socket',
  'urllib',
  'http',
  'requests',
  'httpx',
  'aiohttp',
  'ftplib',
  'smtplib',
  'ssl',
  'webbrowser',
  'xmlrpc',
  'asyncio',
  'os',
  'sys',
  'subprocess',
  'shutil',
  'pathlib',
  'io',
  'tempfile',
  'glob',
  'fcntl',
  'pty',
  'ctypes',
  'cffi',
  'signal',
  'multiprocessing',
  'threading',
  'pickle',
  'marshal',
  'shelve',
  'sqlite3',
  'importlib',
  'builtins',
  'inspect',
  'code',
  'runpy',
  'sysconfig',
  'site',
]);

const FORBIDDEN_CALL_PATTERNS: ReadonlyArray<{ readonly code: string; readonly re: RegExp }> = [
  {
    code: 'forbidden_shell_escape',
    re: /\bos\s*\.\s*(?:system|popen|exec\w*|spawn\w*|fork|remove|unlink|rmdir|listdir|environ|getenv|open)\b/,
  },
  { code: 'forbidden_subprocess', re: /\bsubprocess\s*\./ },
  { code: 'forbidden_network_egress', re: /\b(?:socket|urllib|http|requests|httpx|aiohttp)\s*\./ },
  { code: 'forbidden_builtin_open', re: /(?<![.\w])open\s*\(/ },
  { code: 'forbidden_builtin_eval', re: /(?<![.\w])eval\s*\(/ },
  { code: 'forbidden_builtin_exec', re: /(?<![.\w])exec\s*\(/ },
  { code: 'forbidden_builtin_compile', re: /(?<![.\w])compile\s*\(/ },
  { code: 'forbidden_dynamic_import', re: /\b__import__\b|\bimportlib\b/ },
  {
    code: 'forbidden_introspection_call',
    re: /(?<![.\w])(?:getattr|setattr|delattr|globals|locals|vars|breakpoint|input)\s*\(/,
  },
  {
    code: 'forbidden_dunder_escape',
    re: /\b__(?:subclasses|bases|mro|builtins|globals|code|class|dict|loader|spec|reduce|getattribute|init)__\b/,
  },
  { code: 'forbidden_pathlib', re: /\bpathlib\b|\bPath\s*\(/ },
  { code: 'forbidden_sys_modules', re: /\bsys\s*\.\s*(?:modules|path|stdin|stdout|stderr|exit)\b/ },
];

export interface CodePolicyViolation {
  readonly code: string;
  readonly detail: string;
}

interface CodePolicyResult {
  readonly allowed: boolean;
  readonly codeSha256: string;
  readonly violations: readonly CodePolicyViolation[];
}

/** Strip line comments while preserving line structure for import & call scanning. */
function stripPythonComments(source: string): string {
  return source
    .split('\n')
    .map((line) => {
      let inSingle = false;
      let inDouble = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i]!;
        const prev = i > 0 ? line[i - 1] : '';
        if (ch === "'" && !inDouble && prev !== '\\') inSingle = !inSingle;
        else if (ch === '"' && !inSingle && prev !== '\\') inDouble = !inDouble;
        else if (ch === '#' && !inSingle && !inDouble) return line.slice(0, i);
      }
      return line;
    })
    .join('\n');
}

function checkImports(cleaned: string): CodePolicyViolation[] {
  const violations: CodePolicyViolation[] = [];
  const importRe = /^\s*import\s+(.+)$/gm;
  for (const match of cleaned.matchAll(importRe)) {
    const targets = (match[1] ?? '').split(',');
    for (const raw of targets) {
      const rootMod =
        raw
          .trim()
          .split(/\s+as\s+/)[0]
          ?.trim()
          .split('.')[0] ?? '';
      if (!rootMod) continue;
      if (FORBIDDEN_MODULES.has(rootMod)) {
        violations.push({ code: 'forbidden_import', detail: `forbidden module: ${rootMod}` });
      } else if (!ALLOWED_SANDBOX_IMPORTS.has(rootMod)) {
        violations.push({
          code: 'non_allowlisted_import',
          detail: `module not in allowlist: ${rootMod}`,
        });
      }
    }
  }

  const fromRe = /^\s*from\s+([A-Za-z0-9_.]+)\s+import\s+/gm;
  for (const match of cleaned.matchAll(fromRe)) {
    const rawMod = match[1] ?? '';
    if (rawMod.startsWith('.')) {
      violations.push({ code: 'forbidden_relative_import', detail: 'relative import disallowed' });
      continue;
    }
    const rootMod = rawMod.split('.')[0] ?? '';
    if (FORBIDDEN_MODULES.has(rootMod)) {
      violations.push({ code: 'forbidden_import', detail: `forbidden module: ${rootMod}` });
    } else if (!ALLOWED_SANDBOX_IMPORTS.has(rootMod)) {
      violations.push({
        code: 'non_allowlisted_import',
        detail: `module not in allowlist: ${rootMod}`,
      });
    }
  }
  return violations;
}

/**
 * Validate a Python quantitative script against the Nature PHA sandbox allowlist.
 * Logs only SHA-256 prefix and violation codes (never script payload or user data).
 */
export function validateSandboxCode(code: string): CodePolicyResult {
  const codeSha256 = createHash('sha256').update(code).digest('hex');
  const violations: CodePolicyViolation[] = [];

  if (!code.trim()) {
    violations.push({ code: 'empty_script', detail: 'script is empty' });
  }
  if (code.length > MAX_SCRIPT_CHARS) {
    violations.push({ code: 'script_too_large', detail: `exceeds ${MAX_SCRIPT_CHARS} chars` });
  }
  if (code.includes('\0')) {
    violations.push({ code: 'null_byte', detail: 'null byte in script' });
  }

  const cleaned = stripPythonComments(code);
  violations.push(...checkImports(cleaned));

  for (const rule of FORBIDDEN_CALL_PATTERNS) {
    if (rule.re.test(cleaned)) {
      violations.push({ code: rule.code, detail: `matched forbidden pattern: ${rule.code}` });
    }
  }

  const allowed = violations.length === 0;
  if (!allowed) {
    log.warn(
      {
        codeSha256Prefix: codeSha256.slice(0, 12),
        violationCount: violations.length,
        violationCodes: violations.map((v) => v.code),
      },
      'Rejected sandbox script by static code policy'
    );
  }
  return { allowed, codeSha256, violations };
}

/**
 * Isolated Python AST-verified execution harness.
 * Enforces CPU, FSIZE=0, memory limits, in-process AST validation, and stripped builtins.
 */
export const PYTHON_SANDBOX_HARNESS = `
import ast, json, resource, sys
req = json.loads(sys.stdin.read())
code, data, allowed = req["code"], req["data"], set(req["allowedImports"])
cpu_sec = max(1, int(req.get("cpuLimitSec", 2)))
mem_bytes = max(64, int(req.get("memoryLimitMb", 128))) * 1024 * 1024
try:
    resource.setrlimit(resource.RLIMIT_CPU, (cpu_sec, cpu_sec))
    resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
except Exception:
    pass
for lim_name in ("RLIMIT_AS", "RLIMIT_DATA"):
    lim = getattr(resource, lim_name, None)
    if lim is not None:
        try:
            soft, hard = resource.getrlimit(lim)
            target = mem_bytes if hard == resource.RLIM_INFINITY else min(mem_bytes, hard)
            if soft == resource.RLIM_INFINITY or target < soft:
                resource.setrlimit(lim, (target, hard))
        except Exception:
            pass
tree = ast.parse(code, mode="exec")
forbidden = {"open","eval","exec","compile","__import__","getattr","setattr","delattr","globals","locals","vars","breakpoint","input","os","sys","subprocess","socket","urllib","http","requests","pathlib"}
for node in ast.walk(tree):
    if isinstance(node, ast.Import):
        for a in node.names:
            if a.name.split(".")[0] not in allowed: raise ValueError("forbidden_import")
    elif isinstance(node, ast.ImportFrom):
        if node.level != 0 or not node.module or node.module.split(".")[0] not in allowed:
            raise ValueError("forbidden_import")
    elif isinstance(node, ast.Attribute) and node.attr.startswith("_"):
        raise ValueError("forbidden_attribute")
    elif isinstance(node, ast.Name) and (node.id in forbidden or node.id.startswith("__")):
        raise ValueError("forbidden_name")
real_import = __import__
def safe_import(name, globals=None, locals=None, fromlist=(), level=0):
    if level != 0 or name.split(".")[0] not in allowed: raise ImportError("blocked")
    return real_import(name, globals, locals, fromlist, level)
safe_builtins = {
    "abs":abs,"all":all,"any":any,"bool":bool,"dict":dict,"enumerate":enumerate,"float":float,
    "int":int,"len":len,"list":list,"max":max,"min":min,"pow":pow,"range":range,"round":round,
    "set":set,"sorted":sorted,"str":str,"sum":sum,"tuple":tuple,"zip":zip,
    "True":True,"False":False,"None":None,"__import__":safe_import,
}
ns = {"__builtins__": safe_builtins, "DATA": data}
exec(compile(tree, "<pha_sandbox>", "exec"), ns)
result = ns.get("RESULT")
if not isinstance(result, dict): raise ValueError("invalid_result")
clean = {}
for k, v in sorted(result.items()):
    if not isinstance(k, str) or isinstance(v, bool) or not isinstance(v, (int, float)):
        raise ValueError("non_numeric_output")
    fv = float(v)
    if fv != fv or fv in (float("inf"), float("-inf")): raise ValueError("non_finite_output")
    clean[k] = round(fv, 6)
sys.stdout.write(json.dumps(clean, sort_keys=True, separators=(",", ":")))
`;
