import { access } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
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

  async pickWorkspaceWithNativeDialog() {
    if (process.platform !== "darwin") {
      throw new Error("Native folder picker is currently supported on macOS only.");
    }

    const result = spawnSync(
      "osascript",
      [
        "-e",
        'try',
        "-e",
        'POSIX path of (choose folder with prompt "Select the target project workspace")',
        "-e",
        'on error number -128',
        "-e",
        'return ""',
        "-e",
        'end try'
      ],
      { encoding: "utf8" }
    );

    if (result.status !== 0) {
      throw new Error(result.stderr.trim() || "Unable to open the macOS folder picker.");
    }

    const selectedPath = result.stdout.trim();
    if (!selectedPath) {
      throw new Error("Workspace selection was cancelled.");
    }

    return this.selectWorkspace(selectedPath);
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
