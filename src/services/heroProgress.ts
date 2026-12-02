import { and, eq } from "drizzle-orm";
import { gameConfig } from "../config/game.js";
import { db } from "../db/client.js";
import { heroProgress } from "../db/schema.js";
import { AppError } from "../lib/errors.js";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface FragmentGrant {
  level: number;
  shards: number;
  unlocked: boolean;
}

export function applyFragmentGrant(
  current: FragmentGrant,
  unlockFragments: number,
  amount: number,
): FragmentGrant {
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new Error("fragment amount must be a non-negative integer");
  }
  if (!Number.isSafeInteger(unlockFragments) || unlockFragments < 0) {
    throw new Error("unlock fragment cost must be a non-negative integer");
  }
  if (current.unlocked) return { level: current.level, shards: current.shards + amount, unlocked: true };
  const shards = current.shards + amount;
  if (unlockFragments === 0 || shards >= unlockFragments) {
    return { level: current.level, shards: shards - unlockFragments, unlocked: true };
  }
  return { level: current.level, shards, unlocked: false };
}

/** Grant fragments and consume the unlock cost atomically when this grant completes the unlock. */
export async function grantHeroShards(
  tx: Transaction,
  playerId: bigint,
  heroKey: string,
  amount: number,
): Promise<FragmentGrant> {
  const heroConfig = gameConfig.heroByKey(heroKey);
  if (!heroConfig) throw new AppError(400, "UNKNOWN_HERO", "未知英雄");
  const [progress] = await tx
    .select()
    .from(heroProgress)
    .where(and(eq(heroProgress.playerId, playerId), eq(heroProgress.heroKey, heroKey)))
    .for("update")
    .limit(1);
  if (!progress) throw new AppError(500, "HERO_PROGRESS_MISSING", "英雄进度缺失");
  const next = applyFragmentGrant(progress, heroConfig.unlock_fragments, amount);
  if (next.shards !== progress.shards || next.unlocked !== progress.unlocked) {
    await tx
      .update(heroProgress)
      .set({ shards: next.shards, unlocked: next.unlocked })
      .where(and(eq(heroProgress.playerId, playerId), eq(heroProgress.heroKey, heroKey)));
  }
  return next;
}
