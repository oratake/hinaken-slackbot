import type { ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import type { Dashboard, GameId } from "../api.js";
import { GAME_LABELS, formatBalance, formatDateTime, formatDay } from "../lib/format.js";

/*
 * グラフの色はすべて CSS 変数(index.css のトークン)で指定し、ライト / ダークの切り替えに追従させる。
 * 系列色は dataviz の既定パレットの 1〜3 番で、両モードとも色覚の検証(validate_palette.js)を通している。
 */
const SERIES_COLOR: Record<GameId, string> = {
  chohan: "var(--app-series-chohan)",
  chinchiro: "var(--app-series-chinchiro)",
  blackjack: "var(--app-series-blackjack)",
};
const AXIS_TICK = { fill: "var(--app-fg-muted)", fontSize: 12 };
const GRID_COLOR = "var(--app-border)";

/** グラフのツールチップの枠 */
function TooltipBox({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className="rounded-control border border-border bg-surface px-3 py-2 text-[13px] shadow-lg">
      <div className="mb-1 font-medium text-fg">{title}</div>
      {children}
    </div>
  );
}

function SeriesRow({ game, value }: { game: GameId; value: number }) {
  return (
    <div className="flex items-center gap-2 text-fg-muted">
      <span aria-hidden className="size-2 rounded-full" style={{ background: SERIES_COLOR[game] }} />
      <span className="flex-1">{GAME_LABELS[game]}</span>
      <span className="font-medium tabular-nums text-fg">{value} 回</span>
    </div>
  );
}

type DailyRow = Dashboard["daily"][number];
const GAMES: GameId[] = ["chohan", "chinchiro", "blackjack"];

function DailyTooltip({ active, payload }: TooltipContentProps) {
  const row: DailyRow | undefined = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <TooltipBox title={`${formatDay(row.date)}  計 ${row.chohan + row.chinchiro + row.blackjack} 回`}>
      {GAMES.map((g) => (
        <SeriesRow key={g} game={g} value={row[g]} />
      ))}
    </TooltipBox>
  );
}

/** 日別のプレイ数(ゲーム別の積み上げ棒) */
export function DailyPlaysChart({ data }: { data: DailyRow[] }) {
  const totals: Record<GameId, number> = { chohan: 0, chinchiro: 0, blackjack: 0 };
  for (const d of data) {
    for (const g of GAMES) totals[g] += d[g];
  }

  return (
    <figure>
      {/* 凡例は合計を添えて直接書く(色だけに頼らない) */}
      <figcaption className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-fg-muted">
        {GAMES.map((g) => (
          <span key={g} className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: SERIES_COLOR[g] }} />
            {GAME_LABELS[g]}
            <span className="tabular-nums text-fg">{totals[g]} 回</span>
          </span>
        ))}
      </figcaption>
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -20 }} barCategoryGap={2}>
            <CartesianGrid vertical={false} stroke={GRID_COLOR} />
            <XAxis
              dataKey="date"
              tickFormatter={formatDay}
              tick={AXIS_TICK}
              tickLine={false}
              axisLine={{ stroke: GRID_COLOR }}
              interval="preserveStartEnd"
              minTickGap={24}
            />
            <YAxis allowDecimals={false} tick={AXIS_TICK} tickLine={false} axisLine={false} width={44} />
            <Tooltip
              content={(props) => <DailyTooltip {...props} />}
              cursor={{ fill: "var(--app-surface-muted)" }}
              isAnimationActive={false}
            />
            {/* 積み上げの境目は面の色の細い線で区切る。上端だけ角を丸める */}
            <Bar
              dataKey="chohan"
              stackId="plays"
              fill={SERIES_COLOR.chohan}
              stroke="var(--app-surface)"
              strokeWidth={1}
              isAnimationActive={false}
            />
            <Bar
              dataKey="chinchiro"
              stackId="plays"
              fill={SERIES_COLOR.chinchiro}
              stroke="var(--app-surface)"
              strokeWidth={1}
              isAnimationActive={false}
            />
            <Bar
              dataKey="blackjack"
              stackId="plays"
              fill={SERIES_COLOR.blackjack}
              stroke="var(--app-surface)"
              strokeWidth={1}
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

interface BalanceRow {
  /** 何回目の勝負の後か(0 は最初の勝負の直前) */
  n: number;
  at: string;
  balance: number;
}

function BalanceTooltip({ active, payload }: TooltipContentProps) {
  const row: BalanceRow | undefined = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <TooltipBox title={formatBalance(row.balance)}>
      <div className="text-fg-muted">
        {row.n === 0 ? "最初の勝負の前" : `${row.n} 回目の後`}・{formatDateTime(row.at)}
      </div>
    </TooltipBox>
  );
}

/** 軍資金の推移(勝負ごとの階段状の折れ線)。initial は初期の軍資金の目安線 */
export function BalanceChart({ points, initial }: { points: { at: string; balance: number }[]; initial: number }) {
  const data: BalanceRow[] = points.map((p, n) => ({ n, ...p }));
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid vertical={false} stroke={GRID_COLOR} />
          <XAxis
            dataKey="n"
            type="number"
            domain={[0, "dataMax"]}
            allowDecimals={false}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: GRID_COLOR }}
            minTickGap={24}
          />
          <YAxis tickFormatter={formatBalance} tick={AXIS_TICK} tickLine={false} axisLine={false} width={56} />
          <ReferenceLine
            y={initial}
            stroke="var(--app-fg-muted)"
            strokeDasharray="4 4"
            label={{ value: `初期 ${formatBalance(initial)}`, position: "insideTopRight", fill: "var(--app-fg-muted)", fontSize: 12 }}
          />
          <Tooltip
            content={(props) => <BalanceTooltip {...props} />}
            cursor={{ stroke: "var(--app-fg-muted)", strokeDasharray: "3 3" }}
            isAnimationActive={false}
          />
          <Line
            type="stepAfter"
            dataKey="balance"
            stroke="var(--app-accent)"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, stroke: "var(--app-surface)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
