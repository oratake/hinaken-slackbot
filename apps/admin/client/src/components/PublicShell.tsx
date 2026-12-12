import type { ReactNode } from "react";
import { Link } from "react-aria-components";
import { LogIn } from "lucide-react";
import { BrandMark, ThemeSwitcher } from "./AppShell.js";
import { buttonStyles } from "./ui/Button.js";

/** 未ログインの人向けの枠。サイドバーの代わりに、上にロゴとログインのボタンだけを出す */
export function PublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4 md:px-8">
          <BrandMark />
          <span className="truncate font-semibold">Slackbot Admin</span>
          <div className="ml-auto flex items-center gap-2">
            <div className="w-28 max-sm:hidden">
              <ThemeSwitcher collapsed={false} />
            </div>
            {/* ログインはサーバー側のルートなので、ルーターを通さず普通のリンクにする */}
            <Link href="/auth/slack/login" className={buttonStyles({ variant: "primary", size: "sm" })}>
              <LogIn aria-hidden className="size-4" />
              Slack でログイン
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6 md:px-8 md:py-10">{children}</main>
    </div>
  );
}
