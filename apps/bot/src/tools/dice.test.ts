import { describe, it, expect } from "vitest";
import { diceMethod } from "./dice.js";

describe("diceMethod", () => {
  it("matches NdM", () => {
    expect(diceMethod.match("3d6")).toBe(true);
    expect(diceMethod.match(" 1d20 ")).toBe(true);
    expect(diceMethod.match("0d6")).toBe(false);
    expect(diceMethod.match("3d0")).toBe(false);
    expect(diceMethod.match("3D")).toBe(false);
  });

  it("returns rolls and sum", async () => {
    const result = await diceMethod.execute("2d6", {} as never);
    expect(result?.text).toMatch(/^\d+,\d+ \nsum: \d+$/);
  });

  it("returns error for invalid input", async () => {
    const result = await diceMethod.execute("0d6", {} as never);
    expect(result?.text).toBe("不正な入力です。");
  });
});
