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
    endpoint: "http://localhost:11434/v1",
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

    if (rows.length === 0) {
      return defaultProviders;
    }

    return rows.map((row) => ({
      providerId: row.provider_id,
      model: row.model,
      endpoint: row.endpoint ?? undefined,
      keyAlias: row.key_alias ?? undefined,
      configured: Boolean(row.configured)
    }));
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
}
