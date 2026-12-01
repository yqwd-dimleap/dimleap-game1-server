import { describe, expect, it } from "vitest";
import { sidebarButtonState, sidebarDateKey } from "../src/services/sidebar.js";

describe("Douyin sidebar reward policy", () => {
  it("rolls the daily state at midnight in China Standard Time", () => {
    expect(sidebarDateKey(new Date("2026-12-01T15:59:59.999Z"))).toBe("2026-12-01");
    expect(sidebarDateKey(new Date("2026-12-01T16:00:00.000Z"))).toBe("2026-12-02");
  });

  it("maps the persisted enter and claim timestamps to the three button states", () => {
    expect(sidebarButtonState(null, null)).toBe("enter");
    expect(sidebarButtonState(new Date("2026-12-01T12:00:00Z"), null)).toBe("get");
    expect(sidebarButtonState(
      new Date("2026-12-01T12:00:00Z"),
      new Date("2026-12-01T12:01:00Z"),
    )).toBe("no");
  });
});
