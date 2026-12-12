import { useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { twMerge } from "tailwind-merge";
import { Button } from "./Button.js";
import { InfoTip } from "./InfoTip.js";

/** ページ上部のタイトル・主操作。info はタイトル横の ⓘ から読む説明 */
export function PageHeader({
  title,
  info,
  actions,
}: {
  title: string;
  info?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="flex min-w-0 items-center gap-1.5">
        <h1 className="text-xl font-semibold tracking-tight text-fg">{title}</h1>
        {info && <InfoTip label={title}>{info}</InfoTip>}
      </div>
      {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
    </div>
  );
}

/** 罫線で区切った面 */
export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={twMerge("rounded-card border border-border bg-surface", className)}>{children}</section>;
}

/**
 * 見出しつきのカード。action は見出しの右端に置く(「すべて見る」など)。
 * note は見出しの下に常に出す、データとしての注記(「新しい順に N 件」など)。
 * info は見出し横の ⓘ から読む説明。
 */
export function Section({
  title,
  note,
  info,
  action,
  className,
  children,
}: {
  title: string;
  note?: string;
  info?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card className={className}>
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h2 className="font-medium">{title}</h2>
            {info && <InfoTip label={title}>{info}</InfoTip>}
          </div>
          {note && <p className="text-xs text-fg-muted">{note}</p>}
        </div>
        {action}
      </header>
      {children}
    </Card>
  );
}

/** 読み込み中の仮の形 */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={twMerge("animate-pulse rounded-control bg-surface-muted", className)} />;
}

/** 表の読み込み中表示(行数ぶんの仮の行) */
export function TableSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <Card className="p-4">
      <span className="sr-only">読み込み中</span>
      <div className="flex flex-col gap-3">
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} className="h-6" />
        ))}
      </div>
    </Card>
  );
}

/** データが 1 件もないときの案内 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-card border border-dashed border-border px-6 py-12 text-center">
      <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-surface-muted">
        <Icon aria-hidden className="size-5 text-fg-muted" />
      </div>
      <p className="font-medium text-fg">{title}</p>
      {description && <p className="mt-1 max-w-sm text-fg-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** 読み込みに失敗したときの表示 */
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Card className="border-danger/40 bg-danger-soft p-4">
      <p role="alert" className="font-medium text-danger">
        読み込みに失敗しました
      </p>
      <p className="mt-1 break-words text-[13px] text-fg-muted">{message}</p>
      {onRetry && (
        <Button className="mt-3" onPress={onRetry}>
          再読み込み
        </Button>
      )}
    </Card>
  );
}

/** 画像があれば画像、なければ名前の頭文字を表示する */
export function Avatar({ src, name, size = "md" }: { src?: string | null; name?: string | null; size?: "sm" | "md" | "lg" }) {
  const sizeClass = { sm: "size-6 text-[11px]", md: "size-8 text-xs", lg: "size-12 text-base" }[size];
  // 画像の URL が失効しているなどで読み込めなければ、頭文字の表示に切り替える
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (src && src !== failedSrc) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        onError={() => setFailedSrc(src)}
        className={twMerge("shrink-0 rounded-full object-cover", sizeClass)}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={twMerge(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-surface-muted font-medium text-fg-muted",
        sizeClass,
      )}
    >
      {name?.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}
