import { Link } from "react-aria-components";
import { ChevronRight, Dices } from "lucide-react";
import { api, type Dashboard } from "../api.js";
import { useAsync } from "../lib/useAsync.js";
import { formatBalance } from "../lib/format.js";
import { DailyPlaysChart } from "../components/charts.js";
import { PendingNote } from "../components/PendingNote.js";
import { PlayList, UserChip } from "../components/PlayParts.js";
import { Card, EmptyState, ErrorState, PageHeader, Section, Skeleton } from "../components/ui/Display.js";
import { focusRing } from "../components/ui/styles.js";

export default function DashboardPage() {
  const { data, error, loading, reload } = useAsync(api.getDashboard);

  return (
    <>
      <PageHeader title="ダッシュボード" info="賭場全体の遊ばれ方と、いま目立っている人" />
      {loading ? (
        <DashboardSkeleton />
      ) : error ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : !data || data.kpi.totalUsers === 0 ? (
        <EmptyState
          icon={Dices}
          title="まだ誰も遊んでいません"
          description="Slack で丁半・チンチロ・ブラックジャックが遊ばれると、ここに集計が出ます"
        />
      ) : (
        <DashboardBody data={data} />
      )}
    </>
  );
}

function DashboardBody({ data }: { data: Dashboard }) {
  const { kpi } = data;
  return (
    <div className="flex flex-col gap-6">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="累計の勝負" value={`${kpi.totalPlays.toLocaleString()} 回`} />
        <Kpi label="直近 7 日に遊んだ人" value={`${kpi.activeUsers} 人`} note={`全 ${kpi.totalUsers} 人中`} />
        <Kpi label="軍資金の合計" value={formatBalance(kpi.totalBalance)} />
        <Kpi
          label="帝愛ファイナンスの貸付残高"
          value={formatBalance(kpi.outstandingDebt)}
          note={`貸付 ${kpi.grantCount.toLocaleString()} 回 / 返済 ${formatBalance(kpi.repaidTotal)}`}
        />
      </dl>

      <Section title="日別の勝負の数" note="直近 30 日・日本時間">
        <div className="p-4">
          <DailyPlaysChart data={data.daily} />
        </div>
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section
          title="長者番付 TOP 5"
          action={
            <Link href="/ranking" className={`${focusRing} inline-flex items-center gap-0.5 rounded-control text-[13px] text-accent hover:underline`}>
              すべて見る
              <ChevronRight aria-hidden className="size-3.5" />
            </Link>
          }
        >
          <ul className="divide-y divide-border">
            {data.topRanking.map((e) => (
              <li key={e.user_id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="w-6 text-right text-[13px] tabular-nums text-fg-muted">{e.rank}</span>
                <UserChip userId={e.user_id} name={e.name} avatarUrl={e.avatar_url} className="flex-1" />
                <div className="text-right font-semibold tabular-nums">
                  {formatBalance(e.balance)}
                  <PendingNote pending={e.pending} />
                </div>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="大勝負" note="直近 30 日" info="軍資金の増減が大きかった勝負">
          {data.bigGames.length === 0 ? (
            <p className="px-4 py-6 text-center text-fg-muted">この期間の勝負はありません</p>
          ) : (
            <PlayList plays={data.bigGames} />
          )}
        </Section>
      </div>

      <Section title="最近の勝負">
        <PlayList plays={data.recentPlays} />
      </Section>
    </div>
  );
}

function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Card className="px-4 py-3">
      <dt className="text-[13px] text-fg-muted">{label}</dt>
      <dd className="mt-1 text-xl font-semibold tabular-nums tracking-tight">{value}</dd>
      {note && <dd className="text-xs text-fg-muted">{note}</dd>}
    </Card>
  );
}

function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <span className="sr-only">読み込み中</span>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-20 rounded-card" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-card" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-card" />
        <Skeleton className="h-64 rounded-card" />
      </div>
    </div>
  );
}
