import { FastifyInstance } from "fastify";
import { toolCatalog } from "@qa-suite/tool-catalog";
import { RunnerRegistry } from "../services/runner-registry.js";
import { ToolCommandService } from "../services/tool-command-service.js";
import { ToolInstallService } from "../services/tool-install-service.js";
import { WorkspaceService } from "../services/workspace-service.js";

export async function registerToolRoutes(
  app: FastifyInstance,
  registry: RunnerRegistry,
  commands: ToolCommandService,
  installs: ToolInstallService,
  workspaceService: WorkspaceService
) {
  app.get("/tools", async () => {
    const workspace = await workspaceService.getCurrentWorkspace();
    return await Promise.all(
      toolCatalog.map(async (tool) => ({
        ...tool,
        requiredInputs: registry.get(tool.id)?.getRequiredInputs() ?? [],
        ...(await installs.getToolState(tool, workspace.workspacePath))
      }))
    );
  });

  app.get<{ Params: { toolId: string } }>("/tools/:toolId", async (request, reply) => {
    const tool = toolCatalog.find((entry) => entry.id === request.params.toolId);
    if (!tool) {
      return reply.status(404).send({ message: "Tool not found." });
    }
    const workspace = await workspaceService.getCurrentWorkspace();
    return {
      ...tool,
      requiredInputs: registry.get(tool.id)?.getRequiredInputs() ?? [],
      ...(await installs.getToolState(tool, workspace.workspacePath))
    };
  });

  app.get<{ Params: { toolId: string } }>("/tools/:toolId/preflight", async (request, reply) => {
    try {
      const workspace = await workspaceService.getCurrentWorkspace();
      return installs.getToolPreflight(request.params.toolId, workspace.workspacePath);
    } catch (error) {
      return reply.status(404).send({
        message: error instanceof Error ? error.message : "Tool preflight not available."
      });
    }
  });

  app.get<{ Params: { toolId: string } }>("/tools/:toolId/commands", async (request, reply) => {
    const tool = toolCatalog.find((entry) => entry.id === request.params.toolId);
    if (!tool) {
      return reply.status(404).send({ message: "Tool not found." });
    }

    try {
      const requiredInputs = registry.get(tool.id)?.getRequiredInputs() ?? [];
      return await commands.getSuggestions(tool.id, requiredInputs);
    } catch (error) {
      return reply.status(502).send({
        message: error instanceof Error ? error.message : "Tool command suggestions unavailable."
      });
    }
  });
}
