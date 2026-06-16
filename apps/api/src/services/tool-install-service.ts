import { access, chmod, readFile, writeFile } from "node:fs/promises";
import { constants, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { nanoid } from "nanoid";
import {
  RunnerEvent,
  SetupAudit,
  SetupAuditCheck,
  SetupAuditToolStatus,
  TestRunnerMetadata,
  ToolPreflight,
  ToolInstallSession,
  ToolInstallState
} from "@qa-suite/core";
import { toolCatalog } from "@qa-suite/tool-catalog";
import { DatabaseService } from "./database-service.js";
import { ExecutionService } from "./execution-service.js";
import { RunnerRegistry } from "./runner-registry.js";

interface InstallStep {
  label: string;
  commands: string[];
  prerequisites?: InstallPrerequisiteId[];
}

interface InstallPlan {
  toolId: string;
  steps: InstallStep[];
}

type InstallPrerequisiteId =
  | "node"
  | "npm"
  | "npx-or-npm-exec"
  | "brew"
  | "git"
  | "docker"
  | "docker-daemon"
  | "python3"
  | "pip"
  | "dotnet"
  | "dotnet8"
  | "pgxn"
  | "pg-config"
  | "psql";

interface InstallPrerequisiteDefinition {
  label: string;
  check: string;
  autoFixCommands?: string[];
  failureMessage: string;
}

interface InteractiveInstallBlock {
  message: string;
  manualCommand: string;
}

interface PrerequisiteRuntimeStatus {
  id: InstallPrerequisiteId;
  label: string;
  status: "ready" | "missing" | "action-required";
  detail: string;
  autoFixAvailable: boolean;
}

interface CommandAttempt {
  command: string;
  privileged?: boolean;
}

function npmDevInstallCommands(packages: string[]) {
  const packageList = packages.join(" ");
  return [
    `npm install --save-dev ${packageList}`,
    `npm remove ${packageList} >/dev/null 2>&1 || true; npm install --save-dev ${packageList}`
  ];
}

function brewFormulaInstallCommands(formula: string) {
  return [
    `brew install ${formula}`,
    `brew reinstall ${formula}`,
    `brew uninstall --formula --force ${formula} >/dev/null 2>&1 || true; brew install ${formula}`,
    `arch -arm64 brew install ${formula}`,
    `arch -arm64 brew reinstall ${formula}`,
    `arch -arm64 zsh -lc 'brew uninstall --formula --force ${formula} >/dev/null 2>&1 || true; brew install ${formula}'`
  ];
}

function brewCaskInstallCommands(cask: string) {
  return [
    `brew install --cask ${cask}`,
    `brew reinstall --cask ${cask}`,
    `brew uninstall --cask --force ${cask} >/dev/null 2>&1 || true; brew install --cask ${cask}`,
    `arch -arm64 brew install --cask ${cask}`,
    `arch -arm64 brew reinstall --cask ${cask}`,
    `arch -arm64 zsh -lc 'brew uninstall --cask --force ${cask} >/dev/null 2>&1 || true; brew install --cask ${cask}'`
  ];
}

function dockerPullCommands(image: string) {
  return [
    `docker pull ${image}`,
    `docker image rm ${image} >/dev/null 2>&1 || true; docker pull ${image}`
  ];
}

const prerequisiteDefinitions: Record<InstallPrerequisiteId, InstallPrerequisiteDefinition> = {
  node: {
    label: "Node.js runtime",
    check: "command -v node",
    autoFixCommands: ["brew install node", "arch -arm64 brew install node"],
    failureMessage: "Node.js is required before this tool can be installed."
  },
  npm: {
    label: "npm package manager",
    check: "command -v npm",
    autoFixCommands: ["brew install node", "arch -arm64 brew install node"],
    failureMessage: "npm is required before this tool can be installed."
  },
  "npx-or-npm-exec": {
    label: "npx or npm exec",
    check: "command -v npx >/dev/null 2>&1 || command -v npm >/dev/null 2>&1",
    failureMessage: "Either npx or npm exec is required before this tool can be installed."
  },
  brew: {
    label: "Homebrew",
    check:
      "command -v brew >/dev/null 2>&1 || [ -x /opt/homebrew/bin/brew ] || [ -x /usr/local/bin/brew ]",
    failureMessage: "Homebrew is required before this tool can be installed."
  },
  git: {
    label: "Git",
    check: "command -v git",
    autoFixCommands: ["brew install git", "arch -arm64 brew install git"],
    failureMessage: "Git is required before this tool can be installed."
  },
  docker: {
    label: "Docker CLI",
    check: "command -v docker",
    autoFixCommands: ["brew install --cask docker", "arch -arm64 brew install --cask docker"],
    failureMessage: "Docker CLI is required before this tool can be installed."
  },
  "docker-daemon": {
    label: "Docker daemon",
    check: "docker info >/dev/null 2>&1",
    autoFixCommands: ["open -a Docker"],
    failureMessage: "Docker is installed, but the Docker daemon is not running."
  },
  python3: {
    label: "Python 3",
    check: "command -v python3",
    autoFixCommands: ["brew install python", "arch -arm64 brew install python"],
    failureMessage: "python3 is required before this tool can be installed."
  },
  pip: {
    label: "pip",
    check: "python3 -m pip --version",
    autoFixCommands: ["python3 -m ensurepip --upgrade"],
    failureMessage: "pip for python3 is required before this tool can be installed."
  },
  dotnet: {
    label: ".NET SDK",
    check: "command -v dotnet",
    autoFixCommands: ["brew install --cask dotnet-sdk", "arch -arm64 brew install --cask dotnet-sdk"],
    failureMessage: ".NET SDK is required before this tool can be installed."
  },
  dotnet8: {
    label: ".NET 8 SDK",
    check: "dotnet --list-sdks | grep '^8\\.'",
    autoFixCommands: [
      "brew install --cask dotnet-sdk@8",
      "arch -arm64 brew install --cask dotnet-sdk@8"
    ],
    failureMessage: ".NET 8 SDK is required before RESTler can be built."
  },
  pgxn: {
    label: "PGXN client",
    check: "command -v pgxn",
    autoFixCommands: ["brew install pgxnclient", "arch -arm64 brew install pgxnclient"],
    failureMessage: "pgxn client is required before pgTAP can be installed."
  },
  "pg-config": {
    label: "PostgreSQL build tools",
    check: "command -v pg_config",
    autoFixCommands: [
      "brew install postgresql@17",
      "arch -arm64 brew install postgresql@17"
    ],
    failureMessage:
      "PostgreSQL development tools are required before pgTAP can be installed. `pg_config` was not found."
  },
  psql: {
    label: "PostgreSQL client",
    check: "command -v psql",
    autoFixCommands: [
      "brew install postgresql@17",
      "arch -arm64 brew install postgresql@17"
    ],
    failureMessage:
      "PostgreSQL client tools are required before pgTAP can be installed. `psql` was not found."
  }
};

const installPlans: InstallPlan[] = [
  {
    toolId: "playwright-web",
    steps: [
      {
        label: "Install Playwright packages",
        commands: npmDevInstallCommands(["@playwright/test", "playwright"]),
        prerequisites: ["node", "npm"]
      },
      {
        label: "Install Playwright browsers",
        commands: ["npx playwright install", "npm exec playwright install"],
        prerequisites: ["node", "npm", "npx-or-npm-exec"]
      }
    ]
  },
  {
    toolId: "bruno-api",
    steps: [
      {
        label: "Install Bruno CLI",
        commands: npmDevInstallCommands(["@usebruno/cli"]),
        prerequisites: ["node", "npm"]
      }
    ]
  },
  {
    toolId: "k6-load",
    steps: [
      {
        label: "Install k6",
        commands: brewFormulaInstallCommands("k6"),
        prerequisites: ["brew"]
      }
    ]
  },
  {
    toolId: "mailpit-mfa",
    steps: [
      {
        label: "Install Mailpit",
        commands: brewFormulaInstallCommands("mailpit"),
        prerequisites: ["brew"]
      }
    ]
  },
  {
    toolId: "loki-visual",
    steps: [
      {
        label: "Install Loki",
        commands: npmDevInstallCommands(["loki"]),
        prerequisites: ["node", "npm"]
      }
    ]
  },
  {
    toolId: "axe-accessibility",
    steps: [
      {
        label: "Install axe-core packages",
        commands: npmDevInstallCommands(["axe-core", "@axe-core/playwright", "@axe-core/cli"]),
        prerequisites: ["node", "npm"]
      }
    ]
  },
  {
    toolId: "owasp-zap",
    steps: [
      {
        label: "Install OWASP ZAP",
        commands: brewCaskInstallCommands("zap"),
        prerequisites: ["brew"]
      }
    ]
  },
  {
    toolId: "appium-mobile",
    steps: [
      {
        label: "Install Appium",
        commands: npmDevInstallCommands(["appium"]),
        prerequisites: ["node", "npm"]
      }
    ]
  },
  {
    toolId: "maestro-mobile",
    steps: [
      {
        label: "Install Maestro",
        commands: [
          ...brewFormulaInstallCommands("maestro"),
          "brew tap mobile-dev-inc/tap && brew install maestro",
          "brew tap mobile-dev-inc/tap && brew reinstall maestro",
          "brew install mobile-dev-inc/tap/maestro"
        ],
        prerequisites: ["brew"]
      }
    ]
  },
  {
    toolId: "mobsf-mobile-security",
    steps: [
      {
        label: "Pull MobSF image",
        commands: dockerPullCommands("opensecurity/mobile-security-framework-mobsf:latest"),
        prerequisites: ["docker", "docker-daemon"]
      }
    ]
  },
  {
    toolId: "newman-api",
    steps: [
      {
        label: "Install Newman",
        commands: npmDevInstallCommands(["newman"]),
        prerequisites: ["node", "npm"]
      }
    ]
  },
  {
    toolId: "restler-fuzzing",
    steps: [
      {
        label: "Clone RESTler source",
        commands: [
          "mkdir -p .automata/tools && if [ ! -d .automata/tools/restler-fuzzer/.git ]; then git clone https://github.com/microsoft/restler-fuzzer.git .automata/tools/restler-fuzzer; else git -C .automata/tools/restler-fuzzer pull --ff-only; fi"
        ],
        prerequisites: ["git"]
      },
      {
        label: "Build RESTler binaries",
        commands: [
          "mkdir -p .automata/tools/restler-bin && cd .automata/tools/restler-fuzzer && python3 ./build-restler.py --dest_dir ../restler-bin --python_path \"$(command -v python3)\"",
          "rm -rf .automata/tools/restler-bin && mkdir -p .automata/tools/restler-bin && cd .automata/tools/restler-fuzzer && python3 ./build-restler.py --dest_dir ../restler-bin --python_path \"$(command -v python3)\""
        ],
        prerequisites: ["python3", "dotnet8", "git"]
      }
    ]
  },
  {
    toolId: "pgtap-db",
    steps: [
      {
        label: "Install pgTAP extension",
        commands: [
          "pgxn install pgtap",
          "env PATH=\"$(brew --prefix postgresql@17)/bin:$PATH\" pgxn install pgtap"
        ],
        prerequisites: ["brew", "pgxn", "pg-config", "psql"]
      }
    ]
  },
  {
    toolId: "locust-load",
    steps: [
      {
        label: "Install Locust",
        commands: [
          "mkdir -p .automata/tools && python3 -m venv .automata/tools/locust-venv && .automata/tools/locust-venv/bin/python -m pip install --upgrade pip && .automata/tools/locust-venv/bin/python -m pip install locust",
          "rm -rf .automata/tools/locust-venv && mkdir -p .automata/tools && python3 -m venv .automata/tools/locust-venv && .automata/tools/locust-venv/bin/python -m pip install --upgrade pip && .automata/tools/locust-venv/bin/python -m pip install locust"
        ],
        prerequisites: ["python3", "pip"]
      }
    ]
  },
  {
    toolId: "sysbench-db",
    steps: [
      {
        label: "Install sysbench",
        commands: brewFormulaInstallCommands("sysbench"),
        prerequisites: ["brew"]
      }
    ]
  },
  {
    toolId: "trivy-supply-chain",
    steps: [
      {
        label: "Install Trivy",
        commands: brewFormulaInstallCommands("trivy"),
        prerequisites: ["brew"]
      }
    ]
  }
];

export class ToolInstallService {
  private readonly sessions = new Map<string, ToolInstallSession>();
  private readonly subscribers = new Map<string, Set<(event: RunnerEvent) => void>>();
  private readonly activeInstallKeys = new Set<string>();

  constructor(
    private readonly database: DatabaseService,
    private readonly executionService: ExecutionService,
    private readonly registry: RunnerRegistry
  ) {}

  listToolStates() {
    return Promise.all(toolCatalog.map((tool) => this.getToolState(tool)));
  }

  getToolPreflight(toolId: string, workspacePath?: string): ToolPreflight {
    const tool = toolCatalog.find((entry) => entry.id === toolId);
    if (!tool) {
      throw new Error("Tool not found.");
    }

    const shellPath = this.getShellCandidates().find((candidate) => this.isShellAvailable(candidate)) ?? "";
    const checks: SetupAuditCheck[] = [];
    const plan = this.getPlan(tool.id);
    const prerequisiteIds = [...new Set(plan?.steps.flatMap((step) => step.prerequisites ?? []) ?? [])];

    checks.push({
      id: "workspace",
      label: "Writable workspace",
      status: workspacePath ? "ready" : "missing",
      detail: workspacePath
        ? `Workspace selected: ${workspacePath}`
        : "Select a target project so installs stay scoped to an approved workspace.",
      autoFixAvailable: false,
      toolIds: [toolId]
    });

    checks.push({
      id: "shell",
      label: "Supported shell",
      status: shellPath ? "ready" : "action-required",
      detail: shellPath
        ? `Installer shell available at ${shellPath}.`
        : "No supported shell is available for running this tool install.",
      autoFixAvailable: false,
      toolIds: [toolId]
    });

    for (const prerequisiteId of prerequisiteIds) {
      const runtimeStatus = this.getPrerequisiteRuntimeStatus(prerequisiteId, shellPath);
      checks.push({
        id: runtimeStatus.id,
        label: runtimeStatus.label,
        status: runtimeStatus.status,
        detail: runtimeStatus.detail,
        autoFixAvailable: runtimeStatus.autoFixAvailable,
        toolIds: [toolId]
      });
    }

    const readyCount = checks.filter((check) => check.status === "ready").length;
    const missingCount = checks.filter((check) => check.status === "missing").length;
    const actionRequiredCount = checks.filter((check) => check.status === "action-required").length;

    return {
      toolId,
      workspacePath: workspacePath ?? "",
      ready: missingCount === 0 && actionRequiredCount === 0,
      checks,
      readyCount,
      missingCount,
      actionRequiredCount
    };
  }

  getSystemAudit(workspacePath?: string): SetupAudit {
    const shellPath = this.getShellCandidates().find((candidate) => this.isShellAvailable(candidate)) ?? "";
    const firstRun = !this.getAppStateValue("system_setup_seen");
    const checks = new Map<string, SetupAuditCheck>();
    const tools: SetupAuditToolStatus[] = [];

    checks.set("shell", {
      id: "shell",
      label: "Supported shell",
      status: shellPath ? "ready" : "action-required",
      detail: shellPath
        ? `Installer shell available at ${shellPath}.`
        : "No supported shell is available for running tool installs.",
      autoFixAvailable: false,
      toolIds: toolCatalog.map((tool) => tool.id)
    });

    checks.set("workspace", {
      id: "workspace",
      label: "Writable workspace",
      status: workspacePath ? "ready" : "missing",
      detail: workspacePath
        ? `Workspace selected: ${workspacePath}`
        : "Select a target project so installs stay scoped to an approved workspace.",
      autoFixAvailable: false,
      toolIds: toolCatalog.map((tool) => tool.id)
    });

    for (const tool of toolCatalog) {
      const plan = this.getPlan(tool.id);
      const prerequisiteIds = [...new Set(plan?.steps.flatMap((step) => step.prerequisites ?? []) ?? [])];
      const blockingCheckIds: string[] = [];

      for (const prerequisiteId of prerequisiteIds) {
        const runtimeStatus = this.getPrerequisiteRuntimeStatus(prerequisiteId, shellPath);
        const existing = checks.get(prerequisiteId);

        if (existing) {
          if (!existing.toolIds.includes(tool.id)) {
            existing.toolIds.push(tool.id);
          }
        } else {
          checks.set(prerequisiteId, {
            id: runtimeStatus.id,
            label: runtimeStatus.label,
            status: runtimeStatus.status,
            detail: runtimeStatus.detail,
            autoFixAvailable: runtimeStatus.autoFixAvailable,
            toolIds: [tool.id]
          });
        }

        if (runtimeStatus.status !== "ready") {
          blockingCheckIds.push(prerequisiteId);
        }
      }

      tools.push({
        toolId: tool.id,
        ready: blockingCheckIds.length === 0,
        blockingCheckIds
      });
    }

    const auditChecks = [...checks.values()];
    const readyCount = auditChecks.filter((check) => check.status === "ready").length;
    const missingCount = auditChecks.filter((check) => check.status === "missing").length;
    const actionRequiredCount = auditChecks.filter((check) => check.status === "action-required").length;
    const completed = missingCount === 0 && actionRequiredCount === 0;

    if (completed) {
      this.database.db
        .prepare(
          `INSERT INTO app_state(key, value) VALUES ('system_setup_seen', '1')
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`
        )
        .run();
    }

    return {
      workspacePath: workspacePath ?? "",
      firstRun,
      completed,
      checks: auditChecks,
      tools,
      readyCount,
      missingCount,
      actionRequiredCount
    };
  }

  async getToolState(tool: TestRunnerMetadata, workspacePath?: string) {
    const row = this.database.db
      .prepare(`SELECT value FROM app_state WHERE key = ?`)
      .get(this.getStateKey(tool.id, workspacePath)) as { value?: string } | undefined;

    const persisted = row?.value as ToolInstallState | undefined;
    const installed = await this.isInstalled(tool.id, workspacePath);
    const brokenInstall = this.hasBrokenInstall(tool.id, workspacePath, persisted, installed);
    const staleInstalling =
      persisted === "installing" &&
      !this.hasActiveInstallSession(tool.id, workspacePath);
    const normalizedPersisted =
      staleInstalling ? (installed ? "installed" : "failed") : persisted;
    const installState =
      normalizedPersisted === "installing"
        ? normalizedPersisted
        : installed
          ? "installed"
          : normalizedPersisted === "failed"
            ? brokenInstall
              ? "failed"
              : "not-installed"
          : brokenInstall
            ? "failed"
            : "not-installed";

    if (
      (staleInstalling ||
        (persisted === "installed" && installState !== "installed") ||
        (persisted === "failed" && installState === "not-installed")) &&
      workspacePath
    ) {
      this.persistState(tool.id, workspacePath, installState);
    }
    const runnerAvailable = Boolean(this.registry.get(tool.id));

    return {
      toolId: tool.id,
      installState,
      runnerAvailable,
      selectable: runnerAvailable && installState === "installed",
      supportsInstall: Boolean(this.getPlan(tool.id))
    };
  }

  private hasActiveInstallSession(toolId: string, workspacePath?: string) {
    if (!workspacePath) {
      return false;
    }

    const normalizedWorkspace = path.resolve(workspacePath);
    if (this.activeInstallKeys.has(`${toolId}:${normalizedWorkspace}`)) {
      return true;
    }

    for (const session of this.sessions.values()) {
      if (
        session.toolId === toolId &&
        path.resolve(session.workspacePath) === normalizedWorkspace &&
        (session.status === "queued" || session.status === "running")
      ) {
        return true;
      }
    }

    return false;
  }

  getSession(sessionId: string) {
    return this.sessions.get(sessionId);
  }

  subscribe(sessionId: string, listener: (event: RunnerEvent) => void) {
    const listeners = this.subscribers.get(sessionId) ?? new Set<(event: RunnerEvent) => void>();
    listeners.add(listener);
    this.subscribers.set(sessionId, listeners);
    return () => listeners.delete(listener);
  }

  async startInstall(toolId: string, workspacePath: string) {
    const tool = toolCatalog.find((entry) => entry.id === toolId);
    if (!tool) {
      throw new Error("Tool not found.");
    }

    const plan = this.getPlan(toolId);
    if (!plan) {
      throw new Error("No installer is configured for this tool yet.");
    }

    const normalizedWorkspace = path.resolve(workspacePath);
    await access(normalizedWorkspace, constants.R_OK | constants.W_OK);

    const state = await this.getToolState(tool, normalizedWorkspace);
    if (state.installState === "installing") {
      throw new Error("This tool is already installing.");
    }

    this.persistState(toolId, normalizedWorkspace, "installing");

    const session: ToolInstallSession = {
      id: nanoid(),
      toolId,
      workspacePath: normalizedWorkspace,
      status: "queued",
      startedAt: new Date().toISOString(),
      rawLogs: ""
    };

    this.sessions.set(session.id, session);

    queueMicrotask(() => {
      void this.runInstall(session, plan);
    });

    return session;
  }

  async startInstallAll(workspacePath: string) {
    const normalizedWorkspace = path.resolve(workspacePath);
    await access(normalizedWorkspace, constants.R_OK | constants.W_OK);

    const targets: Array<{ toolId: string; label: string; plan: InstallPlan }> = [];
    for (const tool of toolCatalog) {
      const plan = this.getPlan(tool.id);
      if (!plan) {
        continue;
      }

      const state = await this.getToolState(tool, normalizedWorkspace);
      if (state.installState === "installed" || state.installState === "installing") {
        continue;
      }

      targets.push({ toolId: tool.id, label: tool.label, plan });
    }

    if (targets.length === 0) {
      throw new Error("All installable tools are already installed or currently installing.");
    }

    const session: ToolInstallSession = {
      id: nanoid(),
      toolId: "install-all",
      workspacePath: normalizedWorkspace,
      status: "queued",
      startedAt: new Date().toISOString(),
      rawLogs: ""
    };

    this.sessions.set(session.id, session);

    queueMicrotask(() => {
      void this.runBulkInstall(session, targets);
    });

    return session;
  }

  async startBootstrap(workspacePath: string) {
    const normalizedWorkspace = path.resolve(workspacePath);
    await access(normalizedWorkspace, constants.R_OK | constants.W_OK);

    const audit = this.getSystemAudit(normalizedWorkspace);
    const shellPath = this.getShellCandidates().find((candidate) => this.isShellAvailable(candidate));
    if (!shellPath) {
      throw new Error("No supported shell was found for system setup.");
    }

    const prerequisiteOrder: InstallPrerequisiteId[] = [
      "brew",
      "node",
      "npm",
      "python3",
      "pip",
      "docker",
      "docker-daemon",
      "pgxn",
      "pg-config",
      "psql",
      "dotnet"
    ];

    const steps: InstallStep[] = [];
    const addedCommands = new Set<string>();

    for (const prerequisiteId of prerequisiteOrder) {
      const auditCheck = audit.checks.find((check) => check.id === prerequisiteId);
      const definition = prerequisiteDefinitions[prerequisiteId];
      if (!auditCheck || auditCheck.status === "ready" || !definition.autoFixCommands?.length) {
        continue;
      }

      const commands = definition.autoFixCommands.filter((command) => {
        if (addedCommands.has(command)) {
          return false;
        }
        addedCommands.add(command);
        return true;
      });

      if (commands.length > 0) {
        steps.push({
          label: `Prepare ${definition.label}`,
          commands,
          prerequisites: prerequisiteId === "brew" ? [] : ["brew"]
        });
      }
    }

    if (steps.length === 0) {
      throw new Error("System setup audit found nothing that can be auto-prepared.");
    }

    this.database.db
      .prepare(
        `INSERT INTO app_state(key, value) VALUES ('system_setup_seen', '1')
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      )
      .run();

    const session: ToolInstallSession = {
      id: nanoid(),
      toolId: "system-bootstrap",
      workspacePath: normalizedWorkspace,
      status: "queued",
      startedAt: new Date().toISOString(),
      rawLogs: ""
    };

    this.sessions.set(session.id, session);

    queueMicrotask(() => {
      void this.runInstall(session, { toolId: "system-bootstrap", steps });
    });

    return session;
  }

  private getPlan(toolId: string) {
    return installPlans.find((plan) => plan.toolId === toolId);
  }

  private getAppStateValue(key: string) {
    const row = this.database.db
      .prepare(`SELECT value FROM app_state WHERE key = ?`)
      .get(key) as { value?: string } | undefined;
    return row?.value ?? "";
  }

  private getShellCandidates() {
    const candidates = [process.env.SHELL, "/bin/zsh", "/bin/bash", "/bin/sh"].filter(
      (value): value is string => Boolean(value)
    );

    return [...new Set(candidates)].filter((shellPath) => existsSync(shellPath));
  }

  private isShellAvailable(shellPath: string) {
    const result = spawnSync(shellPath, ["-lc", "printf ready"], {
      encoding: "utf8"
    });

    return result.status === 0 && result.stdout.includes("ready");
  }

  private checkCommandWithShell(command: string, shellPath: string) {
    const result = spawnSync(shellPath, ["-lc", command], {
      encoding: "utf8"
    });

    return result.status === 0;
  }

  private getPrerequisiteRuntimeStatus(
    prerequisiteId: InstallPrerequisiteId,
    shellPath: string
  ): PrerequisiteRuntimeStatus {
    const definition = prerequisiteDefinitions[prerequisiteId];
    if (!shellPath) {
      return {
        id: prerequisiteId,
        label: definition.label,
        status: "action-required",
        detail: "A supported shell must be available before prerequisite checks can run.",
        autoFixAvailable: false
      };
    }

    const ready = this.checkCommandWithShell(definition.check, shellPath);
    return {
      id: prerequisiteId,
      label: definition.label,
      status: ready ? "ready" : definition.autoFixCommands?.length ? "missing" : "action-required",
      detail: ready ? `${definition.label} is available.` : definition.failureMessage,
      autoFixAvailable: !ready && Boolean(definition.autoFixCommands?.length)
    };
  }

  private appendLog(session: ToolInstallSession, chunk: string, eventType: "install-stdout" | "install-stderr" = "install-stdout") {
    session.rawLogs += chunk;
    this.emit(session.id, eventType, { chunk });
  }

  private shellEscape(value: string) {
    return `'${value.replace(/'/g, `'\\''`)}'`;
  }

  private appleScriptEscape(value: string) {
    return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  }

  private commandRequiresInteractivePrivilege(rawLogs: string) {
    return (
      rawLogs.includes("sudo: a terminal is required to read the password") ||
      rawLogs.includes("sudo: a password is required") ||
      rawLogs.includes("Running installer for") && rawLogs.includes("with `sudo`")
    );
  }

  private commandNeedsBrewTrustBypass(rawLogs: string) {
    return rawLogs.includes("tap trust is required");
  }

  private commandLooksLikeNoOpInstall(rawLogs: string) {
    return (
      rawLogs.includes("the latest version is already installed") ||
      rawLogs.includes("already installed") ||
      rawLogs.includes("Requirement already satisfied")
    );
  }

  private addBrewTrustBypass(command: string) {
    if (!command.includes("brew") || command.includes("HOMEBREW_NO_REQUIRE_TAP_TRUST=1")) {
      return command;
    }
    return `HOMEBREW_NO_REQUIRE_TAP_TRUST=1 ${command}`;
  }

  private canRetryWithPrivilege(command: string) {
    if (command.includes("brew install") || command.includes("brew upgrade")) {
      return false;
    }
    return false;
  }

  private getCommandAttempts(command: string): CommandAttempt[] {
    const attempts: CommandAttempt[] = [{ command }];
    const trustBypassed = this.addBrewTrustBypass(command);
    if (trustBypassed !== command) {
      attempts.push({ command: trustBypassed });
    }
    if (this.canRetryWithPrivilege(trustBypassed)) {
      attempts.push({ command: trustBypassed, privileged: true });
    }
    return attempts;
  }

  private async openCommandInTerminal(workspacePath: string, command: string) {
    const launcherPath = path.join(
      os.tmpdir(),
      `automata-install-${Date.now()}-${Math.random().toString(36).slice(2)}.command`
    );
    const launcherScript = [
      "#!/bin/zsh",
      "export PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
      `cd ${this.shellEscape(workspacePath)}`,
      command,
      'printf "\\nPress Enter to close this window...\\n"',
      "read"
    ].join("\n");

    await writeFile(launcherPath, `${launcherScript}\n`, "utf8");
    await chmod(launcherPath, 0o755);

    const result = spawnSync("open", ["-a", "Terminal", launcherPath], {
      encoding: "utf8"
    });

    return result.status === 0;
  }

  private async executePrivilegedCommand(session: ToolInstallSession, command: string) {
    const privilegedCwd =
      command.includes("brew install") || command.includes("brew upgrade")
        ? process.env.HOME ?? session.workspacePath
        : session.workspacePath;
    const shellCommand = [
      "export PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
      `cd ${this.shellEscape(privilegedCwd)}`,
      `${command} 2>&1`
    ].join("; ");

    const script = `do shell script ${this.appleScriptEscape(shellCommand)} with administrator privileges`;

    this.appendLog(
      session,
      "[install] Opening native macOS administrator prompt for this step.\n"
    );

    return this.executionService.execute("osascript", ["-e", script], {
      cwd: privilegedCwd,
      onStdout: (chunk) => this.appendLog(session, chunk),
      onStderr: (chunk) => this.appendLog(session, chunk, "install-stderr")
    });
  }

  private handleInteractivePrivilegeBlock(
    session: ToolInstallSession,
    command: string
  ): Promise<InteractiveInstallBlock> {
    const message =
      "Administrator approval is required for this install, so the command must continue in a real macOS terminal window.";
    return this.openCommandInTerminal(session.workspacePath, command).then((openedExternalTerminal) => {
      session.actionRequired = message;
      session.manualCommand = command;
      session.openedExternalTerminal = openedExternalTerminal;

      this.appendLog(session, `[action required] ${message}\n`, "install-stderr");
      this.appendLog(
        session,
        openedExternalTerminal
          ? "[action required] Opened Terminal.app with the install command. Complete the admin prompt there, then return here.\n"
          : "[action required] Unable to open Terminal.app automatically. Run the command below in Terminal manually.\n",
        "install-stderr"
      );
      this.appendLog(session, `[manual] cd ${session.workspacePath}\n`, "install-stderr");
      this.appendLog(session, `[manual] ${command}\n`, "install-stderr");

      return { message, manualCommand: command };
    });
  }

  private async ensurePrerequisite(
    session: ToolInstallSession,
    prerequisiteId: InstallPrerequisiteId,
    shellPath: string
  ) {
    const prerequisite = prerequisiteDefinitions[prerequisiteId];
    const satisfied = this.checkCommandWithShell(prerequisite.check, shellPath);
    if (satisfied) {
      this.appendLog(session, `[preflight] ${prerequisiteId}: ready\n`);
      return;
    }

    this.appendLog(session, `[preflight] ${prerequisiteId}: missing\n`);

    for (const autoFixCommand of prerequisite.autoFixCommands ?? []) {
      const attempts = this.getCommandAttempts(autoFixCommand);

      for (const [index, attempt] of attempts.entries()) {
        if (index > 0) {
          this.appendLog(
            session,
            attempt.privileged
              ? `[preflight] Retrying ${prerequisiteId} with native administrator approval.\n`
              : `[preflight] Retrying ${prerequisiteId} with Homebrew trust bypass.\n`
          );
        }

        this.appendLog(session, `$ ${attempt.command}\n`);
        const result = attempt.privileged
          ? await this.executePrivilegedCommand(session, attempt.command)
          : await this.executionService.execute(shellPath, ["-lc", attempt.command], {
              cwd: session.workspacePath,
              onStdout: (chunk) => this.appendLog(session, chunk),
              onStderr: (chunk) => this.appendLog(session, chunk, "install-stderr")
            });

        if (result.exitCode === 0 && this.checkCommandWithShell(prerequisite.check, shellPath)) {
          this.appendLog(session, `[preflight] ${prerequisiteId}: auto-fixed\n`);
          return;
        }

        if (attempt.privileged) {
          continue;
        }

        if (this.commandNeedsBrewTrustBypass(result.rawLogs)) {
          continue;
        }

        if (this.commandRequiresInteractivePrivilege(result.rawLogs)) {
          await this.handleInteractivePrivilegeBlock(session, attempt.command);
          throw new Error(prerequisite.failureMessage);
        }
      }
    }

    throw new Error(prerequisite.failureMessage);
  }

  private async runPreflight(session: ToolInstallSession, plan: InstallPlan, shellPath: string) {
    const prerequisites = [...new Set(plan.steps.flatMap((step) => step.prerequisites ?? []))];
    if (prerequisites.length === 0) {
      return;
    }

    this.appendLog(session, "[preflight] Validating installation dependencies\n");

    for (const prerequisiteId of prerequisites) {
      await this.ensurePrerequisite(session, prerequisiteId, shellPath);
    }
  }

  private getEnhancedInstallCommand(command: string) {
    if (command.startsWith("npm install ")) {
      return `${command} --loglevel verbose --progress=true`;
    }
    if (command.startsWith("python3 -m pip install ")) {
      return `${command} -v`;
    }
    return command;
  }

  private async executeStepCommand(
    session: ToolInstallSession,
    step: InstallStep,
    shellPath: string,
    command: string,
    privileged = false
  ) {
    const runtimeCommand = this.getEnhancedInstallCommand(command);
    const banner = `\n$ ${runtimeCommand}\n`;
    this.appendLog(session, banner);

    const stepStartedAt = Date.now();
    const heartbeat = setInterval(() => {
      const elapsedSeconds = Math.max(1, Math.floor((Date.now() - stepStartedAt) / 1000));
      const chunk = `[${step.label}] still running... ${elapsedSeconds}s elapsed\n`;
      this.appendLog(session, chunk);
    }, 3000);

    const execution = privileged
      ? this.executePrivilegedCommand(session, runtimeCommand)
      : this.executionService.execute(shellPath, ["-lc", runtimeCommand], {
          cwd: session.workspacePath,
          onStdout: (chunk) => this.appendLog(session, chunk),
          onStderr: (chunk) => this.appendLog(session, chunk, "install-stderr")
        });

    return execution.finally(() => clearInterval(heartbeat));
  }

  private async runStep(session: ToolInstallSession, step: InstallStep, shellPath: string) {
    let lastResult: Awaited<ReturnType<typeof this.executionService.execute>> | null = null;

    for (const [commandIndex, command] of step.commands.entries()) {
      const attempts = this.getCommandAttempts(command);

      for (const [attemptIndex, attempt] of attempts.entries()) {
        if (lastResult || attemptIndex > 0) {
          this.appendLog(
            session,
            attempt.privileged
              ? `[install] Retrying ${step.label} with native administrator approval.\n`
              : attempt.command !== command
                ? `[install] Retrying ${step.label} with Homebrew trust bypass.\n`
                : `[install] Retrying with fallback command for ${step.label}\n`
          );
        }

        const result = await this.executeStepCommand(
          session,
          step,
          shellPath,
          attempt.command,
          attempt.privileged
        );
        if (result.exitCode === 0) {
          const hasMoreFallbackCommands =
            commandIndex < step.commands.length - 1 || attemptIndex < attempts.length - 1;
          if (hasMoreFallbackCommands && this.commandLooksLikeNoOpInstall(result.rawLogs)) {
            this.appendLog(
              session,
              `[install] ${step.label} reported an existing install; trying repair fallback.\n`
            );
            lastResult = result;
            continue;
          }
          return 0;
        }

        if (!attempt.privileged) {
          if (this.commandNeedsBrewTrustBypass(result.rawLogs)) {
            lastResult = result;
            continue;
          }

          if (this.commandRequiresInteractivePrivilege(result.rawLogs)) {
            await this.handleInteractivePrivilegeBlock(session, attempt.command);
            return 1;
          }
        }

        lastResult = result;
      }
    }

    return lastResult?.exitCode ?? 1;
  }

  private async isInstalled(toolId: string, workspacePath?: string) {
    const packageNamesByTool: Record<string, string[]> = {
      "playwright-web": ["@playwright/test", "playwright"],
      "bruno-api": ["@usebruno/cli"],
      "loki-visual": ["loki"],
      "axe-accessibility": ["axe-core", "@axe-core/playwright", "@axe-core/cli"],
      "appium-mobile": ["appium"],
      "newman-api": ["newman"]
    };

    const commandByTool: Record<string, string> = {
      "k6-load": "k6",
      "mailpit-mfa": "mailpit",
      "owasp-zap": "zap",
      "maestro-mobile": "maestro",
      "locust-load": "locust",
      "sysbench-db": "sysbench",
      "trivy-supply-chain": "trivy",
      "newman-api": "newman",
      "appium-mobile": "appium"
    };

    if (workspacePath) {
      const packageNames = packageNamesByTool[toolId] ?? [];
      if (packageNames.length > 0) {
        const hasPackage = await this.workspaceHasAnyPackage(workspacePath, packageNames);
        if (hasPackage) {
          return true;
        }
      }

      if (toolId === "restler-fuzzing") {
        const restlerPath = path.join(workspacePath, ".automata", "tools", "restler-bin", "restler");
        try {
          await access(restlerPath, constants.R_OK);
          return true;
        } catch {}
      }

      if (toolId === "locust-load") {
        const locustPath = path.join(
          workspacePath,
          ".automata",
          "tools",
          "locust-venv",
          "bin",
          "locust"
        );
        try {
          await access(locustPath, constants.R_OK);
          return true;
        } catch {}
      }

      if (toolId === "owasp-zap") {
        const zapPaths = [
          "/Applications/ZAP.app/Contents/MacOS/ZAP.sh",
          "/Applications/ZAP.app",
          path.join(workspacePath, "ZAP.app")
        ];
        for (const zapPath of zapPaths) {
          try {
            await access(zapPath, constants.R_OK);
            return true;
          } catch {}
        }
      }
    }

    const command = commandByTool[toolId];
    if (!command) {
      return false;
    }

    const result = spawnSync("zsh", ["-lc", `command -v ${command}`], {
      encoding: "utf8"
    });

    return result.status === 0 && Boolean(result.stdout.trim());
  }

  private hasBrokenInstall(
    toolId: string,
    workspacePath: string | undefined,
    persisted: ToolInstallState | undefined,
    installed: boolean
  ) {
    if (installed) {
      return false;
    }

    if (toolId === "owasp-zap" && this.hasBrokenZapInstall()) {
      return true;
    }

    if (workspacePath) {
      if (
        toolId === "restler-fuzzing" &&
        (existsSync(path.join(workspacePath, ".automata", "tools", "restler-fuzzer")) ||
          existsSync(path.join(workspacePath, ".automata", "tools", "restler-bin")))
      ) {
        return true;
      }

      if (
        toolId === "locust-load" &&
        existsSync(path.join(workspacePath, ".automata", "tools", "locust-venv"))
      ) {
        return true;
      }
    }

    const brewFormulaByTool: Partial<Record<string, string[]>> = {
      "k6-load": ["k6"],
      "mailpit-mfa": ["mailpit"],
      "maestro-mobile": ["maestro"],
      "sysbench-db": ["sysbench"],
      "trivy-supply-chain": ["trivy"]
    };

    const brewCaskByTool: Partial<Record<string, string[]>> = {
      "owasp-zap": ["zap", "owasp-zap"]
    };

    if ((brewFormulaByTool[toolId] ?? []).some((formula) => this.hasInstalledBrewFormula(formula))) {
      return true;
    }

    if ((brewCaskByTool[toolId] ?? []).some((cask) => this.hasInstalledBrewCask(cask))) {
      return true;
    }

    return persisted === "installed";
  }

  private hasInstalledBrewCask(caskName: string) {
    const result = spawnSync("zsh", ["-lc", `brew info --cask ${caskName}`], {
      encoding: "utf8"
    });

    if (result.status !== 0) {
      return false;
    }

    return /Installed(?:\s|\(|$)/i.test(result.stdout);
  }

  private hasInstalledBrewFormula(formulaName: string) {
    const result = spawnSync("zsh", ["-lc", `brew info ${formulaName}`], {
      encoding: "utf8"
    });

    if (result.status !== 0) {
      return false;
    }

    return /Installed(?:\s|\(|$)/i.test(result.stdout);
  }

  private hasBrokenZapInstall() {
    if (
      existsSync("/Applications/ZAP.app/Contents/MacOS/ZAP.sh") ||
      existsSync(path.join(process.env.HOME ?? "", "Applications", "ZAP.app", "Contents", "MacOS", "ZAP.sh"))
    ) {
      return false;
    }

    if (existsSync("/opt/homebrew/Caskroom/zap") || existsSync("/usr/local/Caskroom/zap")) {
      return true;
    }

    return this.hasInstalledBrewCask("zap") || this.hasInstalledBrewCask("owasp-zap");
  }

  private async workspaceHasAnyPackage(workspacePath: string, packageNames: string[]) {
    try {
      const packageJsonPath = path.join(workspacePath, "package.json");
      const packageJson = JSON.parse(await readFile(packageJsonPath, "utf8")) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };

      return packageNames.some(
        (name) => packageJson.dependencies?.[name] || packageJson.devDependencies?.[name]
      );
    } catch {
      return false;
    }
  }

  private getStateKey(toolId: string, workspacePath?: string) {
    return `tool-install:${toolId}:${workspacePath ?? "__no_workspace__"}`;
  }

  private getActiveInstallKey(toolId: string, workspacePath: string) {
    return `${toolId}:${path.resolve(workspacePath)}`;
  }

  private persistState(toolId: string, workspacePath: string, state: ToolInstallState) {
    this.database.db
      .prepare(
        `INSERT INTO app_state(key, value) VALUES(?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      )
      .run(this.getStateKey(toolId, workspacePath), state);
  }

  private setActiveInstall(toolId: string, workspacePath: string, active: boolean) {
    const key = this.getActiveInstallKey(toolId, workspacePath);
    if (active) {
      this.activeInstallKeys.add(key);
      return;
    }
    this.activeInstallKeys.delete(key);
  }

  private emit(sessionId: string, type: RunnerEvent["type"], payload: Record<string, unknown>) {
    const event: RunnerEvent = {
      type,
      runId: sessionId,
      timestamp: new Date().toISOString(),
      payload
    };

    const listeners = this.subscribers.get(sessionId);
    if (!listeners) {
      return;
    }

    for (const listener of listeners) {
      listener(event);
    }
  }

  private async verifyInstalledTool(toolId: string, workspacePath: string) {
    const installed = await this.isInstalled(toolId, workspacePath);
    if (installed) {
      return { ok: true as const };
    }

    if (toolId === "owasp-zap" && this.hasBrokenZapInstall()) {
      return {
        ok: false as const,
        message:
          "OWASP ZAP still does not expose a runnable app bundle executable after repair. Reinstall ZAP so `ZAP.app/Contents/MacOS/ZAP.sh` exists."
      };
    }

    return {
      ok: false as const,
      message: "The install command completed, but the tool could not be verified as runnable."
    };
  }

  private async runInstall(session: ToolInstallSession, plan: InstallPlan) {
    session.status = "running";
    this.setActiveInstall(session.toolId, session.workspacePath, true);
    this.emit(session.id, "install-status", {
      status: session.status,
      toolId: session.toolId
    });

    try {
      const shellPath = this.getShellCandidates().find((candidate) =>
        this.isShellAvailable(candidate)
      );

      if (!shellPath) {
        throw new Error("No supported shell was found for tool installation.");
      }

      this.appendLog(session, `[preflight] Using shell ${shellPath}\n`);
      await this.runPreflight(session, plan, shellPath);

      for (const step of plan.steps) {
        const exitCode = await this.runStep(session, step, shellPath);
        if (exitCode !== 0) {
          this.appendLog(session, `[install] Failed while running ${step.label}.\n`, "install-stderr");
          session.status = "failed";
          session.exitCode = exitCode;
          session.finishedAt = new Date().toISOString();
          this.persistState(session.toolId, session.workspacePath, "failed");
          this.emit(session.id, "install-status", {
            status: session.status,
            toolId: session.toolId,
            exitCode
          });
          this.setActiveInstall(session.toolId, session.workspacePath, false);
          return;
        }
      }

      const verification = await this.verifyInstalledTool(session.toolId, session.workspacePath);
      if (!verification.ok) {
        this.appendLog(session, `${verification.message}\n`, "install-stderr");
        this.appendLog(
          session,
          "[install] Installation finished, but the tool is still not runnable.\n",
          "install-stderr"
        );
        session.status = "failed";
        session.exitCode = 1;
        session.finishedAt = new Date().toISOString();
        this.persistState(session.toolId, session.workspacePath, "failed");
        this.emit(session.id, "install-status", {
          status: session.status,
          toolId: session.toolId,
          exitCode: 1
        });
        this.setActiveInstall(session.toolId, session.workspacePath, false);
        return;
      }

      session.status = "installed";
      session.exitCode = 0;
      session.finishedAt = new Date().toISOString();
      this.appendLog(session, "[install] Completed successfully.\n");
      this.persistState(session.toolId, session.workspacePath, "installed");
      this.emit(session.id, "install-status", {
        status: session.status,
        toolId: session.toolId,
        exitCode: 0
      });
      this.setActiveInstall(session.toolId, session.workspacePath, false);
    } catch (error) {
      this.appendLog(
        session,
        `${error instanceof Error ? error.message : "Installation failed during preflight."}\n`,
        "install-stderr"
      );
      this.appendLog(session, "[install] Failed during preflight.\n", "install-stderr");
      session.status = "failed";
      session.exitCode = 1;
      session.finishedAt = new Date().toISOString();
      this.persistState(session.toolId, session.workspacePath, "failed");
      this.emit(session.id, "install-status", {
        status: session.status,
        toolId: session.toolId,
        exitCode: 1
      });
      this.setActiveInstall(session.toolId, session.workspacePath, false);
    }
  }

  private async runBulkInstall(
    session: ToolInstallSession,
    targets: Array<{ toolId: string; label: string; plan: InstallPlan }>
  ) {
    session.status = "running";
    this.emit(session.id, "install-status", {
      status: session.status,
      toolId: session.toolId
    });

    let failedCount = 0;

    try {
      const shellPath = this.getShellCandidates().find((candidate) =>
        this.isShellAvailable(candidate)
      );

      if (!shellPath) {
        throw new Error("No supported shell was found for bulk installation.");
      }

      this.appendLog(session, `[preflight] Using shell ${shellPath}\n`);

      for (const target of targets) {
        this.appendLog(session, `\n[bulk] Installing ${target.label}\n`);
        this.persistState(target.toolId, session.workspacePath, "installing");
        this.setActiveInstall(target.toolId, session.workspacePath, true);
        this.emit(session.id, "install-status", {
          status: "running",
          toolId: target.toolId
        });

        try {
          await this.runPreflight(session, target.plan, shellPath);
          let stepFailed = false;

          for (const step of target.plan.steps) {
            const exitCode = await this.runStep(session, step, shellPath);
            if (exitCode !== 0) {
              stepFailed = true;
              failedCount += 1;
              this.appendLog(
                session,
                `[install] Failed while running ${step.label} for ${target.label}.\n`,
                "install-stderr"
              );
              this.persistState(target.toolId, session.workspacePath, "failed");
              this.emit(session.id, "install-status", {
                status: "failed",
                toolId: target.toolId,
                exitCode
              });
              break;
            }
          }

          if (!stepFailed) {
            const verification = await this.verifyInstalledTool(target.toolId, session.workspacePath);
            if (!verification.ok) {
              failedCount += 1;
              this.appendLog(session, `${verification.message}\n`, "install-stderr");
              this.appendLog(
                session,
                `[install] ${target.label} finished, but the tool is still not runnable.\n`,
                "install-stderr"
              );
              this.persistState(target.toolId, session.workspacePath, "failed");
              this.emit(session.id, "install-status", {
                status: "failed",
                toolId: target.toolId,
                exitCode: 1
              });
            } else {
              this.persistState(target.toolId, session.workspacePath, "installed");
              this.emit(session.id, "install-status", {
                status: "installed",
                toolId: target.toolId,
                exitCode: 0
              });
              this.appendLog(session, `[install] ${target.label} completed successfully.\n`);
            }
          }
        } catch (error) {
          failedCount += 1;
          this.appendLog(
            session,
            `${error instanceof Error ? error.message : "Installation failed during preflight."}\n`,
            "install-stderr"
          );
          this.appendLog(
            session,
            `[install] Failed during preflight for ${target.label}.\n`,
            "install-stderr"
          );
          this.persistState(target.toolId, session.workspacePath, "failed");
          this.emit(session.id, "install-status", {
            status: "failed",
            toolId: target.toolId,
            exitCode: 1
          });
        } finally {
          this.setActiveInstall(target.toolId, session.workspacePath, false);
        }
      }

      session.status = failedCount > 0 ? "failed" : "installed";
      session.exitCode = failedCount > 0 ? 1 : 0;
      session.finishedAt = new Date().toISOString();
      this.appendLog(
        session,
        failedCount > 0
          ? `[install] Bulk install completed with ${failedCount} failure(s).\n`
          : "[install] Bulk install completed successfully.\n"
      );
      this.emit(session.id, "install-status", {
        status: session.status,
        toolId: session.toolId,
        exitCode: session.exitCode
      });
    } catch (error) {
      this.appendLog(
        session,
        `${error instanceof Error ? error.message : "Bulk installation failed."}\n`,
        "install-stderr"
      );
      session.status = "failed";
      session.exitCode = 1;
      session.finishedAt = new Date().toISOString();
      this.emit(session.id, "install-status", {
        status: session.status,
        toolId: session.toolId,
        exitCode: 1
      });
    }
  }
}
