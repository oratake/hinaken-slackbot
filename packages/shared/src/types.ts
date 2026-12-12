export interface AllowedChannel {
  channel_id: string;
  channel_name: string;
  enabled: boolean;
}

export interface BotMethod {
  method_id: string;
  enabled: boolean;
}

export interface AppSettings {
  key: string;
  value: string;
}

export interface ProcessedEvent {
  event_id: string;
  processed_at: string;
}

export interface ChannelWithStatus extends AllowedChannel {
  is_registered: true;
}

export type MethodId = "dedede" | "dice" | "radix" | "chohan" | "chinchiro" | "blackjack" | "repay" | "help";

export const METHOD_IDS: MethodId[] = ["dedede", "dice", "radix", "chohan", "chinchiro", "blackjack", "repay", "help"];

export const METHOD_LABELS: Record<MethodId, string> = {
  dedede: "デデデN連ガチャ",
  dice: "TRPGダイス",
  radix: "進数変換",
  chohan: "丁半博打",
  chinchiro: "チンチロリン",
  blackjack: "ブラックジャック",
  repay: "返済",
  help: "ヘルプ",
};
