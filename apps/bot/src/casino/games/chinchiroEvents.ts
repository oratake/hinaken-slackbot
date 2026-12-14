import { eq } from "drizzle-orm";
import { chinchiroState, chinchiroRewards, UserBalanceRepository, type DrizzleDB } from "@slackbot/db";
import type { Hand } from "./chinchiroDice.js";
import { fmt } from "../bank.js";

type Participant = { damage: number; peak: number };
type Raid = { hp: number; end: number; players: Record<string, Participant> };
type TimedEvent = { name: string; end: number; start: number; uses: Record<string, number>; extra: number };
export interface Room {
  games: number;
  raid?: Raid;
  festival?: TimedEvent;
  domain?: TimedEvent;
}
export function loadState<T>(db: DrizzleDB, key: string, fallback: T): T {
  const row = db.select().from(chinchiroState).where(eq(chinchiroState.key, key)).get();
  return row ? row.state as T : fallback;
}
export function saveState(db: DrizzleDB, key: string, state: object) {
  db.insert(chinchiroState).values({ key, state })
    .onConflictDoUpdate({ target: chinchiroState.key, set: { state } }).run();
}

const boxes = [
  { threshold: .50, name: "木箱", amount: 3 },
  { threshold: .80, name: "銀箱", amount: 12 },
  { threshold: .95, name: "金箱", amount: 35 },
  { threshold: .99, name: "虹箱", amount: 100 },
  { threshold: 1, name: "神箱", amount: 500 },
];

function distribute(db: DrizzleDB, raid: Raid, channel: string, last: string, date: string, random: () => number) {
  const balances = new UserBalanceRepository(db);
  const entries = Object.entries(raid.players);
  function winner(field: keyof Participant) {
    const max = Math.max(...entries.map(([, player]) => player[field]));
    const ties = entries.filter(([, player]) => player[field] === max);
    return ties[Math.floor(random() * ties.length)][0];
  }
  const total = winner("damage");
  const peak = winner("peak");
  const awards = [total, peak, last];
  const lines = [`🎉 賽の魔神 討伐成功！ 累計賞 <@${total}>・最大一撃賞 <@${peak}>・最後の一撃 <@${last}>`];
  for (const [user, player] of entries) {
    const count = 1 + awards.filter(id => id === user).length;
    const rewards = Array.from({length: count}, () => {
      const roll = random();
      return boxes.find(box => roll < box.threshold)!;
    });
    const amount = rewards.reduce((sum, box) => sum + box.amount, 0);
    const names = rewards.map(box => box.name).join(" ");
    const balance = balances.get(user) + amount;
    // JST 日付とユーザーの一意制約でチャンネルをまたいだ二重配布も防ぐ。
    const paid = db.insert(chinchiroRewards).values({
      user_id: user, date, channel_id: channel, boxes: names, amount, balance_after: balance,
    }).onConflictDoNothing().run().changes;
    if (paid) balances.set(user, balance);
    lines.push(`<@${user}> ${player.damage}ダメージ ・ ${paid ? names + " +" + fmt(amount) : "本日受取済み"}`);
  }
  return lines;
}

export function playRaid(db: DrizzleDB, room: Room, channel: string, user: string, date: string,
  now: number, damage: number, jackpot: boolean, random: () => number) {
  const messages: string[] = [];
  if (room.raid && now >= room.raid.end) {
    messages.push("賽の魔神が撤退しました（時間切れ）");
    delete room.raid;
  }
  const raid = room.raid;
  if (raid) {
    const member = raid.players[user] ??= { damage: 0, peak: 0 };
    const hit = jackpot ? raid.hp : damage;
    member.damage += hit;
    member.peak = Math.max(member.peak, hit);
    raid.hp -= hit;
    messages.push(`⚔️ 賽の魔神に${hit}ダメージ ・ HP ${Math.max(0,raid.hp)}/100 ・ 残り${Math.ceil((raid.end-now)/60000)}分`);
    if (raid.hp <= 0) {
      messages.push(...distribute(db, raid, channel, user, date, random));
      delete room.raid;
    }
  }
  room.games++;
  if (room.games % 150 === 0 && !room.raid) {
    room.raid = { hp: 100, end: now + 1800000, players: {} };
    messages.push("👹 賽の魔神出現！ HP 100 ・ 30分以内にみんなで討伐！ 宝箱は1人1日1回");
  }
  return messages;
}

export function currentEvent(room: Room, user: string, now: number) {
  if (room.domain && room.domain.end <= now) delete room.domain;
  if (room.festival && room.festival.end <= now) delete room.festival;
  const event = room.domain ?? room.festival;
  if (!event) return;
  const limit = room.domain ? 5 + event.extra : 10;
  const used = event.uses[user] ?? 0;
  if (used >= limit) return;
  event.uses[user] = used + 1;
  return event.name;
}

export function updateEvents(room: Room, now: number, active: string | undefined, hand: Hand | undefined,
  losses: number, awakened: boolean, revived: boolean, jackpot: boolean, random: () => number) {
  const messages: string[] = [];
  const kind = hand?.kind;
  if (active === "神域" && room.domain) {
    const domain = room.domain;
    const seconds = kind === "pinzoro" ? 120 : kind === "zorome" ? 30 : kind === "shigoro" ? 15 : 0;
    domain.end = Math.min(domain.start + 900000, domain.end + seconds * 1000);
    if (jackpot) domain.extra = Math.min(2, domain.extra + 1);
    messages.push(`神域 残り${Math.ceil((domain.end-now)/1000)}秒 ・ 追加枠${domain.extra}戦`);
  }
  if (!room.domain && random() < .001) {
    room.domain = { name: "神域", start: now, end: now + 300000, uses: {}, extra: 0 };
    messages.push("🌈 神域突入！ 5分間・各5戦まで 一時覚醒、復活率50%、ゾロ目以上の配当2倍！");
  }
  if (!room.domain && !room.festival) {
    const candidates: [boolean, number, string, string][] = [
      [kind === "zorome" && hand?.value === 6, .66, "悪魔の宴", "666が66倍"],
      [kind === "pinzoro", .50, "神降ろし", "神の賽＋2回"],
      [kind === "zorome", .10, "ゾロ目祭", "ゾロ目15倍"],
      [kind === "shigoro", .05, "灼熱祭", "シゴロ10倍"],
      [losses === 5, .20, "死者の逆襲", "復活率3倍"],
      [awakened, .10, "大開運祭", "覚醒進捗2倍"],
      [revived, .10, "雷神襲来", "勝利時10%で配当5倍"],
    ];
    for (const [trigger, chance, name, effect] of candidates) {
      if (!trigger || random() >= chance) continue;
      room.festival = { name, start: now, end: now + 600000, uses: {}, extra: 0 };
      messages.push(`🔥 ${name}開幕！ ${effect}（10分間・各10戦まで）`);
      break;
    }
  }
  return messages;
}
