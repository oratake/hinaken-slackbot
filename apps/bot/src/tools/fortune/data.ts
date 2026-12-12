/** 占いの計算に使う固定データ。 */

export type Tone = "good" | "mid" | "bad";

export const OMIKUJI_RANKS: readonly { value: { rank: string; tone: Tone }; weight: number }[] = [
  { value: { rank: "大吉", tone: "good" }, weight: 10 },
  { value: { rank: "中吉", tone: "mid" }, weight: 20 },
  { value: { rank: "小吉", tone: "mid" }, weight: 25 },
  { value: { rank: "吉", tone: "mid" }, weight: 25 },
  { value: { rank: "末吉", tone: "mid" }, weight: 12 },
  { value: { rank: "凶", tone: "bad" }, weight: 8 },
];

export const LUCKY_ITEMS = [
  "付箋", "ホットのお茶", "温かい缶コーヒー", "のど飴", "ボールペン", "ハンドクリーム", "マフラー",
  "小銭入れ", "イヤホン", "卓上カレンダー", "チョコレート", "みかん", "エコバッグ", "目薬",
  "モバイルバッテリー", "マスキングテープ", "輪ゴム", "ポケットティッシュ", "折りたたみ傘", "手帳",
  "肉まん", "カイロ", "しおり", "クリップ", "白湯", "ガム", "腕時計", "メモ帳", "消しゴム", "絆創膏",
] as const;

export const LUCKY_COLORS = [
  "シルバー", "ネイビー", "ワインレッド", "からし色", "ミントグリーン", "ラベンダー", "ベージュ",
  "白", "黒", "オレンジ", "水色", "ピンク", "ゴールド", "カーキ", "グレー",
] as const;

export interface TarotCard {
  numeral: string;
  name: string;
  upright: string;
  reversed: string;
  /** 正位置で出たときの良し悪し(逆位置は基本的に一段悪くなる)。 */
  uprightTone: Tone;
}

export const TAROT_CARDS: readonly TarotCard[] = [
  { numeral: "0", name: "愚者", upright: "自由・新しい一歩", reversed: "無計画・軽はずみ", uprightTone: "good" },
  { numeral: "I", name: "魔術師", upright: "創造・物事の始まり", reversed: "空回り・準備不足", uprightTone: "good" },
  { numeral: "II", name: "女教皇", upright: "直感・冷静な判断", reversed: "神経質・思い込み", uprightTone: "good" },
  { numeral: "III", name: "女帝", upright: "豊かさ・満足", reversed: "甘やかし・浪費", uprightTone: "good" },
  { numeral: "IV", name: "皇帝", upright: "責任感・リーダーシップ", reversed: "独断・頑固", uprightTone: "good" },
  { numeral: "V", name: "教皇", upright: "信頼・良い助言", reversed: "形だけ・説教くさい", uprightTone: "good" },
  { numeral: "VI", name: "恋人", upright: "選択・調和", reversed: "優柔不断・誘惑", uprightTone: "good" },
  { numeral: "VII", name: "戦車", upright: "前進・勝利", reversed: "暴走・空回り", uprightTone: "good" },
  { numeral: "VIII", name: "力", upright: "忍耐・自制心", reversed: "気合い頼み・自信喪失", uprightTone: "good" },
  { numeral: "IX", name: "隠者", upright: "内省・一人の時間", reversed: "引きこもり・孤立", uprightTone: "mid" },
  { numeral: "X", name: "運命の輪", upright: "転機・チャンス", reversed: "タイミングのずれ", uprightTone: "good" },
  { numeral: "XI", name: "正義", upright: "公平・決断", reversed: "不公平・言い訳", uprightTone: "good" },
  { numeral: "XII", name: "吊るされた男", upright: "我慢・視点の転換", reversed: "無駄な我慢", uprightTone: "mid" },
  { numeral: "XIII", name: "死神", upright: "終わりと再出発", reversed: "未練・ずるずる", uprightTone: "mid" },
  { numeral: "XIV", name: "節制", upright: "バランス・調整", reversed: "やりすぎ・不摂生", uprightTone: "good" },
  { numeral: "XV", name: "悪魔", upright: "誘惑・執着", reversed: "誘惑からの解放", uprightTone: "bad" },
  { numeral: "XVI", name: "塔", upright: "突然の変化・崩壊", reversed: "崩れる前の予兆", uprightTone: "bad" },
  { numeral: "XVII", name: "星", upright: "希望・回復", reversed: "高望み・失望", uprightTone: "good" },
  { numeral: "XVIII", name: "月", upright: "不安・あいまいさ", reversed: "霧が晴れる", uprightTone: "bad" },
  { numeral: "XIX", name: "太陽", upright: "成功・元気", reversed: "空元気・油断", uprightTone: "good" },
  { numeral: "XX", name: "審判", upright: "復活・再挑戦", reversed: "後回し・やり残し", uprightTone: "good" },
  { numeral: "XXI", name: "世界", upright: "完成・達成", reversed: "詰めの甘さ", uprightTone: "good" },
];

/** 星座と、その星座が始まる日付(月, 日)。やぎ座は年をまたぐので最後に判定する。 */
export const ZODIAC_SIGNS: readonly { name: string; start: [number, number] }[] = [
  { name: "みずがめ座", start: [1, 20] },
  { name: "うお座", start: [2, 19] },
  { name: "おひつじ座", start: [3, 21] },
  { name: "おうし座", start: [4, 20] },
  { name: "ふたご座", start: [5, 21] },
  { name: "かに座", start: [6, 22] },
  { name: "しし座", start: [7, 23] },
  { name: "おとめ座", start: [8, 23] },
  { name: "てんびん座", start: [9, 23] },
  { name: "さそり座", start: [10, 24] },
  { name: "いて座", start: [11, 23] },
  { name: "やぎ座", start: [12, 22] },
];

export const NUMEROLOGY_MEANINGS: Record<number, string> = {
  1: "リーダー・始まり",
  2: "協調・サポート",
  3: "表現・楽しむ",
  4: "安定・コツコツ",
  5: "変化・自由",
  6: "思いやり・責任",
  7: "探究・一人の時間",
  8: "実行力・お金",
  9: "完成・手放す",
  11: "直感・ひらめき",
  22: "大きな計画・実現力",
  33: "奉仕・包容力",
};

export const NAME_TYPES: readonly { name: string; description: string }[] = [
  { name: "灯台タイプ", description: "みんなの目印になるが、自分の足元は暗い" },
  { name: "猫タイプ", description: "気まぐれで自分のペースを崩さない" },
  { name: "台風タイプ", description: "勢いで周りを巻き込んでいく" },
  { name: "電卓タイプ", description: "計算が早くて正確だが、気持ちの計算は苦手" },
  { name: "冷蔵庫タイプ", description: "頼られると中身を出すが、すぐ扉を閉める" },
  { name: "充電器タイプ", description: "人を元気にするが、自分の残量を忘れがち" },
  { name: "目覚まし時計タイプ", description: "最初はちゃんと鳴るが、スヌーズが多い" },
  { name: "ガチャタイプ", description: "当たり外れが激しい" },
  { name: "こたつタイプ", description: "居心地はいいが、一度入ると動かない" },
  { name: "付箋タイプ", description: "気配り上手だが、すぐ剥がれる" },
  { name: "花火タイプ", description: "一瞬すごいが、持続しない" },
  { name: "地図アプリタイプ", description: "道案内は得意だが、自分はたまに迷子" },
];
