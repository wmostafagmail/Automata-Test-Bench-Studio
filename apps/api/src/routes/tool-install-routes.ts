import { FastifyInstance } from "fastify";
import { toolInstallRequestSchema } from "@qa-suite/core";
import { ToolInstallService } from "../services/tool-install-service.js";

export async function registerToolInstallRoutes(
  app: FastifyInstance,
  installs: ToolInstallService
) {
  app.post("/tools/install-all", async (request, reply) => {
    const parsed = toolInstallRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send(parsed.error.flatten());
    }

    try {
      return await installs.startInstallAll(parsed.data.workspacePath);
    } catch (error) {
      return reply.status(400).send({
        message: error instanceof Error ? error.message : "Bulk installation could not be started."
      });
    }
  });

  app.post<{ Params: { toolId: string } }>("/tools/:toolId/install", async (request, reply) => {
    const parsed = toolInstallRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send(parsed.error.flatten());
    }

    try {
      return await installs.startInstall(request.params.toolId, parsed.data.workspacePath);
    } catch (error) {
      return reply.status(400).send({
        message: error instanceof Error ? error.message : "Installation could not be started."
      });
    }
  });

  app.get<{ Params: { sessionId: string } }>(
    "/tool-installs/:sessionId",
    async (request, reply) => {
      const session = installs.getSession(request.params.sessionId);
      if (!session) {
        return reply.status(404).send({ message: "Install session not found." });
      }
      return session;
    }
  );

  app.get<{ Params: { sessionId: string } }>(
    "/tool-installs/:sessionId/stream",
    async (request, reply) => {
      reply.raw.writeHead(200, {
        "Content-Type": "text/event-stream",
        Connection: "keep-alive",
        "Cache-Control": "no-cache"
      });

      const send = (data: unknown) => {
        reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
      };

      const session = installs.getSession(request.params.sessionId);
      if (session) {
        send({
          type: "install-status",
          payload: {
            status: session.status,
            toolId: session.toolId,
            exitCode: session.exitCode
          }
        });
      }

      const unsubscribe = installs.subscribe(request.params.sessionId, (event) => send(event));
      request.raw.on("close", () => unsubscribe());
    }
  );
}
