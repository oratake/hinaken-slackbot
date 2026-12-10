import type { BotMethod } from "./base.js";
import { chinchiroMethod } from "./chinchiro.js";
import { chohanMethod } from "./chohan.js";
import { dededeMethod } from "./dedede.js";
import { diceMethod } from "./dice.js";
import { helpMethod } from "./help.js";
import { radixMethod } from "./radix.js";

export const methods: BotMethod[] = [dededeMethod, diceMethod, radixMethod, chohanMethod, chinchiroMethod, helpMethod];

export * from "./base.js";
