import { describe, it, expect } from "vitest";
import { radixMethod } from "./radix.js";

describe("radixMethod", () => {
  it("matches radix conversion commands", () => {
    expect(radixMethod.match("0xFF to HEX")).toBe(true);
    expect(radixMethod.match("255 to BIN")).toBe(true);
    expect(radixMethod.match("0b1010 to DEC")).toBe(true);
    expect(radixMethod.match("10 to HEX")).toBe(true);
    expect(radixMethod.match("0xFF to OCT")).toBe(false);
  });

  it("converts HEX to BIN", async () => {
    const result = await radixMethod.execute("0xFF to BIN", {} as never);
    expect(result?.text).toBe("0b11111111");
  });

  it("converts BIN to DEC", async () => {
    const result = await radixMethod.execute("0b1010 to DEC", {} as never);
    expect(result?.text).toBe("10");
  });

  it("converts DEC to HEX", async () => {
    const result = await radixMethod.execute("255 to HEX", {} as never);
    expect(result?.text).toBe("0xFF");
  });

  it("returns error for invalid input", async () => {
    const result = await radixMethod.execute("0xZZ to HEX", {} as never);
    expect(result?.text).toBe("不正な入力です。");
  });
});
