import { RunnerInputField, TestRunnerMetadata } from "@qa-suite/core";
import { toolCatalog } from "@qa-suite/tool-catalog";

const CACHE_TTL_MS = 1000 * 60 * 60 * 6;

const fallbackCommandSuggestions: Record<string, string[]> = {
  "playwright-web": [
    "npx playwright test",
    "npx playwright test --headed",
    "npx playwright test --ui",
    "npx playwright test --project=chromium"
  ],
  "bruno-api": ["npx bru run bruno", "npx bru run bruno --env local"],
  "k6-load": ["k6 run tests/load.js", "k6 run tests/smoke.js"],
  "mailpit-mfa": ["mailpit version", "mailpit readyz"],
  "loki-visual": ["npx loki test", "npx loki update"],
  "axe-accessibility": [
    "npx --yes @axe-core/cli http://localhost:3000",
    "npx --yes @axe-core/cli http://localhost:3001"
  ],
  "owasp-zap": [
    "zap -cmd -quickurl http://localhost:3000 -quickprogress",
    "zap -cmd -quickurl http://localhost:3001 -quickprogress"
  ],
  "appium-mobile": ["appium --show-config", "appium server --use-plugins=images"],
  "maestro-mobile": ["maestro test flows/smoke.yaml", "maestro test flows/login.yaml"],
  "mobsf-mobile-security": [
    "docker image inspect opensecurity/mobile-security-framework-mobsf:latest",
    "docker run --rm opensecurity/mobile-security-framework-mobsf:latest"
  ],
  "newman-api": [
    "npx newman run collections/api.postman_collection.json",
    "npx newman run collections/smoke.postman_collection.json"
  ],
  "restler-fuzzing": [
    "dotnet .automata/tools/restler-bin/restler/Restler.dll --help",
    "dotnet .automata/tools/restler-bin/restler/Restler.dll fuzz --help"
  ],
  "pgtap-db": ["pg_prove --version", "pg_prove tests/*.sql"],
  "locust-load": [
    "./.automata/tools/locust-venv/bin/locust --version",
    "./.automata/tools/locust-venv/bin/locust -f locustfile.py --headless -u 5 -r 1 -t 30s"
  ],
  "sysbench-db": ["sysbench --version", "sysbench oltp_read_write --help"],
  "trivy-supply-chain": ["trivy fs .", "trivy fs --severity HIGH,CRITICAL ."]
};

const toolCommandMatchers: Record<string, RegExp[]> = {
  "playwright-web": [
    /^(?:npx\s+playwright(?:\s|$)|npm\s+exec\s+playwright(?:\s|$)|playwright(?:\s|$))/i
  ],
  "bruno-api": [/^(?:npx\s+bru(?:\s|$)|bru(?:\s|$))/i],
  "k6-load": [/^k6(?:\s|$)/i],
  "mailpit-mfa": [/^mailpit(?:\s|$)/i],
  "loki-visual": [/^(?:npx\s+loki(?:\s|$)|loki(?:\s|$))/i],
  "axe-accessibility": [/^(?:npx(?:\s+--yes)?\s+@axe-core\/cli(?:\s|$)|axe(?:\s|$))/i],
  "owasp-zap": [/^(?:zap(?:\s|$)|\/.*ZAP\.sh(?:\s|$))/i],
  "appium-mobile": [/^appium(?:\s|$)/i],
  "maestro-mobile": [/^maestro(?:\s|$)/i],
  "mobsf-mobile-security": [/^(?:docker(?:\s|$)|opensecurity\/mobile-security-framework-mobsf(?:\s|$))/i],
  "newman-api": [/^(?:npx\s+newman(?:\s|$)|newman(?:\s|$))/i],
  "restler-fuzzing": [/^(?:dotnet\b.*Restler\.dll(?:\s|$)|restler(?:\s|$))/i],
  "pgtap-db": [/^(?:pg_prove(?:\s|$)|pgxn(?:\s|$))/i],
  "locust-load": [/^(?:\.\/.*locust(?:\s|$)|locust(?:\s|$))/i],
  "sysbench-db": [/^sysbench(?:\s|$)/i],
  "trivy-supply-chain": [/^trivy(?:\s|$)/i]
};

const shellLanguages = new Set(["", "bash", "sh", "shell", "zsh", "console"]);

interface CachedSuggestions {
  expiresAt: number;
  suggestions: string[];
}

export class ToolCommandService {
  private readonly cache = new Map<string, CachedSuggestions>();

  async getSuggestions(toolId: string, requiredInputs: RunnerInputField[] = []) {
    const tool = toolCatalog.find((entry) => entry.id === toolId);
    if (!tool) {
      throw new Error("Tool not found.");
    }

    const cached = this.cache.get(toolId);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        toolId,
        suggestions: this.mergeSuggestions(requiredInputs, toolId, cached.suggestions),
        source: "cache"
      };
    }

    const repoSuggestions = await this.fetchRepoSuggestions(tool);
    this.cache.set(toolId, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      suggestions: repoSuggestions
    });

    return {
      toolId,
      suggestions: this.mergeSuggestions(requiredInputs, toolId, repoSuggestions),
      source: repoSuggestions.length > 0 ? "repo" : "fallback"
    };
  }

  private mergeSuggestions(
    requiredInputs: RunnerInputField[],
    toolId: string,
    repoSuggestions: string[]
  ) {
    const commandDefault = requiredInputs.find((field) => field.key === "command")?.defaultValue;
    const merged = new Set<string>();

    for (const suggestion of [commandDefault, ...repoSuggestions, ...(fallbackCommandSuggestions[toolId] ?? [])]) {
      const normalized = suggestion?.trim();
      if (normalized) {
        merged.add(normalized);
      }
    }

    return [...merged].slice(0, 12);
  }

  private async fetchRepoSuggestions(tool: TestRunnerMetadata) {
    const repo = this.parseGithubRepo(tool.docsUrl);
    if (!repo) {
      return [];
    }

    try {
      const response = await fetch(`https://api.github.com/repos/${repo.owner}/${repo.name}/readme`, {
        headers: {
          Accept: "application/vnd.github.raw+json",
          "User-Agent": "Automata-Test-Bench-Studio"
        }
      });

      if (!response.ok) {
        return [];
      }

      const markdown = await response.text();
      return this.extractCommandsFromMarkdown(tool.id, markdown);
    } catch {
      return [];
    }
  }

  private parseGithubRepo(url?: string) {
    if (!url) {
      return null;
    }

    const match = url.match(/github\.com\/([^/]+)\/([^/#?]+)/i);
    if (!match) {
      return null;
    }

    return {
      owner: match[1],
      name: match[2].replace(/\.git$/i, "")
    };
  }

  private extractCommandsFromMarkdown(toolId: string, markdown: string) {
    const lines = markdown.replace(/\r\n/g, "\n").split("\n");
    const suggestions: string[] = [];
    let inFence = false;
    let currentFenceLanguage = "";

    for (const rawLine of lines) {
      const fenceMatch = rawLine.match(/^```([A-Za-z0-9_-]*)\s*$/);
      if (fenceMatch) {
        if (inFence) {
          inFence = false;
          currentFenceLanguage = "";
        } else {
          inFence = true;
          currentFenceLanguage = fenceMatch[1]?.toLowerCase() ?? "";
        }
        continue;
      }

      if (!inFence || !shellLanguages.has(currentFenceLanguage)) {
        continue;
      }

      const candidate = this.normalizeCommandLine(rawLine);
      if (!candidate || !this.looksLikeRunnableCommand(toolId, candidate)) {
        continue;
      }

      suggestions.push(candidate);
      if (suggestions.length >= 12) {
        break;
      }
    }

    return [...new Set(suggestions)];
  }

  private normalizeCommandLine(rawLine: string) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      return "";
    }

    const withoutPrompt = trimmed.replace(/^\$\s+/, "");
    if (
      /\b(?:npm|pnpm|yarn|brew|pipx?|python3?\s+-m\s+pip|git|docker|npx|npm\s+exec|playwright|appium|maestro|trivy|newman|bru|k6|sysbench|locust|mailpit|pgxn|pg_prove|dotnet)\s+(?:install|uninstall|reinstall|remove|pull|init|add|upgrade|update)\b/i.test(
        withoutPrompt
      )
    ) {
      return "";
    }

    if (withoutPrompt.length > 180 || withoutPrompt.includes("|")) {
      return "";
    }

    return withoutPrompt;
  }

  private looksLikeRunnableCommand(toolId: string, candidate: string) {
    const matchers = toolCommandMatchers[toolId] ?? [];
    return matchers.some((matcher) => matcher.test(candidate));
  }
}
