import {
  ParsedTestReport,
  RunnerEvent,
  TestRunRequest,
  TestRunResult
} from "@qa-suite/core";
import { EventEmitter } from "node:events";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { nanoid } from "nanoid";
import { PlaywrightRunner } from "@qa-suite/runners-playwright";
import { DatabaseService } from "./database-service.js";
import { RunnerRegistry } from "./runner-registry.js";
import { ExecutionService } from "./execution-service.js";
import { artifactRoot } from "../lib/constants.js";

export class RunSessionService {
  private readonly emitter = new EventEmitter();

  constructor(
    private readonly database: DatabaseService,
    private readonly registry: RunnerRegistry,
    private readonly executionService: ExecutionService
  ) {}

  subscribe(runId: string, listener: (event: RunnerEvent) => void) {
    this.emitter.on(runId, listener);
    return () => this.emitter.off(runId, listener);
  }

  private emit(event: RunnerEvent) {
    this.emitter.emit(event.runId, event);
  }

  async startRun(request: TestRunRequest, rerunOf?: string): Promise<TestRunResult> {
    const runner = this.registry.get(request.toolId);
    if (!runner) {
      throw new Error(`Runner not found for tool ${request.toolId}`);
    }

    const validation = await runner.validateInputs(request);
    if (!validation.valid) {
      throw new Error(validation.errors.join(" "));
    }

    const runId = nanoid();
    const startedAt = new Date().toISOString();
    const artifactDir = path.join(artifactRoot, runId);
    await mkdir(artifactDir, { recursive: true });

    this.database.db
      .prepare(
        `INSERT INTO runs(id, tool_id, workspace_path, status, request_json, started_at, rerun_of)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        runId,
        request.toolId,
        request.workspacePath,
        "running",
        JSON.stringify(request),
        startedAt,
        rerunOf ?? null
      );

    this.emit({
      type: "run-status",
      runId,
      timestamp: startedAt,
      payload: { status: "running" }
    });

    const executionResult = await runner.runTest(request, {
      runId,
      artifactDir,
      emit: (event) => this.emit(event),
      execute: (command, args, options) =>
        this.executionService.execute(command, args, options)
    });

    let report: ParsedTestReport | undefined;
    if (executionResult.reportPath) {
      report = await runner.parseReport(
        executionResult.reportPath,
        executionResult.rawLogs
      );
    }

    const status =
      executionResult.exitCode === 0
        ? "passed"
        : executionResult.exitCode === null
          ? "cancelled"
          : "failed";
    const finishedAt = new Date().toISOString();

    const result: TestRunResult = {
      runId,
      toolId: request.toolId,
      status,
      startedAt,
      finishedAt,
      exitCode: executionResult.exitCode,
      artifacts: executionResult.artifacts,
      report
    };

    this.database.db
      .prepare(
        `UPDATE runs
         SET status = ?, result_json = ?, report_json = ?, raw_logs = ?, finished_at = ?
         WHERE id = ?`
      )
      .run(
        status,
        JSON.stringify(result),
        report ? JSON.stringify(report) : null,
        executionResult.rawLogs,
        finishedAt,
        runId
      );

    this.emit({
      type: "run-status",
      runId,
      timestamp: finishedAt,
      payload: { status, exitCode: executionResult.exitCode }
    });

    if (report) {
      this.emit({
        type: "report-ready",
        runId,
        timestamp: finishedAt,
        payload: { report }
      });
    }

    return result;
  }

  getRun(runId: string) {
    const row = this.database.db
      .prepare(`SELECT result_json, request_json, raw_logs, report_json FROM runs WHERE id = ?`)
      .get(runId) as
      | {
          result_json: string | null;
          request_json: string;
          raw_logs: string | null;
          report_json: string | null;
        }
      | undefined;

    if (!row) {
      return null;
    }

    const request = JSON.parse(row.request_json) as TestRunRequest;
    const result = row.result_json
      ? (JSON.parse(row.result_json) as TestRunResult)
      : null;
    return {
      request,
      result,
      rawLogs: row.raw_logs ?? "",
      report: row.report_json ? (JSON.parse(row.report_json) as ParsedTestReport) : null
    };
  }

  rerun(runId: string) {
    const current = this.getRun(runId);
    if (!current) {
      throw new Error("Run not found.");
    }
    return this.startRun(current.request, runId);
  }
}

