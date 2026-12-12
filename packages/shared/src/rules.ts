/**
 * 賭場のルールの数値。bot の精算と、管理画面の公開ドキュメント(遊び方)の両方がここを参照し、
 * 説明と実装が食い違わないようにする。
 */

/** 初めて遊ぶときの軍資金。 */
export const INITIAL_BALANCE = 10;

/** 軍資金が $0 になったとき、帝愛ファイナンスが貸し付ける額。 */
export const GRANT_AMOUNT = 1;

/** 返済後も手元に残す軍資金($0 では賭けられないため)。 */
export const MIN_BALANCE_AFTER_REPAY = 1;

/** チンチロリンで、役が出るまで振れる回数。 */
export const CHINCHIRO_MAX_THROWS = 3;

/**
 * チンチロリンの役の倍率。勝った側の役(ピンゾロ・ゾロ目・シゴロ)と負けた側の役(ヒフミ)のうち、
 * 大きい方を賭け金に掛ける。どれにも当たらなければ 1 倍。
 */
export const CHINCHIRO_MULTIPLIERS = {
  pinzoro: 5,
  zorome: 3,
  shigoro: 2,
  hifumi: 2,
} as const;

/** ブラックジャックで使うデッキの数。 */
export const BLACKJACK_DECKS = 6;

/** スプリットで増やせるハンドの上限。 */
export const BLACKJACK_MAX_HANDS = 4;

/** ディーラーはこの点数に届くまで引く(ソフト 17 でも止まる)。 */
export const BLACKJACK_DEALER_STANDS_ON = 17;

/** 最初の 2 枚で 21(ナチュラル)のときの配当。賭け金に掛け、端数は切り捨て。 */
export const BLACKJACK_NATURAL_PAYOUT = 1.5;
