import {
  BaseTestRunner,
  ParsedTestFinding,
  ParsedTestReport,
  RunnerExecutionContext,
  RunnerExecutionResult,
  RunnerInputField,
  RunnerValidationResult,
  TestRunRequest,
  TestRunnerMetadata
} from "@qa-suite/core";
import { access, mkdir, readFile } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";

const PLAYWRIGHT_REPORT_FILE = "playwright-report.json";

export class PlaywrightRunner implements BaseTestRunner {
  getMetadata(): TestRunnerMetadata {
    return {
      id: "playwright-web",
      label: "Playwright Web",
      category: "Web Application",
      status: "available",
      description:
        "Unified Playwright execution adapter for local cross-browser web quality validation.",
      strengths: [
        "Multi-browser automation with strong parallel isolation.",
        "Handles session storage and auth flows well once configured.",
        "Ideal Phase 1 runner to validate the plugin architecture."
      ],
      limitations: [
        "Requires explicit identity state setup for advanced auth scenarios.",
        "Not a dedicated security fuzzer.",
        "WebKit is not a perfect substitute for true iOS Safari hardware."
      ],
      defaultCommand: "npx playwright test",
      docsUrl: "https://github.com/microsoft/playwright"
    };
  }

  getRequiredInputs(): RunnerInputField[] {
    return [
      {
        key: "command",
        label: "Test Command",
        type: "text",
        required: true,
        description: "CLI command used to execute Playwright in the target workspace.",
        defaultValue: "npx playwright test",
        warning: "Command execution is limited to the selected workspace directory."
      },
      {
        key: "configPath",
        label: "Config Path",
        type: "text",
        required: false,
        placeholder: "playwright.config.ts",
        description: "Optional path to a specific Playwright config file."
      },
      {
        key: "grep",
        label: "Grep Filter",
        type: "text",
        required: false,
        placeholder: "@smoke"
      },
      {
        key: "project",
        label: "Browser Project",
        type: "select",
        required: false,
        defaultValue: "all",
        options: [
          { label: "All Projects", value: "all" },
          { label: "Chromium", value: "chromium" },
          { label: "Firefox", value: "firefox" },
          { label: "WebKit", value: "webkit" }
        ],
        warning:
          "WebKit is useful coverage, but it may not expose every real-device iOS Safari layout quirk."
      },
      {
        key: "baseUrl",
        label: "Base URL Override",
        type: "text",
        required: false,
        placeholder: "http://localhost:3000"
      }
    ];
  }

  async validateInputs(request: TestRunRequest): Promise<RunnerValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];
    const { workspacePath, inputs } = request;
    const command = inputs.command ?? "npx playwright test";
    const packageJsonPath = path.join(workspacePath, "package.json");

    try {
      await access(workspacePath, constants.R_OK);
    } catch {
      errors.push("Workspace path does not exist or is not readable.");
    }

    try {
      await access(packageJsonPath, constants.R_OK);
    } catch {
      errors.push("Workspace must contain a package.json file.");
    }

    if (!command.startsWith("npx playwright test")) {
      warnings.push(
        "The default safe command is `npx playwright test`. Custom commands should still remain Playwright-only."
      );
    }

    if (command.includes("&&") || command.includes(";") || command.includes("|")) {
      errors.push("Command cannot contain shell chaining or piping operators.");
    }

    try {
      const packageJson = JSON.parse(await readFile(packageJsonPath, "utf8")) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const hasPlaywright =
        packageJson.dependencies?.["@playwright/test"] ||
        packageJson.devDependencies?.["@playwright/test"] ||
        packageJson.dependencies?.playwright ||
        packageJson.devDependencies?.playwright;
      if (!hasPlaywright) {
        warnings.push(
          "Playwright dependency was not found in package.json. `npx playwright` may still work if available globally."
        );
      }
    } catch {
      warnings.push("package.json could not be parsed for dependency inspection.");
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
    const artifactDir = context.artifactDir;
    await mkdir(artifactDir, { recursive: true });

    const reportPath = path.join(artifactDir, PLAYWRIGHT_REPORT_FILE);
    const command = request.inputs.command ?? "npx playwright test";
    const args = this.buildArgs(request.inputs, reportPath);
    const commandParts = command.split(" ").filter(Boolean);
    const executable = commandParts[0]!;
    const baseArgs = commandParts.slice(1);
    const allArgs = [...baseArgs, ...args];

    const execution = await context.execute(executable, allArgs, {
      cwd: request.workspacePath,
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string"
          )
        ),
        BASE_URL: request.inputs.baseUrl || process.env.BASE_URL || "",
        PLAYWRIGHT_JSON_OUTPUT_FILE: reportPath
      },
      onStdout: (text) =>
        context.emit({
          type: "stdout",
          runId: context.runId,
          timestamp: new Date().toISOString(),
          payload: { chunk: text }
        }),
      onStderr: (text) =>
        context.emit({
          type: "stderr",
          runId: context.runId,
          timestamp: new Date().toISOString(),
          payload: { chunk: text }
        })
    });

    const artifacts = [{ label: "Playwright JSON Report", path: reportPath }];

    return {
      exitCode: execution.exitCode,
      artifacts,
      reportPath,
      rawLogs: execution.rawLogs
    };
  }

  async parseReport(reportPath: string, rawLogs: string): Promise<ParsedTestReport> {
    try {
      const content = await readFile(reportPath, "utf8");
      const report = JSON.parse(content) as {
        stats?: {
          expected?: number;
          unexpected?: number;
          skipped?: number;
          duration?: number;
        };
        suites?: Array<{
          title?: string;
          specs?: Array<{
            title?: string;
            file?: string;
            tests?: Array<{
              status?: string;
              results?: Array<{
                status?: string;
                error?: { message?: string; stack?: string };
                attachments?: Array<{
                  name?: string;
                  path?: string;
                  contentType?: string;
                }>;
              }>;
            }>;
          }>;
          suites?: Array<unknown>;
        }>;
      };

      const findings: ParsedTestFinding[] = [];
      for (const suite of report.suites ?? []) {
        for (const spec of suite.specs ?? []) {
          for (const test of spec.tests ?? []) {
            const latestResult = test.results?.at(-1);
            const stack = latestResult?.error?.stack;
            const sourceFiles = this.extractSourceFiles(stack, spec.file);
            findings.push({
              id: `${spec.file ?? "unknown"}:${spec.title ?? "test"}`,
              title: spec.title ?? "Unnamed test",
              status:
                test.status === "failed" || latestResult?.status === "failed"
                  ? "failed"
                  : test.status === "skipped"
                    ? "skipped"
                    : "passed",
              errorMessage: latestResult?.error?.message,
              stack,
              testFile: spec.file,
              sourceFiles,
              attachments: (latestResult?.attachments ?? []).map((attachment) => ({
                name: attachment.name ?? "attachment",
                path: attachment.path,
                contentType: attachment.contentType
              }))
            });
          }
        }
      }

      return {
        summary: {
          total: findings.length,
          passed: findings.filter((finding) => finding.status === "passed").length,
          failed: findings.filter((finding) => finding.status === "failed").length,
          skipped: findings.filter((finding) => finding.status === "skipped").length,
          durationMs: report.stats?.duration ?? 0
        },
        findings,
        rawReportPath: reportPath,
        rawLogs
      };
    } catch {
      return this.parseFallback(rawLogs, reportPath);
    }
  }

  private buildArgs(inputs: TestRunRequest["inputs"], reportPath: string) {
    const args = [
      "--reporter=line,json",
      `--output=${path.dirname(reportPath)}`
    ];

    if (inputs.configPath) {
      args.push(`--config=${inputs.configPath}`);
    }
    if (inputs.grep) {
      args.push(`--grep=${inputs.grep}`);
    }
    if (inputs.project && inputs.project !== "all") {
      args.push(`--project=${inputs.project}`);
    }
    return args;
  }

  private extractSourceFiles(stack?: string, fallbackFile?: string) {
    const files = new Set<string>();
    if (fallbackFile) {
      files.add(fallbackFile);
    }
    if (stack) {
      const matches = stack.matchAll(/([A-Za-z0-9_./-]+\.(ts|tsx|js|jsx))/g);
      for (const match of matches) {
        files.add(match[1]);
      }
    }
    return [...files];
  }

  private parseFallback(rawLogs: string, reportPath: string): ParsedTestReport {
    const firstFailure = rawLogs
      .split("\n")
      .find((line) => /failed|error/i.test(line));

    return {
      summary: {
        total: 1,
        passed: 0,
        failed: 1,
        skipped: 0,
        durationMs: 0
      },
      findings: [
        {
          id: "playwright-fallback-failure",
          title: "Playwright execution failure",
          status: "failed",
          errorMessage: firstFailure ?? "Playwright report was unavailable.",
          stack: rawLogs,
          sourceFiles: [],
          attachments: []
        }
      ],
      rawReportPath: reportPath,
      rawLogs
    };
  }
}
