import { and, eq } from "drizzle-orm";
import { gameConfig } from "../config/game.js";
import { db } from "../db/client.js";
import { players, sidebarDailyStates, type SidebarDailyStateRow } from "../db/schema.js";
import { AppError } from "../lib/errors.js";

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1_000;
const DAY_MS = 24 * 60 * 60 * 1_000;

export type SidebarButtonState = "enter" | "get" | "no";

export interface SidebarState {
  date: string;
  state: SidebarButtonState;
  entered: boolean;
  claimed: boolean;
  rewardCoins: number;
}

export interface SidebarClaimResult extends SidebarState {
  duplicate: boolean;
  coins: number;
}

/** Daily rewards use China Standard Time regardless of the server container timezone. */
export function sidebarDateKey(now: Date): string {
  return new Date(now.getTime() + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
}

export function sidebarButtonState(enteredAt: Date | null, claimedAt: Date | null): SidebarButtonState {
  if (claimedAt) return "no";
  if (enteredAt) return "get";
  return "enter";
}

function stateFromRow(row: SidebarDailyStateRow | undefined, date: string): SidebarState {
  return {
    date,
    state: sidebarButtonState(row?.enteredAt ?? null, row?.claimedAt ?? null),
    entered: Boolean(row?.enteredAt),
    claimed: Boolean(row?.claimedAt),
    rewardCoins: row?.rewardCoins ?? gameConfig.rules.sidebar.dailyRewardCoins,
  };
}

export async function getSidebarState(playerId: bigint, now = new Date()): Promise<SidebarState> {
  const date = sidebarDateKey(now);
  const [row] = await db
    .select()
    .from(sidebarDailyStates)
    .where(and(eq(sidebarDailyStates.playerId, playerId), eq(sidebarDailyStates.claimDate, date)))
    .limit(1);
  return stateFromRow(row, date);
}

export async function markSidebarEntered(playerId: bigint, now = new Date()): Promise<SidebarState> {
  const date = sidebarDateKey(now);
  return db.transaction(async (tx) => {
    const [player] = await tx.select({ id: players.id }).from(players).where(eq(players.id, playerId)).for("update").limit(1);
    if (!player) throw new AppError(401, "PLAYER_NOT_FOUND", "玩家数据已不存在，请重新登录");
    const [row] = await tx
      .select()
      .from(sidebarDailyStates)
      .where(and(eq(sidebarDailyStates.playerId, playerId), eq(sidebarDailyStates.claimDate, date)))
      .for("update")
      .limit(1);
    if (!row) {
      const created: SidebarDailyStateRow = {
        playerId,
        claimDate: date,
        enteredAt: now,
        claimedAt: null,
        rewardCoins: gameConfig.rules.sidebar.dailyRewardCoins,
      };
      await tx.insert(sidebarDailyStates).values(created);
      return stateFromRow(created, date);
    }
    if (!row.enteredAt) {
      await tx
        .update(sidebarDailyStates)
        .set({ enteredAt: now })
        .where(and(eq(sidebarDailyStates.playerId, playerId), eq(sidebarDailyStates.claimDate, date)));
      row.enteredAt = now;
    }
    return stateFromRow(row, date);
  });
}

export async function claimSidebarReward(playerId: bigint, now = new Date()): Promise<SidebarClaimResult> {
  const date = sidebarDateKey(now);
  return db.transaction(async (tx) => {
    const [player] = await tx.select().from(players).where(eq(players.id, playerId)).for("update").limit(1);
    if (!player) throw new AppError(401, "PLAYER_NOT_FOUND", "玩家数据已不存在，请重新登录");
    const [row] = await tx
      .select()
      .from(sidebarDailyStates)
      .where(and(eq(sidebarDailyStates.playerId, playerId), eq(sidebarDailyStates.claimDate, date)))
      .for("update")
      .limit(1);
    if (!row?.enteredAt) throw new AppError(409, "SIDEBAR_ENTRY_REQUIRED", "请先从游戏进入抖音侧边栏");
    if (row.claimedAt) {
      return {
        ...stateFromRow(row, date),
        duplicate: true,
        coins: Number(player.coins),
      };
    }

    const rewardCoins = gameConfig.rules.sidebar.dailyRewardCoins;
    const coins = Number(player.coins) + rewardCoins;
    const claimedAt = now;
    await tx.update(players).set({ coins }).where(eq(players.id, playerId));
    await tx
      .update(sidebarDailyStates)
      .set({ claimedAt, rewardCoins })
      .where(and(eq(sidebarDailyStates.playerId, playerId), eq(sidebarDailyStates.claimDate, date)));
    row.claimedAt = claimedAt;
    row.rewardCoins = rewardCoins;
    return {
      ...stateFromRow(row, date),
      duplicate: false,
      coins,
    };
  });
}
