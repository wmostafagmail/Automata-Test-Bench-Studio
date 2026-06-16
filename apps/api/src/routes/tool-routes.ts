import { FastifyInstance } from "fastify";
import { toolCatalog } from "@qa-suite/tool-catalog";
import { RunnerRegistry } from "../services/runner-registry.js";

export async function registerToolRoutes(
  app: FastifyInstance,
  registry: RunnerRegistry
) {
  app.get("/tools", async () =>
    toolCatalog.map((tool) => ({
      ...tool,
      requiredInputs: registry.get(tool.id)?.getRequiredInputs() ?? []
    }))
  );

  app.get<{ Params: { toolId: string } }>("/tools/:toolId", async (request, reply) => {
    const tool = toolCatalog.find((entry) => entry.id === request.params.toolId);
    if (!tool) {
      return reply.status(404).send({ message: "Tool not found." });
    }
    return {
      ...tool,
      requiredInputs: registry.get(tool.id)?.getRequiredInputs() ?? []
    };
  });
}

