/**
 * 開発用デモデータの定義(`pnpm db:seed` が使う)。
 *
 * デモ行はスキーマに目印の列を持たず、ID の接頭辞で見分ける。
 * 実在の Slack ID は U / W + 英数字なので、`UDEMO` で始まる ID とは重ならない。
 */

/** デモユーザーの user_id の接頭辞。 */
export const DEMO_USER_PREFIX = "UDEMO";
/** デモの勝負を記録するチャンネル ID の接頭辞。 */
export const DEMO_CHANNEL_PREFIX = "CDEMO";

/** デモユーザーの遊び方。 */
export interface DemoUser {
  id: string;
  /** 開発環境の管理画面でだけ表示する仮の名前。 */
  name: string;
  /** 1 日に遊ぶ回数の目安。 */
  playsPerDay: number;
  /** チンチロを選ぶ確率(残りは丁半)。 */
  chinchiroRate: number;
  /** 軍資金に対する賭け金の割合の目安(1 なら毎回ほぼ全賭け)。 */
  betRatio: number;
}

export const DEMO_USERS: readonly DemoUser[] = [
  { id: "UDEMO001", name: "デモ 賭場一郎", playsPerDay: 3, chinchiroRate: 0.7, betRatio: 0.9 },
  { id: "UDEMO002", name: "デモ 堅実花子", playsPerDay: 2.5, chinchiroRate: 0.95, betRatio: 0.3 },
  { id: "UDEMO003", name: "デモ 慎重次郎", playsPerDay: 1, chinchiroRate: 0.3, betRatio: 0.2 },
  { id: "UDEMO004", name: "デモ 普通三郎", playsPerDay: 1.5, chinchiroRate: 0.5, betRatio: 0.4 },
  { id: "UDEMO005", name: "デモ 石橋桃子", playsPerDay: 0.8, chinchiroRate: 0.2, betRatio: 0.15 },
  { id: "UDEMO006", name: "デモ 強気五郎", playsPerDay: 2, chinchiroRate: 0.4, betRatio: 0.6 },
  { id: "UDEMO007", name: "デモ 目無六子", playsPerDay: 1.2, chinchiroRate: 0.8, betRatio: 0.5 },
  { id: "UDEMO008", name: "デモ たまに七海", playsPerDay: 0.5, chinchiroRate: 0.5, betRatio: 0.25 },
];
