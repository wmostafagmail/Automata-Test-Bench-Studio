import {
  BaseTestRunner,
  ExecutionArtifact,
  ParsedTestFinding,
  ParsedTestReport,
  RunnerExecutionContext,
  RunnerExecutionResult,
  RunnerInputField,
  RunnerValidationResult,
  TestRunRequest,
  TestRunnerMetadata
} from "@qa-suite/core";
import { getToolById } from "@qa-suite/tool-catalog";
import { constants, existsSync, readdirSync } from "node:fs";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const GENERIC_REPORT_FILE = "generic-run-report.json";

type RunnerFieldKind = "path" | "url" | "plain";

interface GenericRunnerField extends RunnerInputField {
  kind?: RunnerFieldKind;
}

interface GenericRunnerConfig {
  toolId: string;
  requiredInputs: GenericRunnerField[];
  buildCommand(request: TestRunRequest): string;
}

interface GenericRunReportFile {
  toolId: string;
  label: string;
  command: string;
  workspacePath: string;
  exitCode: number | null;
  rawLogs: string;
}

function shellQuote(value: string) {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function resolveZapExecutable() {
  const directCandidates = [
    "/Applications/ZAP.app/Contents/MacOS/ZAP.sh",
    path.join(process.env.HOME ?? "", "Applications", "ZAP.app", "Contents", "MacOS", "ZAP.sh")
  ];

  for (const candidate of directCandidates) {
    if (candidate && existsSync(candidate)) {
      return candidate;
    }
  }

  const caskRoots = ["/opt/homebrew/Caskroom/zap", "/usr/local/Caskroom/zap"];
  for (const caskRoot of caskRoots) {
    if (!existsSync(caskRoot)) {
      continue;
    }

    for (const versionDir of readdirSync(caskRoot)) {
      const candidate = path.join(caskRoot, versionDir, "ZAP.app", "Contents", "MacOS", "ZAP.sh");
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }

  return null;
}

function getZapCommandFallback() {
  return `${resolveZapExecutable() ?? "/Applications/ZAP.app/Contents/MacOS/ZAP.sh"} -cmd -quickurl`;
}

function normalizeZapCommand(command?: string) {
  const fallback = getZapCommandFallback();
  if (!command?.trim()) {
    return fallback;
  }

  const trimmed = command.trim();
  if (
    trimmed === "zap" ||
    trimmed.startsWith("zap ") ||
    trimmed.startsWith("/Applications/ZAP.app/Contents/MacOS/ZAP.sh")
  ) {
    const executable = resolveZapExecutable() ?? "/Applications/ZAP.app/Contents/MacOS/ZAP.sh";
    const suffix = trimmed === "zap" ? "" : trimmed.startsWith("zap ") ? trimmed.slice(3) : trimmed.slice("/Applications/ZAP.app/Contents/MacOS/ZAP.sh".length);
    return `${executable}${suffix}`;
  }

  return trimmed;
}

function hasUnsafeShellContent(value: string) {
  return /&&|[;|`<>]|\r|\n|\$\(/.test(value);
}

function extractErrorMessage(rawLogs: string) {
  const lines = rawLogs
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const priorityLine =
    [...lines].reverse().find((line) => /error|failed|exception|fatal/i.test(line)) ??
    [...lines].reverse().find((line) => /warn|unable|missing/i.test(line)) ??
    lines.at(-1);
  return priorityLine?.slice(0, 320);
}

function extractSourceFiles(rawLogs: string, workspacePath: string) {
  const normalizedWorkspace = workspacePath.replace(/\\/g, "/");
  const matches = new Set<string>();
  const patterns = [
    /([A-Za-z0-9_./-]+\.(?:ts|tsx|js|jsx|mjs|cjs|json|yaml|yml|sql|py|java|kt|swift|sh))/g,
    /((?:\/|\.\/|\.\.\/)[^:\s)]+?\.(?:ts|tsx|js|jsx|mjs|cjs|json|yaml|yml|sql|py|java|kt|swift|sh))/g
  ];

  for (const pattern of patterns) {
    for (const match of rawLogs.matchAll(pattern)) {
      const candidate = match[1]?.trim();
      if (!candidate) {
        continue;
      }

      const resolved = path.isAbsolute(candidate)
        ? candidate
        : path.resolve(workspacePath, candidate);
      const normalized = resolved.replace(/\\/g, "/");
      if (normalized.startsWith(normalizedWorkspace)) {
        matches.add(normalized);
      }
    }
  }

  return [...matches];
}

async function pathExists(targetPath: string) {
  try {
    await access(targetPath, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

class GenericCatalogRunner implements BaseTestRunner {
  constructor(private readonly config: GenericRunnerConfig) {}

  getMetadata(): TestRunnerMetadata {
    const metadata = getToolById(this.config.toolId);
    if (!metadata) {
      throw new Error(`Tool metadata not found for ${this.config.toolId}`);
    }
    return metadata;
  }

  getRequiredInputs(): RunnerInputField[] {
    return this.config.requiredInputs;
  }

  async validateInputs(request: TestRunRequest): Promise<RunnerValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!(await pathExists(request.workspacePath))) {
      errors.push("Workspace path does not exist or is not readable.");
    }

    for (const field of this.config.requiredInputs) {
      const value = (request.inputs[field.key] ?? "").trim();

      if (field.required && !value) {
        errors.push(`${field.label} is required.`);
        continue;
      }

      if (!value) {
        continue;
      }

      if (hasUnsafeShellContent(value)) {
        errors.push(`${field.label} contains unsupported shell operators.`);
      }

      if (field.kind === "path") {
        const resolved = path.resolve(request.workspacePath, value);
        if (!(await pathExists(resolved))) {
          warnings.push(`${field.label} does not currently exist at ${resolved}.`);
        }
      }

      if (field.kind === "url" && !/^https?:\/\//i.test(value)) {
        warnings.push(`${field.label} should usually be an http or https URL.`);
      }
    }

    const command = (request.inputs.command ?? "").trim();
    if (!command) {
      errors.push("Command is required.");
    } else if (hasUnsafeShellContent(command)) {
      errors.push("Command cannot contain shell chaining, redirection, or command substitution.");
    }

    if (this.config.toolId === "owasp-zap" && !resolveZapExecutable()) {
      errors.push(
        "OWASP ZAP is not currently runnable because its app bundle executable was not found. Reinstall ZAP so `ZAP.app/Contents/MacOS/ZAP.sh` is available."
      );
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  }

  async runTest(
    request: TestRunRequest,
    context: RunnerExecutionContext
  ): Promise<RunnerExecutionResult> {
    await mkdir(context.artifactDir, { recursive: true });

    const command = this.config.buildCommand(request);
    const execution = await context.execute("zsh", ["-lc", command], {
      cwd: request.workspacePath,
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string"
          )
        )
      },
      onStdout: (chunk) =>
        context.emit({
          type: "stdout",
          runId: context.runId,
          timestamp: new Date().toISOString(),
          payload: { chunk }
        }),
      onStderr: (chunk) =>
        context.emit({
          type: "stderr",
          runId: context.runId,
          timestamp: new Date().toISOString(),
          payload: { chunk }
        })
    });

    const reportPath = path.join(context.artifactDir, GENERIC_REPORT_FILE);
    const reportFile: GenericRunReportFile = {
      toolId: this.config.toolId,
      label: this.getMetadata().label,
      command,
      workspacePath: request.workspacePath,
      exitCode: execution.exitCode,
      rawLogs: execution.rawLogs
    };
    await writeFile(reportPath, JSON.stringify(reportFile, null, 2), "utf8");

    const artifacts: ExecutionArtifact[] = [
      { label: `${this.getMetadata().label} Run Report`, path: reportPath }
    ];

    return {
      exitCode: execution.exitCode,
      artifacts,
      reportPath,
      rawLogs: execution.rawLogs
    };
  }

  async parseReport(reportPath: string, rawLogs: string): Promise<ParsedTestReport> {
    const content = await readFile(reportPath, "utf8");
    const parsed = JSON.parse(content) as GenericRunReportFile;
    const failed = parsed.exitCode !== 0 && parsed.exitCode !== null;
    const sourceFiles = extractSourceFiles(rawLogs, parsed.workspacePath);

    const findings: ParsedTestFinding[] = failed
      ? [
          {
            id: `${parsed.toolId}:execution`,
            title: `${parsed.label} execution failed`,
            status: "failed",
            errorMessage: extractErrorMessage(rawLogs) ?? `${parsed.label} exited with code ${parsed.exitCode}.`,
            stack: rawLogs.slice(0, 4000),
            sourceFiles,
            attachments: [],
            testFile: sourceFiles[0]
          }
        ]
      : [];

    return {
      summary: {
        total: 1,
        passed: failed ? 0 : 1,
        failed: failed ? 1 : 0,
        skipped: 0,
        durationMs: 0
      },
      findings,
      rawReportPath: reportPath,
      rawLogs
    };
  }
}

const genericRunnerConfigs: GenericRunnerConfig[] = [
  {
    toolId: "bruno-api",
    requiredInputs: [
      {
        key: "command",
        label: "Run Command",
        type: "text",
        required: true,
        defaultValue: "npx bru run",
        description: "CLI command used to execute Bruno collections from the workspace."
      },
      {
        key: "collectionPath",
        label: "Collection Path",
        type: "text",
        required: true,
        placeholder: "bruno",
        kind: "path"
      },
      {
        key: "environment",
        label: "Environment",
        type: "text",
        required: false,
        placeholder: "local"
      }
    ],
    buildCommand: (request) => {
      const base = request.inputs.command ?? "npx bru run";
      const collectionPath = request.inputs.collectionPath ?? "bruno";
      const environment = request.inputs.environment?.trim();
      return `${base} ${shellQuote(collectionPath)}${environment ? ` --env ${shellQuote(environment)}` : ""}`;
    }
  },
  {
    toolId: "k6-load",
    requiredInputs: [
      {
        key: "command",
        label: "Run Command",
        type: "text",
        required: true,
        defaultValue: "k6 run"
      },
      {
        key: "scriptPath",
        label: "Script Path",
        type: "text",
        required: true,
        placeholder: "tests/load.js",
        kind: "path"
      }
    ],
    buildCommand: (request) =>
      `${request.inputs.command ?? "k6 run"} ${shellQuote(request.inputs.scriptPath ?? "tests/load.js")}`
  },
  {
    toolId: "mailpit-mfa",
    requiredInputs: [
      {
        key: "command",
        label: "Run Command",
        type: "text",
        required: true,
        defaultValue: "mailpit version"
      }
    ],
    buildCommand: (request) => request.inputs.command ?? "mailpit version"
  },
  {
    toolId: "loki-visual",
    requiredInputs: [
      {
        key: "command",
        label: "Run Command",
        type: "text",
        required: true,
        defaultValue: "npx loki test"
      }
    ],
    buildCommand: (request) => request.inputs.command ?? "npx loki test"
  },
  {
    toolId: "axe-accessibility",
    requiredInputs: [
      {
        key: "command",
        label: "Run Command",
        type: "text",
        required: true,
        defaultValue: "npx --yes @axe-core/cli"
      },
      {
        key: "targetUrl",
        label: "Target URL",
        type: "text",
        required: true,
        placeholder: "http://localhost:3000",
        kind: "url"
      }
    ],
    buildCommand: (request) =>
      `${request.inputs.command ?? "npx --yes @axe-core/cli"} ${shellQuote(request.inputs.targetUrl ?? "http://localhost:3000")}`
  },
  {
    toolId: "owasp-zap",
    requiredInputs: [
      {
        key: "command",
        label: "Run Command",
        type: "text",
        required: true,
        defaultValue: getZapCommandFallback()
      },
      {
        key: "targetUrl",
        label: "Target URL",
        type: "text",
        required: true,
        placeholder: "http://localhost:3000",
        kind: "url"
      }
    ],
    buildCommand: (request) =>
      `${normalizeZapCommand(request.inputs.command)} ${shellQuote(request.inputs.targetUrl ?? "http://localhost:3000")} -quickprogress`
  },
  {
    toolId: "appium-mobile",
    requiredInputs: [
      {
        key: "command",
        label: "Run Command",
        type: "text",
        required: true,
        defaultValue: "appium --show-config"
      }
    ],
    buildCommand: (request) => request.inputs.command ?? "appium --show-config"
  },
  {
    toolId: "maestro-mobile",
    requiredInputs: [
      {
        key: "command",
        label: "Run Command",
        type: "text",
        required: true,
        defaultValue: "maestro test"
      },
      {
        key: "flowPath",
        label: "Flow Path",
        type: "text",
        required: true,
        placeholder: "flows/smoke.yaml",
        kind: "path"
      }
    ],
    buildCommand: (request) =>
      `${request.inputs.command ?? "maestro test"} ${shellQuote(request.inputs.flowPath ?? "flows/smoke.yaml")}`
  },
  {
    toolId: "mobsf-mobile-security",
    requiredInputs: [
      {
        key: "command",
        label: "Run Command",
        type: "text",
        required: true,
        defaultValue: "docker image inspect opensecurity/mobile-security-framework-mobsf:latest"
      }
    ],
    buildCommand: (request) =>
      request.inputs.command ?? "docker image inspect opensecurity/mobile-security-framework-mobsf:latest"
  },
  {
    toolId: "newman-api",
    requiredInputs: [
      {
        key: "command",
        label: "Run Command",
        type: "text",
        required: true,
        defaultValue: "npx newman run"
      },
      {
        key: "collectionPath",
        label: "Collection Path",
        type: "text",
        required: true,
        placeholder: "collections/api.postman_collection.json",
        kind: "path"
      }
    ],
    buildCommand: (request) =>
      `${request.inputs.command ?? "npx newman run"} ${shellQuote(
        request.inputs.collectionPath ?? "collections/api.postman_collection.json"
      )}`
  },
  {
    toolId: "restler-fuzzing",
    requiredInputs: [
      {
        key: "command",
        label: "Run Command",
        type: "text",
        required: true,
        defaultValue: "dotnet .automata/tools/restler-bin/restler/Restler.dll --help"
      }
    ],
    buildCommand: (request) =>
      request.inputs.command ?? "dotnet .automata/tools/restler-bin/restler/Restler.dll --help"
  },
  {
    toolId: "pgtap-db",
    requiredInputs: [
      {
        key: "command",
        label: "Run Command",
        type: "text",
        required: true,
        defaultValue: "pg_prove --version"
      }
    ],
    buildCommand: (request) => request.inputs.command ?? "pg_prove --version"
  },
  {
    toolId: "locust-load",
    requiredInputs: [
      {
        key: "command",
        label: "Run Command",
        type: "text",
        required: true,
        defaultValue: "./.automata/tools/locust-venv/bin/locust --version"
      }
    ],
    buildCommand: (request) =>
      request.inputs.command ?? "./.automata/tools/locust-venv/bin/locust --version"
  },
  {
    toolId: "sysbench-db",
    requiredInputs: [
      {
        key: "command",
        label: "Run Command",
        type: "text",
        required: true,
        defaultValue: "sysbench --version"
      }
    ],
    buildCommand: (request) => request.inputs.command ?? "sysbench --version"
  },
  {
    toolId: "trivy-supply-chain",
    requiredInputs: [
      {
        key: "command",
        label: "Run Command",
        type: "text",
        required: true,
        defaultValue: "trivy fs"
      },
      {
        key: "scanPath",
        label: "Scan Path",
        type: "text",
        required: true,
        placeholder: ".",
        defaultValue: ".",
        kind: "path"
      }
    ],
    buildCommand: (request) =>
      `${request.inputs.command ?? "trivy fs"} ${shellQuote(request.inputs.scanPath ?? ".")}`
  }
];

export function createCatalogRunners() {
  return genericRunnerConfigs.map((config) => new GenericCatalogRunner(config));
}
