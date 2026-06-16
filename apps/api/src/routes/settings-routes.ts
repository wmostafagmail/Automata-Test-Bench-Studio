import { FastifyInstance } from "fastify";
import { providerConfigSchema } from "@qa-suite/core";
import { z } from "zod";
import { LlmSettingsService } from "../services/llm-settings-service.js";

const updateSchema = z.object({
  provider: providerConfigSchema,
  apiKey: z.string().optional()
});
const modelDiscoverySchema = z.object({
  provider: providerConfigSchema,
  apiKey: z.string().optional()
});

export async function registerSettingsRoutes(
  app: FastifyInstance,
  llmSettings: LlmSettingsService
) {
  app.get("/settings/llm", async () => llmSettings.list());

  app.put("/settings/llm", async (request, reply) => {
    const parsed = updateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send(parsed.error.flatten());
    }

    const result = await llmSettings.upsert(parsed.data.provider, parsed.data.apiKey);
    return result;
  });

  app.post("/settings/llm/models", async (request, reply) => {
    const parsed = modelDiscoverySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send(parsed.error.flatten());
    }

    try {
      const models = await llmSettings.discoverModels(parsed.data.provider, parsed.data.apiKey);
      return { models };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to load models.";
      return reply.status(502).send({ message });
    }
  });
}
