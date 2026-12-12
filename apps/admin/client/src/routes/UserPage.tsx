import { useCallback, useState, type ReactNode } from "react";
import { ToggleButton, ToggleButtonGroup } from "react-aria-components";
import { Dices } from "lucide-react";
import { twMerge } from "tailwind-merge";
import { api, type GameId, type GameStats, type UserPageData } from "../api.js";
import { useAsync } from "../lib/useAsync.js";
import { GAME_LABELS, formatBalance, formatDate, formatDateTime, formatPercent } from "../lib/format.js";
import { BalanceChart } from "../components/charts.js";
import { PendingNote } from "../components/PendingNote.js";
import { Delta, PlayList } from "../components/PlayParts.js";
import { Avatar, Card, EmptyState, ErrorState, PageHeader, Section, Skeleton } from "../components/ui/Display.js";
import { focusRing } from "../components/ui/styles.js";

export default function UserPage({ userId }: { userId: string }) {
  const load = useCallback(() => api.getUser(userId), [userId]);
  const { data, error, loading, reload } = useAsync(load);

  if (loading) return <UserSkeleton />;
  if (error || !data) {
    return (
      <>
        <PageHeader title="個人ページ" />
        <ErrorState message={error?.message ?? "データがありません"} onRetry={reload} />
      </>
    );
  }
  return <UserBody data={data} />;
}

function UserBody({ data }: { data: UserPageData }) {
  const { profile, summary, history, debt, repayments } = data;
  const played = summary.stats.total.plays + summary.stats.total.grants > 0;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center gap-4">
        <Avatar src={profile.avatar_url} name={profile.name} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold tracking-tight">{profile.name ?? "(不明)"}</h1>
          <p className="font-mono text-xs text-fg-muted">{profile.user_id}</p>
        </div>
        <dl className="flex gap-6 text-right">
          <div>
            <dt className="text-[13px] text-fg-muted">軍資金</dt>
            <dd className="text-2xl font-semibold tabular-nums tracking-tight">
              {formatBalance(profile.balance)}
              <PendingNote pending={profile.pending} />
            </dd>
          </div>
          <div>
            <dt className="text-[13px] text-fg-muted">借金</dt>
            <dd className="text-2xl font-semibold tabular-nums tracking-tight">{formatBalance(debt.outstanding)}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-fg-muted">長者番付</dt>
            <dd className="text-2xl font-semibold tabular-nums tracking-tight">
              {profile.rank === null ? (
                "—"
              ) : (
                <>
                  {profile.rank}
                  <span className="text-sm font-normal text-fg-muted"> 位 / {profile.totalUsers} 人</span>
                </>
              )}
            </dd>
          </div>
        </dl>
      </header>

      {!played ? (
        <EmptyState icon={Dices} title="まだ遊んでいません" description="丁半・チンチロ・ブラックジャックで遊ぶと、ここに成績が出ます" />
      ) : (
        <>
          <StatsTable stats={summary.stats} />

          <Section title="軍資金の推移" info="横軸は勝負の回数。貸付・返済で増減した回も含みます">
            <div className="p-4">
              <BalanceChart points={summary.balanceHistory} initial={profile.initialBalance} />
            </div>
          </Section>

          <div className="grid gap-6 lg:grid-cols-2">
            <Section title="勝負のクセ" info="貸付を除いた勝負から">
              <PlayStyleSummary style={summary.style} />
            </Section>
            <Section title="丁半の張り方">
              <PickSplit picks={summary.chohanPicks} />
            </Section>
          </div>

          <DebtSection debt={debt} repayments={repayments} />

          <HistorySection history={history} />
        </>
      )}
    </div>
  );
}

const STAT_COLUMNS: { key: GameId | "total"; label: string }[] = [
  { key: "total", label: "合計" },
  { key: "chohan", label: GAME_LABELS.chohan },
  { key: "chinchiro", label: GAME_LABELS.chinchiro },
  { key: "blackjack", label: GAME_LABELS.blackjack },
];

const STAT_ROWS: { label: string; render: (s: GameStats) => ReactNode }[] = [
  { label: "勝負", render: (s) => `${s.plays} 回` },
  { label: "勝ち / 負け / 引き分け", render: (s) => `${s.wins} / ${s.losses} / ${s.draws}` },
  { label: "勝率", render: (s) => formatPercent(s.winRate) },
  { label: "通算の増減", render: (s) => <Delta value={s.net} /> },
  { label: "1 回の最大の勝ち", render: (s) => formatBalance(s.biggestWin) },
  { label: "1 回の最大の負け", render: (s) => formatBalance(s.biggestLoss) },
  { label: "貸付", render: (s) => `${s.grants} 回` },
];

/** ゲーム別の成績(行が項目、列がゲーム) */
function StatsTable({ stats }: { stats: UserPageData["summary"]["stats"] }) {
  return (
    <Card className="overflow-x-auto">
      <table className="w-full text-left">
        <caption className="sr-only">ゲーム別の成績</caption>
        <thead className="border-b border-border bg-surface-muted/60 text-xs text-fg-muted">
          <tr>
            <th scope="col" className="px-4 py-2.5 font-medium">
              成績
            </th>
            {STAT_COLUMNS.map((c) => (
              <th key={c.key} scope="col" className="px-4 py-2.5 text-right font-medium">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {STAT_ROWS.map((r) => (
            <tr key={r.label} className="border-b border-border last:border-0">
              <th scope="row" className="whitespace-nowrap px-4 py-2 font-normal text-fg-muted">
                {r.label}
              </th>
              {STAT_COLUMNS.map((c) => (
                <td
                  key={c.key}
                  className={twMerge("px-4 py-2 text-right tabular-nums", c.key === "total" && "font-medium")}
                >
                  {r.render(stats[c.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

type PlayStyle = UserPageData["summary"]["style"];

/** 賭け方・連勝・最高額。確率で皆同じに収束せず、本人の遊び方で差が出る数字 */
function PlayStyleSummary({ style }: { style: PlayStyle }) {
  const items: { label: string; value: ReactNode; note?: string }[] = [
    {
      label: "平均の賭け金",
      value: style.avgBet === null ? "—" : formatBalance(Math.round(style.avgBet)),
      note: style.avgBetRatio === null ? undefined : `軍資金の ${formatPercent(style.avgBetRatio)}`,
    },
    {
      label: "全額勝負",
      value: `${style.allIn.plays} 回`,
      note: style.allIn.plays > 0 ? `勝率 ${formatPercent(style.allIn.wins / style.allIn.plays)}` : undefined,
    },
    { label: "最長の連勝 / 連敗", value: `${style.longestWinStreak} / ${style.longestLoseStreak}` },
    {
      label: "最高の軍資金",
      value: style.peak ? formatBalance(style.peak.balance) : "—",
      note: style.peak ? formatDate(style.peak.at) : undefined,
    },
  ];
  return (
    <div className="flex flex-col">
      <dl className="grid grid-cols-2 gap-px bg-border">
        {items.map((item) => (
          <div key={item.label} className="bg-surface px-4 py-3">
            <dt className="text-[13px] text-fg-muted">{item.label}</dt>
            <dd className="mt-0.5 text-lg font-semibold tabular-nums">{item.value}</dd>
            {item.note && <dd className="text-xs text-fg-muted tabular-nums">{item.note}</dd>}
          </div>
        ))}
      </dl>
      <HourlyBars hourly={style.hourly} />
    </div>
  );
}

const HOUR_TICKS = [0, 6, 12, 18];

/** 遊ぶ時間帯(日本時間)。1 系列なので単色の縦棒。いちばん多い時間帯を文字でも書く */
function HourlyBars({ hourly }: { hourly: number[] }) {
  const max = Math.max(...hourly);
  if (max === 0) return null;
  const peakHour = hourly.indexOf(max);
  return (
    <figure className="border-t border-border px-4 py-3">
      <figcaption className="flex items-baseline justify-between text-[13px]">
        <span className="text-fg-muted">遊ぶ時間帯</span>
        <span>
          いちばん多いのは <span className="font-medium tabular-nums">{peakHour} 時台</span>
        </span>
      </figcaption>
      <div
        role="img"
        aria-label={`時間帯別の勝負の数。いちばん多いのは ${peakHour} 時台の ${max} 回`}
        className="mt-2 grid h-16 grid-cols-24 items-end gap-0.5"
      >
        {hourly.map((count, hour) => (
          <span
            key={hour}
            title={`${hour} 時台 ${count} 回`}
            className="rounded-t-[2px] bg-accent"
            style={{ height: count === 0 ? 0 : `${Math.max(6, (count / max) * 100)}%` }}
          />
        ))}
      </div>
      <div aria-hidden className="mt-1 grid grid-cols-24 text-[11px] text-fg-muted tabular-nums">
        {HOUR_TICKS.map((h) => (
          <span key={h} style={{ gridColumnStart: h + 1 }}>
            {h}
          </span>
        ))}
      </div>
    </figure>
  );
}

/** 丁と半、それぞれ何回張って何回勝ったか */
function PickSplit({ picks }: { picks: UserPageData["summary"]["chohanPicks"] }) {
  const total = picks.cho.plays + picks.han.plays;
  if (total === 0) return <p className="px-4 py-6 text-center text-fg-muted">まだ丁半で遊んでいません</p>;
  return (
    <dl className="grid grid-cols-2 divide-x divide-border">
      {(
        [
          ["cho", "丁(偶数)"],
          ["han", "半(奇数)"],
        ] as const
      ).map(([key, label]) => {
        const p = picks[key];
        return (
          <div key={key} className="px-4 py-4 text-center">
            <dt className="text-[13px] text-fg-muted">{label}</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">
              {p.plays} 回<span className="ml-1 text-sm font-normal text-fg-muted">({formatPercent(p.plays / total)})</span>
            </dd>
            <dd className="text-xs text-fg-muted">勝率 {formatPercent(p.plays > 0 ? p.wins / p.plays : null)}</dd>
          </div>
        );
      })}
    </dl>
  );
}

/** 帝愛ファイナンスとの取引。借りた額・返した額・残りの借金と、返済履歴 */
function DebtSection({ debt, repayments }: Pick<UserPageData, "debt" | "repayments">) {
  const items = [
    { label: "これまでに借りた額", value: debt.borrowed },
    { label: "これまでに返した額", value: debt.repaid },
    { label: "残りの借金", value: debt.outstanding },
  ];
  return (
    <Section title="帝愛ファイナンスとの取引" info="Slack で「返済: $10」のように送ると返済できます">
      <dl className="grid grid-cols-3 divide-x divide-border border-b border-border">
        {items.map((item) => (
          <div key={item.label} className="px-4 py-3">
            <dt className="text-[13px] text-fg-muted">{item.label}</dt>
            <dd className="mt-0.5 text-lg font-semibold tabular-nums">{formatBalance(item.value)}</dd>
          </div>
        ))}
      </dl>
      {repayments.length === 0 ? (
        <p className="px-4 py-6 text-center text-fg-muted">まだ返済していません</p>
      ) : (
        <ul className="divide-y divide-border" aria-label="返済履歴(新しい順)">
          {repayments.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="flex-1">
                返済 <span className="font-medium tabular-nums">{formatBalance(r.amount)}</span>
              </span>
              <div className="shrink-0 text-right">
                <div className="tabular-nums">{r.debt_after === 0 ? "完済" : `残り ${formatBalance(r.debt_after)}`}</div>
                <div className="text-xs tabular-nums text-fg-muted">{formatDateTime(r.created_at)}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

type HistoryFilter = "all" | GameId;
const FILTERS: { id: HistoryFilter; label: string }[] = [
  { id: "all", label: "すべて" },
  { id: "chohan", label: GAME_LABELS.chohan },
  { id: "chinchiro", label: GAME_LABELS.chinchiro },
  { id: "blackjack", label: GAME_LABELS.blackjack },
];

function HistorySection({ history }: { history: UserPageData["history"] }) {
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const shown = filter === "all" ? history : history.filter((p) => p.game === filter);

  return (
    <Section
      title="対戦履歴"
      note={`新しい順に ${history.length} 件`}
      action={
        <ToggleButtonGroup
          aria-label="ゲームで絞り込む"
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[filter]}
          onSelectionChange={(keys) => {
            const [next] = keys;
            const found = FILTERS.find((f) => f.id === next);
            if (found) setFilter(found.id);
          }}
          className="flex gap-0.5 rounded-control bg-surface-muted p-0.5"
        >
          {FILTERS.map((f) => (
            <ToggleButton
              key={f.id}
              id={f.id}
              className={`${focusRing} h-7 cursor-pointer rounded-[4px] px-2.5 text-[13px] text-fg-muted transition-colors data-[hovered]:text-fg data-[selected]:bg-surface data-[selected]:text-fg data-[selected]:shadow-sm max-md:h-9`}
            >
              {f.label}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      }
    >
      {shown.length === 0 ? (
        <p className="px-4 py-6 text-center text-fg-muted">この条件の勝負はありません</p>
      ) : (
        <PlayList plays={shown} showUser={false} />
      )}
    </Section>
  );
}

function UserSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <span className="sr-only">読み込み中</span>
      <div className="flex items-center gap-4">
        <Skeleton className="size-12 rounded-full" />
        <Skeleton className="h-6 w-48" />
      </div>
      <Skeleton className="h-64 rounded-card" />
      <Skeleton className="h-72 rounded-card" />
    </div>
  );
}
