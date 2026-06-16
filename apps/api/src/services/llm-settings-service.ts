import { ProviderConfig } from "@qa-suite/core";
import { DatabaseService } from "./database-service.js";
import { KeychainService } from "./keychain-service.js";

const defaultProviders: ProviderConfig[] = [
  {
    providerId: "openai",
    model: "gpt-5.5",
    endpoint: "https://api.openai.com/v1",
    keyAlias: "openai-default",
    configured: false
  },
  {
    providerId: "anthropic",
    model: "claude-sonnet-4-20250514",
    endpoint: "https://api.anthropic.com",
    keyAlias: "anthropic-default",
    configured: false
  },
  {
    providerId: "ollama",
    model: "llama3.1",
    endpoint: "http://localhost:11434/",
    keyAlias: "ollama-default",
    configured: false
  }
];

export class LlmSettingsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly keychain: KeychainService
  ) {}

  list() {
    const rows = this.database.db
      .prepare(`SELECT provider_id, model, endpoint, key_alias, configured FROM llm_settings`)
      .all() as Array<{
      provider_id: ProviderConfig["providerId"];
      model: string;
      endpoint: string | null;
      key_alias: string | null;
      configured: number;
    }>;

    const storedProviders = new Map(
      rows.map((row) => [
        row.provider_id,
        {
          providerId: row.provider_id,
          model: row.model,
          endpoint: row.endpoint ?? undefined,
          keyAlias: row.key_alias ?? undefined,
          configured: Boolean(row.configured)
        } satisfies ProviderConfig
      ])
    );

    return defaultProviders.map((provider) => storedProviders.get(provider.providerId) ?? provider);
  }

  async upsert(provider: ProviderConfig, apiKey?: string) {
    this.database.db
      .prepare(
        `INSERT INTO llm_settings(provider_id, model, endpoint, key_alias, configured)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(provider_id) DO UPDATE SET
           model = excluded.model,
           endpoint = excluded.endpoint,
           key_alias = excluded.key_alias,
           configured = excluded.configured`
      )
      .run(
        provider.providerId,
        provider.model,
        provider.endpoint ?? null,
        provider.keyAlias ?? null,
        provider.configured ? 1 : 0
      );

    if (apiKey && provider.keyAlias) {
      await this.keychain.setPassword(provider.keyAlias, apiKey);
    }

    return this.list();
  }

  async resolveApiKey(provider: ProviderConfig) {
    if (!provider.keyAlias) {
      return "";
    }
    return await this.keychain.getPassword(provider.keyAlias);
  }

  async discoverModels(provider: ProviderConfig, apiKey?: string) {
    const resolvedApiKey = apiKey || (await this.resolveApiKey(provider));

    if (provider.providerId === "openai") {
      if (!resolvedApiKey) {
        throw new Error("OpenAI API key is required before models can be loaded.");
      }
      return await this.fetchOpenAiCompatibleModels(provider, resolvedApiKey);
    }

    if (provider.providerId === "anthropic") {
      if (!resolvedApiKey) {
        throw new Error("Anthropic API key is required before models can be loaded.");
      }
      return await this.fetchAnthropicModels(provider, resolvedApiKey);
    }

    return await this.fetchOllamaModels(provider);
  }

  private async fetchOpenAiCompatibleModels(provider: ProviderConfig, apiKey: string) {
    const endpoint = this.buildModelsEndpoint(provider.endpoint ?? "https://api.openai.com/v1");
    const response = await fetch(endpoint, {
      headers: {
        Authorization: `Bearer ${apiKey}`
      }
    });

    if (!response.ok) {
      throw new Error(`OpenAI models request failed with ${response.status}.`);
    }

    const payload = (await response.json()) as {
      data?: Array<{ id?: string }>;
    };

    return this.normalizeModelList((payload.data ?? []).map((entry) => entry.id ?? ""));
  }

  private async fetchAnthropicModels(provider: ProviderConfig, apiKey: string) {
    const base = (provider.endpoint ?? "https://api.anthropic.com").replace(/\/+$/, "");
    const endpoint = base.endsWith("/v1") ? `${base}/models` : `${base}/v1/models`;
    const response = await fetch(endpoint, {
      headers: {
        "anthropic-version": "2023-06-01",
        "x-api-key": apiKey
      }
    });

    if (!response.ok) {
      throw new Error(`Anthropic models request failed with ${response.status}.`);
    }

    const payload = (await response.json()) as {
      data?: Array<{ id?: string }>;
    };

    return this.normalizeModelList((payload.data ?? []).map((entry) => entry.id ?? ""));
  }

  private async fetchOllamaModels(provider: ProviderConfig) {
    const endpoint = provider.endpoint ?? "http://localhost:11434/";
    const url = new URL(endpoint);
    const response = await fetch(`${url.origin}/api/tags`);

    if (!response.ok) {
      throw new Error(`Ollama models request failed with ${response.status}.`);
    }

    const payload = (await response.json()) as {
      models?: Array<{ model?: string; name?: string }>;
    };

    return this.normalizeModelList(
      (payload.models ?? []).map((entry) => entry.model ?? entry.name ?? "")
    );
  }

  private buildModelsEndpoint(baseEndpoint: string) {
    const trimmed = baseEndpoint.replace(/\/+$/, "");
    return trimmed.endsWith("/v1") ? `${trimmed}/models` : `${trimmed}/v1/models`;
  }

  private normalizeModelList(models: string[]) {
    return [...new Set(models.map((model) => model.trim()).filter(Boolean))].sort((left, right) =>
      left.localeCompare(right)
    );
  }
}
