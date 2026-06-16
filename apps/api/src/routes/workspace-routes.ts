import { FastifyInstance } from "fastify";
import { workspaceSelectionSchema } from "@qa-suite/core";
import { WorkspaceService } from "../services/workspace-service.js";

export async function registerWorkspaceRoutes(
  app: FastifyInstance,
  workspaceService: WorkspaceService
) {
  app.get("/workspace/current", async () => workspaceService.getCurrentWorkspace());

  app.post("/workspace/select", async (request, reply) => {
    const parsed = workspaceSelectionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send(parsed.error.flatten());
    }

    try {
      return await workspaceService.selectWorkspace(parsed.data.workspacePath);
    } catch (error) {
      return reply.status(400).send({
        message: error instanceof Error ? error.message : "Workspace selection failed."
      });
    }
  });
}

