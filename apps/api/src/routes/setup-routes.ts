import { FastifyInstance } from "fastify";
import { toolInstallRequestSchema } from "@qa-suite/core";
import { ToolInstallService } from "../services/tool-install-service.js";
import { WorkspaceService } from "../services/workspace-service.js";

export async function registerSetupRoutes(
  app: FastifyInstance,
  installs: ToolInstallService,
  workspaceService: WorkspaceService
) {
  app.get("/setup/audit", async () => {
    const workspace = await workspaceService.getCurrentWorkspace();
    return installs.getSystemAudit(workspace.workspacePath);
  });

  app.post("/setup/bootstrap", async (request, reply) => {
    const parsed = toolInstallRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send(parsed.error.flatten());
    }

    try {
      return await installs.startBootstrap(parsed.data.workspacePath);
    } catch (error) {
      return reply.status(400).send({
        message: error instanceof Error ? error.message : "System setup could not be started."
      });
    }
  });
}
