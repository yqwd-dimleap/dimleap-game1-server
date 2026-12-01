import { describe, expect, it } from "vitest";
import { GameConfig } from "../src/config/game.js";

describe("GameConfig", () => {
  const config = new GameConfig();

  it("maps rank boundaries to the expected AI difficulty", () => {
    expect(config.rankForStars(0).id).toBe(1);
    expect(config.rankForStars(2).id).toBe(1);
    expect(config.rankForStars(3).id).toBe(2);
    expect(config.rankForStars(9).id).toBe(4);
    expect(config.difficultyForStars(0).enemyHeroLevel).toBe(1);
    expect(config.difficultyForStars(159).difficultyId).toBe(25);
    expect(config.difficultyForStars(0).actionPoint).toBe(6);
    expect(config.difficultyForStars(159).actionPoint).toBe(12);
    expect(config.difficultyForStars(0).heroPool).toEqual([1, 2, 3, 4, 5]);
    expect(config.difficultyForStars(159).enemyHeroLevel).toBe(30);
    expect(config.difficultyForStars(159).zoneBase).toBe(7.8);
    expect(config.difficultyForStars(159).zoneBonusPoints).toBe(5);
    expect(config.difficultyForStars(159).contestZoneBonus).toBe(7.7);
  });

  it("has valid references for every rank and enemy level", () => {
    for (const rank of config.ranks) {
      expect(config.difficulties[rank.ai_difficulty_id]).toBeDefined();
    }
    for (const difficulty of Object.values(config.difficulties)) {
      expect(config.levels[difficulty.enemy_hero_level]).toBeDefined();
      expect(difficulty.action_point).toBeGreaterThanOrEqual(6);
      expect(difficulty.action_point).toBeLessThanOrEqual(12);
      expect(difficulty.hero_pool.length).toBeGreaterThan(0);
      for (const heroId of difficulty.hero_pool) expect(config.heroById[heroId]).toBeDefined();
    }
  });

  it("uses the current configured starter unlocks", () => {
    const ordered = Object.values(config.heroes).sort((a, b) => a.tableId - b.tableId);
    const unlocked = ordered.filter((hero) => hero.initially_unlocked === 1).map((hero) => hero.key);
    expect(unlocked).toEqual(["swordsman", "archer", "cavalry", "shield"]);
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
