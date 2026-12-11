import type { BotMethod } from "./base.js";
import { chinchiroMethod } from "./chinchiro.js";
import { chohanMethod } from "./chohan.js";
import { dededeMethod } from "./dedede.js";
import { createFortuneMethod } from "./fortune/index.js";
import { createClaudeWriter } from "./fortune/writer.js";
import { config } from "../config.js";
import { diceMethod } from "./dice.js";
import { helpMethod } from "./help.js";
import { radixMethod } from "./radix.js";

const fortuneMethod = createFortuneMethod({
  writer: createClaudeWriter({ apiKey: config.anthropicApiKey, model: config.fortuneModel }),
});

export const methods: BotMethod[] = [
  dededeMethod,
  diceMethod,
  radixMethod,
  chohanMethod,
  chinchiroMethod,
  fortuneMethod,
  helpMethod,
];

export * from "./base.js";
