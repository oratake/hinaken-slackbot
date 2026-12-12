import type { MethodId } from "@slackbot/shared";
import type { BotMethod } from "./method.js";
import { blackjackMethod } from "./casino/games/blackjack/index.js";
import { chinchiroMethod } from "./casino/games/chinchiro.js";
import { chohanMethod } from "./casino/games/chohan.js";
import { dededeMethod } from "./tools/dedede.js";
import { diceMethod } from "./tools/dice.js";
import { createHelpMethod } from "./tools/help.js";
import { radixMethod } from "./tools/radix.js";
import { createFortuneMethod } from "./tools/fortune/index.js";
import { createClaudeWriter } from "./tools/fortune/writer.js";
import { config } from "./config.js";
import { repayMethod } from "./casino/repay.js";
import { walletMethod } from "./casino/wallet.js";

/** カタログの id ごとに実装を 1 つ。カタログにコマンドを足して登録を忘れると型エラーになる。並び順が照合の順。 */
const byId: Record<MethodId, BotMethod> = {
  dedede: dededeMethod,
  dice: diceMethod,
  radix: radixMethod,
  fortune: createFortuneMethod({
    writer: createClaudeWriter({ apiKey: config.anthropicApiKey, model: config.fortuneModel }),
  }),
  wallet: walletMethod,
  chohan: chohanMethod,
  chinchiro: chinchiroMethod,
  blackjack: blackjackMethod,
  repay: repayMethod,
  help: createHelpMethod(),
};

export const methods: BotMethod[] = Object.values(byId);
