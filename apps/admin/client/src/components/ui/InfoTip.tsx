import type { ReactNode } from "react";
import { Info } from "lucide-react";
import { Button, Dialog, DialogTrigger, Popover } from "react-aria-components";
import { twMerge } from "tailwind-merge";
import { focusRing } from "./styles.js";

/**
 * 見出しの横に置く ⓘ。押すと説明を吹き出しで出す(トグルチップ)。
 * ホバーで開く Tooltip はスマホのタップで読めないので、ボタン + Popover にしている。
 * Esc・外側のタップで閉じる。
 */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const name = `${label}の説明`;
  return (
    <DialogTrigger>
      <Button
        aria-label={name}
        className={twMerge(
          focusRing,
          "inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-fg-muted transition-colors data-[hovered]:text-fg data-[pressed]:text-fg",
        )}
      >
        <Info aria-hidden className="size-4" />
      </Button>
      <Popover
        placement="bottom start"
        offset={6}
        className="max-w-[min(20rem,calc(100vw-1.5rem))] rounded-control border border-border bg-surface px-3 py-2 text-[13px] leading-relaxed text-fg shadow-lg outline-none data-[entering]:animate-pop-in data-[exiting]:animate-pop-out"
      >
        <Dialog aria-label={name} className="outline-none">
          {children}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

/** 見出し(children)の横に、info があれば ⓘ を並べる。label は ⓘ のボタン名に使う */
export function WithInfo({ label, info, children }: { label: string; info?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {children}
      {info ? <InfoTip label={label}>{info}</InfoTip> : null}
    </div>
  );
}
