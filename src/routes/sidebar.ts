import type { FastifyInstance, FastifyRequest } from "fastify";
import { env } from "../config/env.js";
import { requirePlayerAuth } from "../lib/auth.js";
import { forbidden } from "../lib/errors.js";
import { claimSidebarReward, getSidebarState, markSidebarEntered } from "../services/sidebar.js";

async function requireDouyinPlayer(request: FastifyRequest): Promise<bigint> {
  const auth = await requirePlayerAuth(request);
  const localWebTest = auth.provider === "dev" && !env.isProduction;
  if (auth.provider !== "tt" && !localWebTest) throw forbidden("侧边栏福利仅限抖音小游戏玩家或本地 Web 测试");
  return auth.playerId;
}

export async function registerSidebarRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/sidebar/state",
    { schema: { tags: ["sidebar"], summary: "Load today's Douyin sidebar reward state" } },
    async (request) => ({ data: await getSidebarState(await requireDouyinPlayer(request)) }),
  );

  app.post(
    "/sidebar/entered",
    { schema: { tags: ["sidebar"], summary: "Record a successful return from the Douyin sidebar" } },
    async (request) => ({ data: await markSidebarEntered(await requireDouyinPlayer(request)) }),
  );

  app.post(
    "/sidebar/reward/claim",
    { schema: { tags: ["sidebar"], summary: "Claim the once-per-day Douyin sidebar coin reward" } },
    async (request) => ({ data: await claimSidebarReward(await requireDouyinPlayer(request)) }),
  );
}
