import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GameConfig } from "../src/config/game.js";

describe("GameConfig", () => {
  const config = new GameConfig();

  it("maps total-star boundaries to the expected AI difficulty independently of rank", () => {
    expect(config.rankForStars(0).id).toBe(1);
    expect(config.rankForStars(2).id).toBe(1);
    expect(config.rankForStars(3).id).toBe(2);
    expect(config.rankForStars(8).id).toBe(3);
    expect(config.difficultyForStars(2).difficultyId).toBe(1);
    expect(config.difficultyForStars(3).difficultyId).toBe(2);
    expect(config.difficultyForStars(7).difficultyId).toBe(4);
    expect(config.difficultyForStars(8).difficultyId).toBe(5);
    expect(config.difficultyForStars(9).difficultyId).toBe(5);
    expect(config.difficultyForStars(10).difficultyId).toBe(6);
    expect(config.difficultyForStars(159).difficultyId).toBe(59);
    expect(config.difficultyForStars(999).difficultyId).toBe(61);
    expect(config.difficultyForStars(1000).difficultyId).toBe(61);
    expect(config.difficultyForStars(0).enemyHeroLevel).toBe(1);
    expect(config.difficultyForStars(0).actionPoint).toBe(8);
    expect(config.difficultyForStars(999).actionPoint).toBe(12);
    expect(config.difficultyForStars(0).aiActionPoint).toBe(3);
    expect(config.difficultyForStars(999).aiActionPoint).toBe(18);
    expect(config.difficultyForStars(0).heroPool).toEqual([1, 2, 3, 4]);
    expect(config.difficultyForStars(999).enemyHeroLevel).toBe(30);
    expect(config.difficultyForStars(999).zoneBase).toBeCloseTo(9);
    expect(config.difficultyForStars(999).zoneBonusPoints).toBeCloseTo(7);
    expect(config.difficultyForStars(999).contestZoneBonus).toBe(7);
  });

  it("has valid references for every rank and enemy level", () => {
    for (const rank of config.ranks) {
      expect(config.difficulties[rank.ai_difficulty_id]).toBeDefined();
    }
    for (const difficulty of Object.values(config.difficulties)) {
      expect(config.levels[difficulty.enemy_hero_level]).toBeDefined();
      expect(Number.isSafeInteger(difficulty.action_point)).toBe(true);
      expect(difficulty.action_point).toBeGreaterThanOrEqual(0);
      expect(Number.isSafeInteger(difficulty.ai_action_point)).toBe(true);
      expect(difficulty.ai_action_point).toBeGreaterThanOrEqual(0);
      expect(difficulty.hero_pool.length).toBeGreaterThan(0);
      for (const heroId of difficulty.hero_pool) expect(config.heroById[heroId]).toBeDefined();
    }
  });

  it("accepts action points above the previous hard-coded limits", () => {
    const directory = mkdtempSync(join(tmpdir(), "runestone-config-"));
    try {
      cpSync("config", directory, { recursive: true });
      const file = join(directory, "game", "ai_difficulty_config.json");
      const table = JSON.parse(readFileSync(file, "utf8")) as Record<string, { action_point: number; ai_action_point: number }>;
      table["1"]!.action_point = 25;
      table["1"]!.ai_action_point = 40;
      writeFileSync(file, JSON.stringify(table));

      const expanded = new GameConfig(directory);
      expect(expanded.difficultyForStars(0).actionPoint).toBe(25);
      expect(expanded.difficultyForStars(0).aiActionPoint).toBe(40);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("uses the current configured starter unlocks", () => {
    const ordered = Object.values(config.heroes).sort((a, b) => a.tableId - b.tableId);
    const unlocked = ordered.filter((hero) => hero.initially_unlocked === 1).map((hero) => hero.key);
    expect(unlocked).toEqual(["swordsman", "archer", "cavalry", "shield", "huopaoche", "gongnuche"]);
  });

  it("uses the confirmed battle rewards", () => {
    expect(config.rules.battle.win).toEqual({ coins: 200, stars: 1, merit: 10 });
    expect(config.rules.battle.loss).toEqual({ coins: 100, stars: -1, merit: 0 });
  });

  it("uses the confirmed daily sidebar reward", () => {
    expect(config.rules.sidebar.dailyRewardCoins).toBe(200);
  });

  it("loads ten wheel groups with one guaranteed first prize each", () => {
    expect(Object.keys(config.wheelGroups)).toHaveLength(10);
    for (const group of Object.values(config.wheelGroups)) {
      expect(group.slots).toHaveLength(8);
      expect(group.slots.filter((row) => row.pityGuarantee === 1)).toHaveLength(1);
    }
  });
});
