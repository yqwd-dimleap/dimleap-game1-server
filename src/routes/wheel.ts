import { Type, type Static } from "@sinclair/typebox";
import type { FastifyInstance } from "fastify";
import { requirePlayerId } from "../lib/auth.js";
import { drawWheel, getWheelState } from "../services/wheel.js";

const DrawBody = Type.Object({
  mode: Type.Union([Type.Literal("paid"), Type.Literal("free")]),
  requestId: Type.String({ minLength: 8, maxLength: 64, pattern: "^[A-Za-z0-9._:-]+$" }),
});

export async function registerWheelRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/wheel/state",
    { schema: { tags: ["wheel"], summary: "Today's wheel group, pity progress and rewarded-ad free draw eligibility" } },
    async (request) => ({ data: await getWheelState(await requirePlayerId(request)) }),
  );

  app.post<{ Body: Static<typeof DrawBody> }>(
    "/wheel/draw",
    {
      schema: { body: DrawBody, tags: ["wheel"], summary: "Draw a configured wheel reward atomically" },
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
    },
    async (request) => {
      const playerId = await requirePlayerId(request);
      return { data: await drawWheel(playerId, request.body.mode, request.body.requestId) };
    },
  );
}
