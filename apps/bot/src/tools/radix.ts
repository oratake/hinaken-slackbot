import type { BotMethod, MethodContext, MethodResult } from "../method.js";

const RADIX_RE = /^(0x[\dABCDEF]+|[1-9]\d*|0b[01]+)\sto\s(HEX|DEC|BIN)$/i;

function parseInput(input: string): number | null {
  const trimmed = input.trim();
  if (/^0x/i.test(trimmed)) {
    const hex = trimmed.slice(2);
    if (!/^[0-9A-Fa-f]+$/.test(hex)) return null;
    return parseInt(hex, 16);
  }
  if (/^0b/i.test(trimmed)) {
    const bin = trimmed.slice(2);
    if (!/^[01]+$/.test(bin)) return null;
    return parseInt(bin, 2);
  }
  if (/^[1-9]\d*$/.test(trimmed)) {
    return parseInt(trimmed, 10);
  }
  return null;
}

function toRadix(value: number, target: string): string {
  switch (target.toUpperCase()) {
    case "HEX":
      return `0x${value.toString(16).toUpperCase()}`;
    case "DEC":
      return value.toString(10);
    case "BIN":
      return `0b${value.toString(2).toUpperCase()}`;
    default:
      return "不正な入力です。";
  }
}

export const radixMethod: BotMethod = {
  id: "radix",
  category: "tool",
  label: "進数変換",
  usage: [{ command: "10 to HEX", description: "進数変換(HEX / DEC / BIN、入力は 0x・0b も可)" }],
  match(text: string): boolean {
    return RADIX_RE.test(text.trim());
  },
  async execute(text: string, _ctx: MethodContext): Promise<MethodResult> {
    const match = text.trim().match(RADIX_RE);
    if (!match) return { text: "不正な入力です。" };
    const value = parseInput(match[1]);
    if (value === null || Number.isNaN(value)) return { text: "不正な入力です。" };
    return { text: toRadix(value, match[2]) };
  },
};
