import type { BotMethod } from "./method.js";
import { blackjackMethod } from "./casino/games/blackjack/index.js";
import { chinchiroMethod } from "./casino/games/chinchiro.js";
import { chohanMethod } from "./casino/games/chohan.js";
import { dededeMethod } from "./tools/dedede.js";
import { diceMethod } from "./tools/dice.js";
import { createHelpMethod } from "./tools/help.js";
import { radixMethod } from "./tools/radix.js";
import { repayMethod } from "./casino/repay.js";

export const methods: BotMethod[] = [
  dededeMethod,
  diceMethod,
  radixMethod,
  chohanMethod,
  chinchiroMethod,
  blackjackMethod,
  repayMethod,
  createHelpMethod(() => methods),
];

export * from "./method.js";
