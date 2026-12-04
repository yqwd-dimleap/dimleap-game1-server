import { describe, expect, it } from "vitest";
import { gameConfig } from "../src/config/game.js";
import {
  nextWheelPityLeft,
  pickDailyWheelGroupIds,
  pickWheelGroupAfterFirstPrize,
  pickWheelReward,
  wheelDateKey,
} from "../src/services/wheel.js";

describe("daily wheel policy", () => {
  const group = gameConfig.wheelGroup(1)!;

  it("rolls the configured group at midnight in China Standard Time", () => {
    expect(wheelDateKey(new Date("2026-12-01T15:59:59.999Z"))).toBe("2026-12-01");
    expect(wheelDateKey(new Date("2026-12-01T16:00:00.000Z"))).toBe("2026-12-02");
  });

  it("selects one stable daily group from the configured ids", () => {
    const ids = Object.keys(gameConfig.wheelGroups).map(Number).sort((a, b) => a - b);
    expect(pickDailyWheelGroupIds(ids, () => 0)).toBe(1);
    expect(pickDailyWheelGroupIds(ids, () => 0.999999)).toBe(10);
  });

  it("refreshes to a different group after a first prize", () => {
    const ids = Object.keys(gameConfig.wheelGroups).map(Number).sort((a, b) => a - b);
    expect(pickWheelGroupAfterFirstPrize(ids, 1, () => 0)).toBe(2);
    expect(pickWheelGroupAfterFirstPrize(ids, 5, () => 0.999999)).toBe(10);
  });

  it("uses table weights for regular draws", () => {
    expect(pickWheelReward(group, 5, () => 0).wheelItemId).toBe(1);
    expect(pickWheelReward(group, 5, () => 0.999999).wheelItemId).toBe(8);
  });

  it("forces the configured first prize on the fifth draw and resets pity", () => {
    const first = pickWheelReward(group, 1, () => 0);
    expect(first.prizeTier).toBe(1);
    expect(first.pityGuarantee).toBe(1);
    expect(nextWheelPityLeft(1, first, 5)).toBe(5);
  });

  it("decrements pity for regular prizes and resets on a natural first prize", () => {
    const regular = group.slots.find((row) => row.prizeTier !== 1)!;
    const first = group.slots.find((row) => row.prizeTier === 1)!;
    expect(nextWheelPityLeft(4, regular, 5)).toBe(3);
    expect(nextWheelPityLeft(2, first, 5)).toBe(5);
  });

  it("publishes ten complete eight-slot groups", () => {
    expect(Object.keys(gameConfig.wheelGroups)).toHaveLength(10);
    for (const wheelGroup of Object.values(gameConfig.wheelGroups)) {
      expect(wheelGroup.slots).toHaveLength(8);
      expect(wheelGroup.slots.map((row) => row.slot)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      expect(wheelGroup.slots.filter((row) => row.pityGuarantee === 1)).toHaveLength(1);
    }
    expect(gameConfig.rules.wheel).toEqual({ paidCostCoins: 200, pityLimit: 5 });
  });
});
