import { z } from "zod";

export type ToolStatus = "available" | "coming-soon";
export type ToolInstallState = "not-installed" | "installing" | "installed" | "failed";
export type InputFieldType =
  | "text"
  | "textarea"
  | "select"
  | "directory"
  | "secret"
  | "number";

export interface TestRunnerMetadata {
  id: string;
  label: string;
  category: string;
  status: ToolStatus;
  description: string;
  strengths: string[];
  limitations: string[];
  defaultCommand?: string;
  docsUrl?: string;
}

export interface ToolInstallSession {
  id: string;
  toolId: string;
  workspacePath: string;
  status: "queued" | "running" | "installed" | "failed";
  startedAt: string;
  finishedAt?: string;
  exitCode?: number | null;
  rawLogs: string;
  actionRequired?: string;
  manualCommand?: string;
  openedExternalTerminal?: boolean;
}

export interface SetupAuditCheck {
  id: string;
  label: string;
  status: "ready" | "missing" | "action-required";
  detail: string;
  autoFixAvailable: boolean;
  toolIds: string[];
}

export interface SetupAuditToolStatus {
  toolId: string;
  ready: boolean;
  blockingCheckIds: string[];
}

export interface SetupAudit {
  workspacePath: string;
  firstRun: boolean;
  completed: boolean;
  checks: SetupAuditCheck[];
  tools: SetupAuditToolStatus[];
  readyCount: number;
  missingCount: number;
  actionRequiredCount: number;
}

export interface ToolPreflight {
  toolId: string;
  workspacePath: string;
  ready: boolean;
  checks: SetupAuditCheck[];
  readyCount: number;
  missingCount: number;
  actionRequiredCount: number;
}

export interface RunnerInputField {
  key: string;
  label: string;
  type: InputFieldType;
  required: boolean;
  description?: string;
  placeholder?: string;
  warning?: string;
  defaultValue?: string;
  options?: Array<{ label: string; value: string }>;
}

export interface RunnerValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface ExecutionArtifact {
  label: string;
  path: string;
}

export interface TestRunInputMap {
  [key: string]: string | undefined;
}

export interface TestRunRequest {
  toolId: string;
  workspacePath: string;
  inputs: TestRunInputMap;
}

export interface TestRunResult {
  runId: string;
  toolId: string;
  status: "queued" | "running" | "passed" | "failed" | "cancelled";
  startedAt: string;
  finishedAt?: string;
  exitCode?: number | null;
  artifacts: ExecutionArtifact[];
  report?: ParsedTestReport;
}

export interface ParsedTestAttachment {
  name: string;
  path?: string;
  contentType?: string;
}

export interface ParsedTestFinding {
  id: string;
  title: string;
  status: "failed" | "passed" | "skipped";
  errorMessage?: string;
  stack?: string;
  testFile?: string;
  sourceFiles: string[];
  attachments: ParsedTestAttachment[];
}

export interface ParsedTestReport {
  summary: {
    total: number;
    passed: number;
    failed: number;
    skipped: number;
    durationMs: number;
  };
  findings: ParsedTestFinding[];
  rawReportPath?: string;
  rawLogs?: string;
}

export interface HealingRequest {
  runId: string;
  provider: ProviderConfig;
  additionalInstructions?: string;
}

export interface HealingSuggestion {
  id: string;
  runId: string;
  providerId: string;
  model: string;
  diagnosis: string;
  reasoningSummary: string;
  confidence: number;
  touchedFiles: string[];
  unifiedDiff: string;
  createdAt: string;
}

export interface ProviderConfig {
  providerId: "openai" | "anthropic" | "ollama";
  model: string;
  endpoint?: string;
  keyAlias?: string;
  configured: boolean;
}

export interface BaseTestRunner {
  getMetadata(): TestRunnerMetadata;
  getRequiredInputs(): RunnerInputField[];
  validateInputs(request: TestRunRequest): Promise<RunnerValidationResult>;
  runTest(
    request: TestRunRequest,
    context: RunnerExecutionContext
  ): Promise<RunnerExecutionResult>;
  parseReport(reportPath: string, rawLogs: string): Promise<ParsedTestReport>;
}

export interface RunnerExecutionContext {
  runId: string;
  artifactDir: string;
  emit(event: RunnerEvent): void;
  execute(command: string, args: string[], options: CommandExecutionOptions): Promise<CommandExecutionResult>;
}

export interface RunnerExecutionResult {
  exitCode: number | null;
  artifacts: ExecutionArtifact[];
  reportPath?: string;
  rawLogs: string;
}

export interface CommandExecutionOptions {
  cwd: string;
  env?: Record<string, string>;
  onStdout(chunk: string): void;
  onStderr(chunk: string): void;
}

export interface CommandExecutionResult {
  exitCode: number | null;
  rawLogs: string;
}

export interface RunnerEvent {
  type:
    | "run-status"
    | "stdout"
    | "stderr"
    | "report-ready"
    | "healing-status"
    | "healing-ready"
    | "patch-applied"
    | "install-status"
    | "install-stdout"
    | "install-stderr";
  runId: string;
  timestamp: string;
  payload: Record<string, unknown>;
}

export const providerConfigSchema = z.object({
  providerId: z.enum(["openai", "anthropic", "ollama"]),
  model: z.string().min(1),
  endpoint: z.string().url().optional().or(z.literal("")),
  keyAlias: z.string().optional(),
  configured: z.boolean()
});

export const testRunRequestSchema = z.object({
  toolId: z.string().min(1),
  workspacePath: z.string().min(1),
  inputs: z.record(z.string().optional())
});

export const healingRequestSchema = z.object({
  runId: z.string().min(1),
  provider: providerConfigSchema,
  additionalInstructions: z.string().optional()
});

export const workspaceSelectionSchema = z.object({
  workspacePath: z.string().min(1)
});

export const toolInstallRequestSchema = z.object({
  workspacePath: z.string().min(1)
});

export const patchApplySchema = z.object({
  healingId: z.string().min(1)
});

export const toolIds = [
  "playwright-web",
  "k6-load",
  "owasp-zap",
  "appium-mobile"
] as const;

export type ToolId = (typeof toolIds)[number];
