import { Link } from "react-aria-components";
import { twMerge } from "tailwind-merge";
import type { GameId, Play } from "../api.js";
import { GAME_LABELS, describePlay, formatBalance, formatDateTime, formatDelta } from "../lib/format.js";
import { Avatar } from "./ui/Display.js";
import { focusRing } from "./ui/styles.js";

/** アイコンと名前。個人ページへのリンクになる */
export function UserChip({
  userId,
  name,
  avatarUrl,
  className,
}: {
  userId: string;
  name: string | null;
  avatarUrl: string | null;
  className?: string;
}) {
  return (
    <Link
      href={`/users/${userId}`}
      className={twMerge(
        focusRing,
        "inline-flex min-w-0 items-center gap-2 rounded-control hover:underline",
        className,
      )}
    >
      <Avatar src={avatarUrl} name={name} size="sm" />
      <span className={twMerge("truncate", !name && "text-fg-muted")}>{name ?? userId}</span>
    </Link>
  );
}

/** 増減。勝ちは緑・負けは赤だが、符号でも読めるようにする */
export function Delta({ value, className }: { value: number; className?: string }) {
  return (
    <span
      className={twMerge(
        "font-semibold tabular-nums",
        value > 0 ? "text-success" : value < 0 ? "text-danger" : "text-fg-muted",
        className,
      )}
    >
      {formatDelta(value)}
    </span>
  );
}

/**
 * 勝負の一覧(誰が・何で・どうなったか)。
 * 個人ページでは本人しか出てこないので showUser=false にし、代わりに勝負の後の軍資金を出す。
 */
export function PlayList({ plays, showUser = true }: { plays: Play[]; showUser?: boolean }) {
  return (
    <ul className="divide-y divide-border">
      {plays.map((p) => (
        <li key={`${p.game}-${p.id}-${p.outcome}`} className="flex items-center gap-3 px-4 py-2.5">
          <div className="min-w-0 flex-1">
            {showUser && (
              <UserChip userId={p.user_id} name={p.name} avatarUrl={p.avatar_url} className="max-w-full" />
            )}
            <div
              className={twMerge(
                "flex flex-wrap items-center gap-x-2",
                showUser ? "mt-0.5 text-xs text-fg-muted" : "text-fg",
              )}
            >
              <GameTag game={p.game} />
              <span className="truncate">{describePlay(p)}</span>
              {p.outcome !== "grant" && <span className="text-xs text-fg-muted">賭け金 {formatBalance(p.bet)}</span>}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <Delta value={p.delta} />
            <div className="text-xs tabular-nums text-fg-muted">
              {!showUser && <>→ {formatBalance(p.balance_after)}・</>}
              {formatDateTime(p.created_at)}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

const SERIES_DOT: Record<GameId, string> = {
  chohan: "bg-series-chohan",
  chinchiro: "bg-series-chinchiro",
  blackjack: "bg-series-blackjack",
};

/** ゲーム名の小さなラベル。系列色の点を添えて、グラフの凡例と対応させる */
export function GameTag({ game }: { game: GameId }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-fg-muted">
      <span
        aria-hidden
        className={twMerge("size-2 rounded-full", SERIES_DOT[game])}
      />
      {GAME_LABELS[game]}
    </span>
  );
}
