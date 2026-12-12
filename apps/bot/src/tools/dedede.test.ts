import { describe, it, expect } from "vitest";
import { dededeMethod } from "./dedede.js";

describe("dededeMethod", () => {
  it("matches デデデN連", () => {
    expect(dededeMethod.match("デデデ5連")).toBe(true);
    expect(dededeMethod.match("デデデ20連 ssr確定 デ")).toBe(true);
    expect(dededeMethod.match("デデデ0連")).toBe(false);
    expect(dededeMethod.match("デデデ連")).toBe(false);
  });

  it("executes and returns N lines for N<=20", async () => {
    const result = await dededeMethod.execute("デデデ3連", {} as never);
    expect(result?.text).toBeDefined();
    const lines = result!.text.split("\n");
    expect(lines.length).toBe(3);
  });

  it("returns summary for N>20", async () => {
    const result = await dededeMethod.execute("デデデ25連", {} as never);
    expect(result?.text).toMatch(/x \d+\/25/);
  });

  it("guarantees one win with ssr確定", async () => {
    // With ssr確定, at least one line should be the win text.
    const result = await dededeMethod.execute("デデデ10連 ssr確定 デ", {} as never);
    const lines = result!.text.split("\n");
    expect(lines.some((l) => l.includes("デデデ大王"))).toBe(true);
  });
});
