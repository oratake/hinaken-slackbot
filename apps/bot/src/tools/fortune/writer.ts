/** 占いの文章を Claude に書かせる部分。 */
import Anthropic from "@anthropic-ai/sdk";

export interface FortuneWriter {
  /** 文章を返す。書けなかったとき(エラー・回答拒否・空の応答)は null。 */
  write(system: string, user: string): Promise<string | null>;
}

export const DEFAULT_FORTUNE_MODEL = "claude-opus-5-5";

/** Slack のメンション(<!here> <!channel> <@U...> など)を無効化し、長さを抑える。 */
export function sanitizeOutput(text: string): string {
  return text
    .replace(/<([!@#])/g, "＜$1")
    .replace(/@(here|channel|everyone)\b/gi, "@​$1")
    .trim()
    .slice(0, 1500);
}

/**
 * Claude API を使う FortuneWriter を作る。API キーがなければ null(テンプレートだけで動く)。
 */
export function createClaudeWriter(options: { apiKey?: string; model?: string }): FortuneWriter | null {
  if (!options.apiKey) return null;
  // Slack で待たせすぎないよう、タイムアウトと再試行は控えめにする。
  const client = new Anthropic({ apiKey: options.apiKey, timeout: 60_000, maxRetries: 1 });
  const model = options.model || DEFAULT_FORTUNE_MODEL;

  return {
    async write(system: string, user: string): Promise<string | null> {
      try {
        const response = await client.beta.messages.create({
          model,
          max_tokens: 16000,
          system,
          messages: [{ role: "user", content: user }],
          // 短い文章を書くだけなので考える量は最小にする。
          output_config: { effort: "low" },
          // 安全判定で断られたときは、別のモデルで自動的にやり直す。
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
        });
        if (response.stop_reason === "refusal") {
          console.warn("fortune: Claude declined to write", response.stop_details);
          return null;
        }
        const text = response.content
          .map((block) => (block.type === "text" ? block.text : ""))
          .join("")
          .trim();
        return text ? sanitizeOutput(text) : null;
      } catch (err) {
        if (err instanceof Anthropic.RateLimitError) {
          console.warn("fortune: rate limited by Claude API");
        } else if (err instanceof Anthropic.APIError) {
          console.error(`fortune: Claude API error ${err.status}:`, err.message);
        } else {
          console.error("fortune: failed to call Claude API:", err);
        }
        return null;
      }
    },
  };
}
