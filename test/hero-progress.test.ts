import { describe, expect, it } from "vitest";
import { gameConfig } from "../src/config/game.js";
import { applyFragmentGrant } from "../src/services/heroProgress.js";

describe("hero fragment progression", () => {
  it("unlocks a locked hero when the grant reaches the configured cost", () => {
    expect(applyFragmentGrant({ level: 1, shards: 0, unlocked: false }, 2, 2))
      .toEqual({ level: 1, shards: 0, unlocked: true });
  });

  it("keeps excess fragments after consuming the unlock cost", () => {
    expect(applyFragmentGrant({ level: 1, shards: 1, unlocked: false }, 2, 3))
      .toEqual({ level: 1, shards: 2, unlocked: true });
  });

  it("keeps the hero locked below the fragment threshold", () => {
    expect(applyFragmentGrant({ level: 1, shards: 0, unlocked: false }, 2, 1))
      .toEqual({ level: 1, shards: 1, unlocked: false });
  });

  it("adds fragments without consuming another unlock cost after unlocking", () => {
    expect(applyFragmentGrant({ level: 1, shards: 0, unlocked: true }, 2, 2))
      .toEqual({ level: 1, shards: 2, unlocked: true });
  });

  it("requires two fragments for every initially locked hero", () => {
    for (const hero of Object.values(gameConfig.heroes)) {
      if (hero.initially_unlocked === 0) expect(hero.unlock_fragments).toBe(2);
    }
  });
});
