import type { ReactNode } from "react";
import {
  BLACKJACK_DEALER_STANDS_ON,
  BLACKJACK_DECKS,
  BLACKJACK_MAX_HANDS,
  BLACKJACK_NATURAL_PAYOUT,
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  CHINCHIRO_MAX_THROWS,
  CHINCHIRO_MULTIPLIERS,
  COMMAND_CATALOG,
  GRANT_AMOUNT,
  INITIAL_BALANCE,
  MIN_BALANCE_AFTER_REPAY,
  visibleUsages,
} from "@slackbot/shared";
import { PageHeader, Section } from "../components/ui/Display.js";
import { formatBalance, handLabel } from "../lib/format.js";

/**
 * 遊び方(公開ドキュメント)。ログインなしでも開けるので、ユーザーのデータは一切出さない。
 * コマンドは COMMAND_CATALOG から、ルールの数値は shared のルール定数から組み立て、実装と食い違わないようにする。
 */
export default function DocsPage() {
  return (
    <>
      <PageHeader title="遊び方" info="Slack のボットで使えるコマンドと、賭場のルール" />
      <div className="flex flex-col gap-6">
        <CommandsSection />
        <BankrollSection />
        <ChohanSection />
        <ChinchiroSection />
        <BlackjackSection />
      </div>
    </>
  );
}

function Body({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-3 px-4 py-4 text-sm leading-relaxed">{children}</div>;
}

function List({ children }: { children: ReactNode }) {
  return <ul className="flex list-disc flex-col gap-1 pl-5">{children}</ul>;
}

function Code({ children }: { children: ReactNode }) {
  return <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[13px]">{children}</code>;
}

function CommandsSection() {
  return (
    <Section title="コマンド" note="管理者が OFF にした機能は、コマンドを送っても反応しません">
      <Body>
        {CATEGORY_ORDER.map((category) => {
          const usages = visibleUsages(COMMAND_CATALOG, category);
          if (usages.length === 0) return null;
          return (
            <div key={category}>
              <h3 className="mb-1.5 font-medium">{CATEGORY_LABELS[category]}</h3>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
                {usages.map((u) => (
                  <div key={u.command} className="contents">
                    <dt>
                      <Code>{u.command}</Code>
                    </dt>
                    <dd className="text-fg-muted">{u.description}</dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        })}
      </Body>
    </Section>
  );
}

function BankrollSection() {
  return (
    <Section title="軍資金と帝愛ファイナンス" note="賭場(丁半・チンチロリン・ブラックジャック)で共通">
      <Body>
        <List>
          <li>はじめての人の軍資金は {formatBalance(INITIAL_BALANCE)} です。</li>
          <li>賭け金は {formatBalance(1)} 以上、そのときの軍資金まで賭けられます。</li>
          <li>
            勝負の結果、軍資金が {formatBalance(0)} になると、帝愛ファイナンスが {formatBalance(GRANT_AMOUNT)}{" "}
            を貸し付けます。貸し付けられた額は借金として積み上がります。
          </li>
          <li>
            借金は <Code>返済: $10</Code> のように返せます。返せるのは借金の額までで、返済後も手元に{" "}
            {formatBalance(MIN_BALANCE_AFTER_REPAY)} 以上を残す必要があります。
          </li>
          <li>
            自分の軍資金・借金・長者番付の順位は <Code>軍資金</Code> で確かめられます。
          </li>
        </List>
      </Body>
    </Section>
  );
}

function ChohanSection() {
  return (
    <Section title="丁半博打">
      <Body>
        <List>
          <li>サイコロを 2 つ振り、出目の合計が偶数なら「丁」、奇数なら「半」です。</li>
          <li>当たれば賭け金と同額を受け取り、外れれば賭け金を失います。</li>
        </List>
      </Body>
    </Section>
  );
}

/** チンチロリンの役。上ほど強い */
const CHINCHIRO_HANDS: { name: string; dice: string; effect: string }[] = [
  { name: handLabel("pinzoro"), dice: "1・1・1", effect: `勝てば ${CHINCHIRO_MULTIPLIERS.pinzoro} 倍` },
  { name: handLabel("zorome"), dice: "2・2・2 〜 6・6・6(数の大きい方が強い)", effect: `勝てば ${CHINCHIRO_MULTIPLIERS.zorome} 倍` },
  { name: handLabel("shigoro"), dice: "4・5・6", effect: `勝てば ${CHINCHIRO_MULTIPLIERS.shigoro} 倍` },
  { name: handLabel("me"), dice: "2 つが同じ数のとき、残り 1 つの数(1 〜 6)", effect: "等倍" },
  { name: handLabel("menashi"), dice: "上のどれでもない", effect: "負け" },
  { name: handLabel("hifumi"), dice: "1・2・3", effect: `負けて ${CHINCHIRO_MULTIPLIERS.hifumi} 倍払い` },
];

function ChinchiroSection() {
  return (
    <Section title="チンチロリン">
      <Body>
        <List>
          <li>サイコロ 3 つで役を作り、親(ボット)と勝負します。目なしなら振り直し、{CHINCHIRO_MAX_THROWS} 回まで振れます(最後まで目なしなら目なしで確定)。</li>
          <li>
            先に親が振ります。親がピンゾロ・ゾロ目・シゴロならその場で親の勝ち、目なし・ヒフミならその場であなたの勝ちです。
          </li>
          <li>親に目が出たら、あなたが振って役の強さを比べます。同じ強さなら引き分けです。</li>
          <li>勝った側の役と負けた側の役の倍率のうち、大きい方を賭け金に掛けます。負けても、失うのは手元の軍資金までです。</li>
        </List>
        <table className="w-full text-left">
          <caption className="sr-only">チンチロリンの役(上ほど強い)</caption>
          <thead className="text-xs text-fg-muted">
            <tr>
              <th className="py-1.5 pr-4 font-medium">役</th>
              <th className="py-1.5 pr-4 font-medium">出目</th>
              <th className="py-1.5 font-medium">倍率</th>
            </tr>
          </thead>
          <tbody>
            {CHINCHIRO_HANDS.map((h) => (
              <tr key={h.name} className="border-t border-border">
                <th scope="row" className="py-1.5 pr-4 font-medium">
                  {h.name}
                </th>
                <td className="py-1.5 pr-4 text-fg-muted">{h.dice}</td>
                <td className="py-1.5">{h.effect}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Body>
    </Section>
  );
}

function BlackjackSection() {
  return (
    <Section title="ブラックジャック">
      <Body>
        <List>
          <li>{BLACKJACK_DECKS} デッキを混ぜたシューで、ディーラー(ボット)と勝負します。</li>
          <li>
            ボタンで <Code>ヒット</Code>・<Code>スタンド</Code>・<Code>ダブル</Code>・<Code>スプリット</Code>{" "}
            を選びます。ダブルとスプリットは最初の 2 枚のときだけで、賭け金を足せる軍資金が要ります。
          </li>
          <li>
            スプリットでハンドは {BLACKJACK_MAX_HANDS} つまで増やせます。A をスプリットしたときは、それぞれ 1 枚だけ引きます。
          </li>
          <li>ディーラーは {BLACKJACK_DEALER_STANDS_ON} 以上になるまで引きます(ソフト {BLACKJACK_DEALER_STANDS_ON} でも止まります)。</li>
          <li>
            勝てば賭け金と同額、最初の 2 枚で 21(ナチュラル)なら賭け金の {BLACKJACK_NATURAL_PAYOUT}{" "}
            倍(端数切り捨て)を受け取ります。スプリット後の 21 はナチュラルになりません。
          </li>
          <li>同じ点数なら引き分けで、賭け金は戻ります。ディーラーのナチュラルには、こちらもナチュラルでなければ負けです。</li>
        </List>
      </Body>
    </Section>
  );
}
