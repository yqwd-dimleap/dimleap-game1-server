import { randomInt } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { gameConfig, type WheelRewardGroup, type WheelRewardRow } from "../config/game.js";
import { db } from "../db/client.js";
import {
  heroProgress,
  players,
  wheelDailyStates,
  wheelDraws,
  wheelPlayerStates,
} from "../db/schema.js";
import { AppError } from "../lib/errors.js";
import { parseJson } from "../lib/json.js";

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1_000;
const DAY_MS = 24 * 60 * 60 * 1_000;

export type WheelDrawMode = "paid" | "free";

export interface WheelState {
  date: string;
  groupId: number;
  groupName: string;
  leftTimes: number;
  freeAvailable: boolean;
  nextResetAt: string;
}

export interface WheelDrawResult extends WheelState {
  requestId: string;
  duplicate: boolean;
  mode: WheelDrawMode;
  cost: number;
  coins: number;
  reward: {
    wheelItemId: number;
    slot: number;
    itemId: number;
    itemName: string;
    itemNum: number;
    tier: number;
    tierName: string;
  };
  hero: {
    key: string;
    level: number;
    shards: number;
    unlocked: boolean;
  } | null;
}

function groupIds(): readonly number[] {
  return Object.keys(gameConfig.wheelGroups).map(Number).sort((a, b) => a - b);
}

export function wheelDateKey(now: Date): string {
  return new Date(now.getTime() + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
}

export function wheelNextResetAt(now: Date): string {
  const date = wheelDateKey(now);
  return new Date(Date.parse(`${date}T00:00:00+08:00`) + DAY_MS).toISOString();
}

export function pickDailyWheelGroupIds(ids: readonly number[], random: () => number): number {
  if (!ids.length) throw new Error("wheel groups are empty");
  const value = Math.max(0, Math.min(0.999999999999, random()));
  return ids[Math.floor(value * ids.length)]!;
}

function firstPrize(group: WheelRewardGroup): WheelRewardRow {
  const row = group.slots.find((entry) => entry.prizeTier === 1 && entry.pityGuarantee === 1);
  if (!row) throw new Error(`wheel group ${group.id}: missing pity prize`);
  return row;
}

export function pickWheelReward(group: WheelRewardGroup, pityLeft: number, random: () => number): WheelRewardRow {
  if (pityLeft <= 1) return firstPrize(group);
  let roll = Math.max(0, Math.min(0.999999999999, random())) * group.totalWeight;
  for (const row of group.slots) {
    roll -= row.weight;
    if (roll < 0) return row;
  }
  return group.slots[group.slots.length - 1]!;
}

export function nextWheelPityLeft(current: number, reward: WheelRewardRow, pityLimit: number): number {
  if (reward.prizeTier === 1) return pityLimit;
  if (current <= 1) throw new Error("a non-first prize cannot consume the final pity draw");
  return current - 1;
}

function stateFrom(
  date: string,
  groupId: number,
  pityLeft: number,
  freeDrawAt: Date | null,
  now: Date,
): WheelState {
  const firstGroupId = groupIds()[0];
  const group = gameConfig.wheelGroup(groupId) ?? (firstGroupId ? gameConfig.wheelGroup(firstGroupId) : undefined);
  if (!group) throw new AppError(500, "WHEEL_CONFIG_MISSING", "转盘配置不可用");
  return {
    date,
    groupId: group.id,
    groupName: group.name,
    leftTimes: pityLeft,
    freeAvailable: !freeDrawAt,
    nextResetAt: wheelNextResetAt(now),
  };
}

async function ensureDailyState(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  playerId: bigint,
  date: string,
): Promise<{ date: string; groupId: number; freeDrawAt: Date | null }> {
  const [existing] = await tx
    .select()
    .from(wheelDailyStates)
    .where(and(eq(wheelDailyStates.playerId, playerId), eq(wheelDailyStates.drawDate, date)))
    .for("update")
    .limit(1);
  if (existing) {
    if (!gameConfig.wheelGroup(existing.wheelGroupId)) {
      const groupId = pickDailyWheelGroupIds(groupIds(), Math.random);
      await tx
        .update(wheelDailyStates)
        .set({ wheelGroupId: groupId })
        .where(and(eq(wheelDailyStates.playerId, playerId), eq(wheelDailyStates.drawDate, date)));
      existing.wheelGroupId = groupId;
    }
    return { date, groupId: existing.wheelGroupId, freeDrawAt: existing.freeDrawAt };
  }
  const groupId = pickDailyWheelGroupIds(groupIds(), () => randomInt(0, 1_000_000) / 1_000_000);
  await tx.insert(wheelDailyStates).values({
    playerId,
    drawDate: date,
    wheelGroupId: groupId,
    freeDrawAt: null,
  });
  return { date, groupId, freeDrawAt: null };
}

async function ensurePlayerState(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  playerId: bigint,
): Promise<number> {
  const pityLimit = gameConfig.rules.wheel.pityLimit;
  const [existing] = await tx
    .select()
    .from(wheelPlayerStates)
    .where(eq(wheelPlayerStates.playerId, playerId))
    .for("update")
    .limit(1);
  if (existing) {
    const bounded = Math.max(1, Math.min(pityLimit, existing.pityLeft));
    if (bounded !== existing.pityLeft) {
      await tx.update(wheelPlayerStates).set({ pityLeft: bounded }).where(eq(wheelPlayerStates.playerId, playerId));
    }
    return bounded;
  }
  await tx.insert(wheelPlayerStates).values({ playerId, pityLeft: pityLimit });
  return pityLimit;
}

export async function getWheelState(playerId: bigint, now = new Date()): Promise<WheelState> {
  const date = wheelDateKey(now);
  return db.transaction(async (tx) => {
    const [player] = await tx.select({ id: players.id }).from(players).where(eq(players.id, playerId)).for("update").limit(1);
    if (!player) throw new AppError(401, "PLAYER_NOT_FOUND", "玩家数据已不存在，请重新登录");
    const daily = await ensureDailyState(tx, playerId, date);
    const pityLeft = await ensurePlayerState(tx, playerId);
    return stateFrom(daily.date, daily.groupId, pityLeft, daily.freeDrawAt, now);
  });
}

export async function drawWheel(
  playerId: bigint,
  mode: WheelDrawMode,
  requestId: string,
  now = new Date(),
): Promise<WheelDrawResult> {
  const date = wheelDateKey(now);
  return db.transaction(async (tx) => {
    const [player] = await tx.select().from(players).where(eq(players.id, playerId)).for("update").limit(1);
    if (!player) throw new AppError(401, "PLAYER_NOT_FOUND", "玩家数据已不存在，请重新登录");

    const [previous] = await tx
      .select()
      .from(wheelDraws)
      .where(and(eq(wheelDraws.playerId, playerId), eq(wheelDraws.requestId, requestId)))
      .limit(1);
    if (previous) {
      if (previous.mode !== mode) throw new AppError(409, "WHEEL_REQUEST_CONFLICT", "抽奖请求编号已被其他模式使用");
      return { ...parseJson<WheelDrawResult>(previous.resultJson, {} as WheelDrawResult), duplicate: true };
    }

    const daily = await ensureDailyState(tx, playerId, date);
    const pityLeft = await ensurePlayerState(tx, playerId);
    const cost = mode === "paid" ? gameConfig.rules.wheel.paidCostCoins : 0;
    if (mode === "paid" && Number(player.coins) < cost)
      throw new AppError(409, "WHEEL_COINS_INSUFFICIENT", `金币不足，需要 ${cost} 金币`);
    if (mode === "free" && daily.freeDrawAt)
      throw new AppError(409, "WHEEL_FREE_DRAW_USED", "今日免费抽奖次数已使用");

    const group = gameConfig.wheelGroup(daily.groupId);
    if (!group) throw new AppError(500, "WHEEL_GROUP_MISSING", "今日转盘配置不存在");
    const reward = pickWheelReward(group, pityLeft, Math.random);
    const pityAfter = nextWheelPityLeft(pityLeft, reward, gameConfig.rules.wheel.pityLimit);

    let coins = Number(player.coins) - cost;
    let heroResult: WheelDrawResult["hero"] = null;
    const item = gameConfig.items[reward.itemId];
    if (!item) throw new AppError(500, "WHEEL_ITEM_MISSING", "抽奖物品配置不存在");
    if (item.item_type === "currency") {
      if (reward.itemId !== 1) throw new AppError(500, "WHEEL_CURRENCY_UNSUPPORTED", "不支持的转盘货币奖励");
      coins += reward.itemNum;
    } else {
      const hero = gameConfig.heroByFragmentItemId[reward.itemId];
      if (!hero) throw new AppError(500, "WHEEL_HERO_MISSING", "转盘碎片没有对应英雄");
      const [progress] = await tx
        .select()
        .from(heroProgress)
        .where(and(eq(heroProgress.playerId, playerId), eq(heroProgress.heroKey, hero.key)))
        .for("update")
        .limit(1);
      if (!progress) throw new AppError(500, "WHEEL_HERO_PROGRESS_MISSING", "玩家英雄进度不存在");
      const shards = progress.shards + reward.itemNum;
      await tx
        .update(heroProgress)
        .set({ shards })
        .where(and(eq(heroProgress.playerId, playerId), eq(heroProgress.heroKey, hero.key)));
      heroResult = { key: hero.key, level: progress.level, shards, unlocked: Boolean(progress.unlocked) };
    }
    if (!Number.isSafeInteger(coins) || coins < 0) throw new AppError(500, "WHEEL_BALANCE_INVALID", "玩家金币余额异常");

    const result: WheelDrawResult = {
      ...stateFrom(daily.date, group.id, pityAfter, mode === "free" ? now : daily.freeDrawAt, now),
      requestId,
      duplicate: false,
      mode,
      cost,
      coins,
      reward: {
        wheelItemId: reward.wheelItemId,
        slot: reward.slot,
        itemId: reward.itemId,
        itemName: reward.itemName,
        itemNum: reward.itemNum,
        tier: reward.prizeTier,
        tierName: reward.tierName,
      },
      hero: heroResult,
    };

    await tx.update(players).set({ coins }).where(eq(players.id, playerId));
    await tx
      .update(wheelPlayerStates)
      .set({ pityLeft: pityAfter })
      .where(eq(wheelPlayerStates.playerId, playerId));
    if (mode === "free") {
      await tx
        .update(wheelDailyStates)
        .set({ freeDrawAt: now })
        .where(and(eq(wheelDailyStates.playerId, playerId), eq(wheelDailyStates.drawDate, date)));
    }
    await tx.insert(wheelDraws).values({
      playerId,
      requestId,
      drawDate: daily.date,
      wheelGroupId: group.id,
      wheelItemId: reward.wheelItemId,
      slot: reward.slot,
      mode,
      cost,
      coinsAfter: coins,
      pityLeftAfter: pityAfter,
      resultJson: result as unknown as Record<string, unknown>,
    });
    return result;
  });
}
