import type { BotMethod, MethodContext, MethodResult } from "../method.js";

const DICE_RE = /^([1-9]\d*)D([1-9]\d*)$/i;

// Override the bot's icon and name for dice replies.
const DICE_ICON_EMOJI = ":456sai:";
const DICE_USERNAME = "45組";

export const diceMethod: BotMethod = {
  id: "dice",
  category: "tool",
  label: "TRPGダイス",
  usage: [{ command: "2D6", description: "M 面ダイスを N 個振る(NDM)" }],
  match(text: string): boolean {
    return DICE_RE.test(text.trim());
  },
  async execute(text: string, _ctx: MethodContext): Promise<MethodResult> {
    const match = text.trim().match(DICE_RE);
    if (!match) return { text: "不正な入力です。" };
    const n = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    const rolls: number[] = [];
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const r = Math.floor(Math.random() * m) + 1;
      rolls.push(r);
      sum += r;
    }
    return { text: `${rolls.join(",")} \nsum: ${sum}`, username: DICE_USERNAME, iconEmoji: DICE_ICON_EMOJI };
  },
};
