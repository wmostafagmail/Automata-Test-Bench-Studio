import {
  HealingRequest,
  HealingSuggestion,
  ParsedTestFinding,
  ParsedTestReport,
  ProviderConfig
} from "@qa-suite/core";
import { readFile } from "node:fs/promises";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { nanoid } from "nanoid";
import { DatabaseService } from "./database-service.js";
import { LlmSettingsService } from "./llm-settings-service.js";
import { RunSessionService } from "./run-session-service.js";

export class HealingOrchestrator {
  constructor(
    private readonly database: DatabaseService,
    private readonly llmSettings: LlmSettingsService,
    private readonly runSessions: RunSessionService
  ) {}

  async generate(request: HealingRequest) {
    const run = this.runSessions.getRun(request.runId);
    if (!run?.result || !run.report) {
      throw new Error("Run report was not found.");
    }

    const failingFindings = run.report.findings.filter(
      (finding) => finding.status === "failed"
    );
    const sourceContext = await this.loadSourceContext(
      run.request.workspacePath,
      failingFindings
    );
    const suggestion = await this.callProvider(
      request.provider,
      run.report,
      sourceContext,
      request.additionalInstructions
    );

    const healingId = nanoid();
    const createdAt = new Date().toISOString();
    const normalized: HealingSuggestion = {
      id: healingId,
      runId: request.runId,
      providerId: request.provider.providerId,
      model: request.provider.model,
      diagnosis: suggestion.diagnosis,
      reasoningSummary: suggestion.reasoningSummary,
      confidence: suggestion.confidence,
      touchedFiles: suggestion.touchedFiles,
      unifiedDiff: suggestion.unifiedDiff,
      createdAt
    };

    this.database.db
      .prepare(
        `INSERT INTO healing_suggestions(id, run_id, provider_id, model, suggestion_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        healingId,
        request.runId,
        request.provider.providerId,
        request.provider.model,
        JSON.stringify(normalized),
        createdAt
      );

    return normalized;
  }

  getSuggestion(healingId: string) {
    const row = this.database.db
      .prepare(`SELECT suggestion_json FROM healing_suggestions WHERE id = ?`)
      .get(healingId) as { suggestion_json: string } | undefined;
    return row ? (JSON.parse(row.suggestion_json) as HealingSuggestion) : null;
  }

  async markApplied(healingId: string, rollbackSnapshot: string) {
    this.database.db
      .prepare(
        `UPDATE healing_suggestions SET rollback_json = ?, applied_at = ? WHERE id = ?`
      )
      .run(rollbackSnapshot, new Date().toISOString(), healingId);
  }

  private async loadSourceContext(
    workspacePath: string,
    findings: ParsedTestFinding[]
  ) {
    const uniqueFiles = [...new Set(findings.flatMap((finding) => finding.sourceFiles))]
      .slice(0, 6)
      .map((filePath) =>
        path.isAbsolute(filePath) ? filePath : path.join(workspacePath, filePath)
      );

    const contexts = await Promise.all(
      uniqueFiles.map(async (filePath) => {
        try {
          const content = await readFile(filePath, "utf8");
          return {
            filePath,
            content: content.slice(0, 8000)
          };
        } catch {
          return {
            filePath,
            content: ""
          };
        }
      })
    );

    return contexts.filter((entry) => entry.content);
  }

  private async callProvider(
    provider: ProviderConfig,
    report: ParsedTestReport,
    sourceContext: Array<{ filePath: string; content: string }>,
    additionalInstructions?: string
  ) {
    const apiKey = await this.llmSettings.resolveApiKey(provider);
    if (!apiKey && provider.providerId !== "ollama") {
      throw new Error(`No API key was found for provider ${provider.providerId}.`);
    }

    const systemPrompt = [
      "You are a senior QA healing agent.",
      "Return strict JSON with keys: diagnosis, reasoningSummary, confidence, touchedFiles, unifiedDiff.",
      "Use unified diff format only.",
      "Keep the fix localized to the files implied by the failure when possible."
    ].join(" ");

    const userPrompt = JSON.stringify(
      {
        reportSummary: report.summary,
        findings: report.findings.filter((finding) => finding.status === "failed"),
        sourceContext,
        additionalInstructions: additionalInstructions ?? ""
      },
      null,
      2
    );

    if (provider.providerId === "anthropic") {
      const client = new Anthropic({ apiKey });
      const response = await client.messages.create({
        model: provider.model,
        max_tokens: 1800,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }]
      });
      const text = response.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("\n");
      return JSON.parse(text) as {
        diagnosis: string;
        reasoningSummary: string;
        confidence: number;
        touchedFiles: string[];
        unifiedDiff: string;
      };
    }

    const client = new OpenAI({
      apiKey: apiKey || "ollama",
      baseURL: this.resolveOpenAiCompatibleBaseUrl(provider)
    });
    const response = await client.chat.completions.create({
      model: provider.model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ]
    });

    const text = response.choices[0]?.message?.content ?? "{}";
    return JSON.parse(text) as {
      diagnosis: string;
      reasoningSummary: string;
      confidence: number;
      touchedFiles: string[];
      unifiedDiff: string;
    };
  }

  private resolveOpenAiCompatibleBaseUrl(provider: ProviderConfig) {
    if (!provider.endpoint) {
      return provider.providerId === "ollama" ? "http://localhost:11434/v1" : undefined;
    }

    if (provider.providerId !== "ollama") {
      return provider.endpoint;
    }

    const trimmed = provider.endpoint.replace(/\/+$/, "");
    return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
  }
}
