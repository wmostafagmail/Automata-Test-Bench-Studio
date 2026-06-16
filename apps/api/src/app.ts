import Fastify from "fastify";
import cors from "@fastify/cors";
import { PlaywrightRunner } from "@qa-suite/runners-playwright";
import { DatabaseService } from "./services/database-service.js";
import { ExecutionService } from "./services/execution-service.js";
import { HealingOrchestrator } from "./services/healing-orchestrator.js";
import { KeychainService } from "./services/keychain-service.js";
import { LlmSettingsService } from "./services/llm-settings-service.js";
import { PatchService } from "./services/patch-service.js";
import { RunnerRegistry } from "./services/runner-registry.js";
import { RunSessionService } from "./services/run-session-service.js";
import { ToolCommandService } from "./services/tool-command-service.js";
import { WorkspaceService } from "./services/workspace-service.js";
import { registerRunRoutes } from "./routes/run-routes.js";
import { registerSettingsRoutes } from "./routes/settings-routes.js";
import { registerToolInstallRoutes } from "./routes/tool-install-routes.js";
import { registerSetupRoutes } from "./routes/setup-routes.js";
import { registerToolRoutes } from "./routes/tool-routes.js";
import { registerWorkspaceRoutes } from "./routes/workspace-routes.js";
import { ToolInstallService } from "./services/tool-install-service.js";
import { createCatalogRunners } from "./services/catalog-runners.js";

export async function createApp() {
  const app = Fastify({ logger: true });
  await app.register(cors, { origin: true });

  const database = new DatabaseService();
  const registry = new RunnerRegistry();
  const executionService = new ExecutionService();
  const workspaceService = new WorkspaceService(database);
  const llmSettings = new LlmSettingsService(database, new KeychainService());
  const runSessions = new RunSessionService(database, registry, executionService);
  const healing = new HealingOrchestrator(database, llmSettings, runSessions);
  const patchService = new PatchService(healing);
  const toolCommands = new ToolCommandService();
  const toolInstalls = new ToolInstallService(database, executionService, registry);

  registry.register(new PlaywrightRunner());
  for (const runner of createCatalogRunners()) {
    registry.register(runner);
  }

  await registerToolRoutes(app, registry, toolCommands, toolInstalls, workspaceService);
  await registerToolInstallRoutes(app, toolInstalls);
  await registerSetupRoutes(app, toolInstalls, workspaceService);
  await registerWorkspaceRoutes(app, workspaceService);
  await registerSettingsRoutes(app, llmSettings);
  await registerRunRoutes(app, runSessions, healing, patchService);

  return app;
}
