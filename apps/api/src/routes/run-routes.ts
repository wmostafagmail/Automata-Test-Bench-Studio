import { FastifyInstance } from "fastify";
import {
  healingRequestSchema,
  patchApplySchema,
  testRunRequestSchema
} from "@qa-suite/core";
import { HealingOrchestrator } from "../services/healing-orchestrator.js";
import { PatchService } from "../services/patch-service.js";
import { RunSessionService } from "../services/run-session-service.js";

export async function registerRunRoutes(
  app: FastifyInstance,
  runSessions: RunSessionService,
  healing: HealingOrchestrator,
  patchService: PatchService
) {
  app.post("/runs", async (request, reply) => {
    const parsed = testRunRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send(parsed.error.flatten());
    }

    try {
      return await runSessions.startRun(parsed.data);
    } catch (error) {
      return reply.status(400).send({
        message: error instanceof Error ? error.message : "Run failed to start."
      });
    }
  });

  app.get<{ Params: { runId: string } }>("/runs/:runId", async (request, reply) => {
    const run = runSessions.getRun(request.params.runId);
    if (!run) {
      return reply.status(404).send({ message: "Run not found." });
    }
    return run;
  });

  app.get<{ Params: { runId: string } }>("/runs/:runId/stream", async (request, reply) => {
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      Connection: "keep-alive",
      "Cache-Control": "no-cache"
    });

    const send = (data: unknown) => {
      reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    const unsubscribe = runSessions.subscribe(request.params.runId, (event) => send(event));
    request.raw.on("close", () => unsubscribe());
  });

  app.post<{ Params: { runId: string } }>("/runs/:runId/heal", async (request, reply) => {
    const parsed = healingRequestSchema.safeParse({
      ...(request.body as object),
      runId: request.params.runId
    });
    if (!parsed.success) {
      return reply.status(400).send(parsed.error.flatten());
    }

    try {
      const suggestion = await healing.generate(parsed.data);
      return suggestion;
    } catch (error) {
      return reply.status(400).send({
        message:
          error instanceof Error ? error.message : "Healing suggestion could not be generated."
      });
    }
  });

  app.post<{ Params: { healingId: string } }>(
    "/healing/:healingId/apply",
    async (request, reply) => {
      const runPayload = patchApplySchema.safeParse({ healingId: request.params.healingId });
      if (!runPayload.success) {
        return reply.status(400).send(runPayload.error.flatten());
      }

      const suggestion = healing.getSuggestion(request.params.healingId);
      if (!suggestion) {
        return reply.status(404).send({ message: "Healing suggestion not found." });
      }

      const run = runSessions.getRun(suggestion.runId);
      if (!run) {
        return reply.status(400).send({ message: "Owning run not found for patch application." });
      }

      try {
        return await patchService.applySuggestion(
          request.params.healingId,
          run.request.workspacePath
        );
      } catch (error) {
        return reply.status(400).send({
          message: error instanceof Error ? error.message : "Patch application failed."
        });
      }
    }
  );

  app.post<{ Params: { runId: string } }>("/runs/:runId/rerun", async (request, reply) => {
    try {
      return await runSessions.rerun(request.params.runId);
    } catch (error) {
      return reply.status(400).send({
        message: error instanceof Error ? error.message : "Rerun failed."
      });
    }
  });
}
