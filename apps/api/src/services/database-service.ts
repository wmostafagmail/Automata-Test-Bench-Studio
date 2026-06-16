import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dataDir, sqlitePath } from "../lib/constants.js";

export class DatabaseService {
  readonly db: DatabaseSync;

  constructor() {
    mkdirSync(dataDir, { recursive: true });
    this.db = new DatabaseSync(sqlitePath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.initialize();
  }

  private initialize() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS app_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS recent_workspaces (
        path TEXT PRIMARY KEY,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS llm_settings (
        provider_id TEXT PRIMARY KEY,
        model TEXT NOT NULL,
        endpoint TEXT,
        key_alias TEXT,
        configured INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        tool_id TEXT NOT NULL,
        workspace_path TEXT NOT NULL,
        status TEXT NOT NULL,
        request_json TEXT NOT NULL,
        result_json TEXT,
        report_json TEXT,
        raw_logs TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        rerun_of TEXT
      );

      CREATE TABLE IF NOT EXISTS healing_suggestions (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        provider_id TEXT NOT NULL,
        model TEXT NOT NULL,
        suggestion_json TEXT NOT NULL,
        rollback_json TEXT,
        created_at TEXT NOT NULL,
        applied_at TEXT
      );
    `);
  }
}
