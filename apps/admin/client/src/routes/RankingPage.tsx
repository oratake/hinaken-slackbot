import { Trophy } from "lucide-react";
import { twMerge } from "tailwind-merge";
import { api } from "../api.js";
import { useAsync } from "../lib/useAsync.js";
import { formatBalance } from "../lib/format.js";
import { PendingNote } from "../components/PendingNote.js";
import { Avatar, EmptyState, ErrorState, PageHeader, TableSkeleton } from "../components/ui/Display.js";
import { Cell, Column, Row, Table, TableBody, TableHeader } from "../components/ui/Table.js";

/** 1〜3 位の順位バッジの色(金・銀・銅) */
const RANK_STYLES: Record<number, string> = {
  1: "bg-amber-100 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300",
  2: "bg-zinc-200 text-zinc-700 dark:bg-zinc-400/15 dark:text-zinc-300",
  3: "bg-orange-100 text-orange-800 dark:bg-orange-400/15 dark:text-orange-300",
};

export default function RankingPage() {
  const { data: entries, error, loading, reload } = useAsync(api.getRanking);

  return (
    <>
      <PageHeader title="長者番付" description="博打を行ったことのあるユーザーの軍資金一覧(軍資金の降順)" />

      {loading ? (
        <TableSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : !entries || entries.length === 0 ? (
        <EmptyState icon={Trophy} title="まだ軍資金を持つユーザーがいません" />
      ) : (
        <Table aria-label="長者番付">
          <TableHeader>
            <Column className="w-px">順位</Column>
            <Column isRowHeader>ユーザー</Column>
            <Column className="max-sm:hidden">ユーザー ID</Column>
            <Column className="text-right">軍資金</Column>
          </TableHeader>
          <TableBody items={entries}>
            {(e) => (
              // 行全体が個人ページへのリンク(App.tsx の RouterProvider が画面遷移に変える)
              <Row id={e.user_id} href={`/users/${e.user_id}`} className="cursor-pointer">
                <Cell>
                  <span
                    className={twMerge(
                      "inline-flex h-6 min-w-10 items-center justify-center rounded-full px-2 text-xs font-semibold tabular-nums text-fg-muted",
                      RANK_STYLES[e.rank],
                    )}
                  >
                    {e.rank}位
                  </span>
                </Cell>
                <Cell>
                  <div className="flex items-center gap-3">
                    <Avatar src={e.avatar_url} name={e.name} />
                    <div className="min-w-0">
                      <div className={twMerge("truncate font-medium", !e.name && "text-fg-muted")}>
                        {e.name ?? "(不明)"}
                      </div>
                      <div className="font-mono text-xs text-fg-muted sm:hidden">{e.user_id}</div>
                    </div>
                  </div>
                </Cell>
                <Cell className="font-mono text-[13px] text-fg-muted max-sm:hidden">{e.user_id}</Cell>
                <Cell className="text-right font-semibold tabular-nums">
                  {formatBalance(e.balance)}
                  <PendingNote pending={e.pending} />
                </Cell>
              </Row>
            )}
          </TableBody>
        </Table>
      )}
    </>
  );
}
