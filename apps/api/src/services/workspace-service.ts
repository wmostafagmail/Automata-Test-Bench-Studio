import { access } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { DatabaseService } from "./database-service.js";

export class WorkspaceService {
  constructor(private readonly database: DatabaseService) {}

  async selectWorkspace(workspacePath: string) {
    const normalizedPath = path.resolve(workspacePath);
    await access(normalizedPath, constants.R_OK);

    this.database.db
      .prepare(
        `INSERT INTO app_state(key, value) VALUES ('current_workspace', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      )
      .run(normalizedPath);

    this.database.db
      .prepare(
        `INSERT INTO recent_workspaces(path, updated_at) VALUES (?, ?)
         ON CONFLICT(path) DO UPDATE SET updated_at = excluded.updated_at`
      )
      .run(normalizedPath, new Date().toISOString());

    return this.getCurrentWorkspace();
  }

  getCurrentWorkspace() {
    const row = this.database.db
      .prepare(`SELECT value FROM app_state WHERE key = 'current_workspace'`)
      .get() as { value?: string } | undefined;

    const recent = this.database.db
      .prepare(`SELECT path FROM recent_workspaces ORDER BY updated_at DESC LIMIT 8`)
      .all() as Array<{ path: string }>;

    return {
      workspacePath: row?.value ?? "",
      recentWorkspaces: recent.map((entry) => entry.path)
    };
  }
}

