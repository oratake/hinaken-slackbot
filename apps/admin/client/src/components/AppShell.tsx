import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Dialog, DialogTrigger, Link, Popover, ToggleButton, ToggleButtonGroup } from "react-aria-components";
import {
  BookOpen,
  Hash,
  LayoutDashboard,
  LogOut,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Bell,
  ToggleRight,
  Sun,
  Trophy,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { twMerge } from "tailwind-merge";
import type { Me } from "../api.js";
import { useTheme, type ThemePreference } from "../lib/theme.js";
import { Button, buttonStyles } from "./ui/Button.js";
import { Avatar } from "./ui/Display.js";
import { focusRing } from "./ui/styles.js";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

interface NavSection {
  label: string;
  items: NavItem[];
}

/**
 * サイドバーの 2 セクション。URL は分割前のまま(ブックマークの互換)。
 * スマホでは「カジノ」をフッターに並べ、「ボット設定」は自分のアイコンのメニューにまとめる。
 */
const CASINO_SECTION: NavSection = {
  label: "カジノ",
  items: [
    { to: "/", label: "遊び方", icon: BookOpen },
    { to: "/dashboard", label: "ダッシュボード", icon: LayoutDashboard },
    { to: "/ranking", label: "長者番付", icon: Trophy },
  ],
};
const BOT_SECTION: NavSection = {
  label: "ボット設定",
  items: [
    { to: "/channels", label: "チャンネル", icon: Hash },
    { to: "/methods", label: "機能", icon: ToggleRight },
    { to: "/settings", label: "通知", icon: Bell },
  ],
};
const NAV_SECTIONS = [CASINO_SECTION, BOT_SECTION];

/** サイドバーとメニューの行の見た目(高さは呼び出し側で足す) */
const navRowClass =
  "flex items-center gap-3 rounded-control px-3 text-fg-muted transition-colors hover:bg-surface-muted hover:text-fg focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none";
const activeClass = "bg-accent-soft font-medium text-accent";
const activeRowClass = `${activeClass} hover:bg-accent-soft hover:text-accent`;
/** サイドバーとメニューのセクション見出し(余白は呼び出し側で足す) */
const sectionLabelClass = "px-3 text-[11px] font-medium tracking-wide text-fg-muted";

function displayNameOf(me: Me): string {
  return me.name ?? me.email ?? me.sub;
}

const COLLAPSED_KEY = "sidebar-collapsed";

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

/** 左サイドバー + 本文の枠。768px 未満ではサイドバーの代わりに、下に浮かぶフッターを出す */
export function AppShell({ me, children }: { me: Me | null; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        // 保存できなくても、この画面の間は反映する
      }
      return next;
    });
  };

  return (
    <div className="min-h-dvh md:flex">
      {/* デスクトップ: 固定サイドバー */}
      <aside
        className={twMerge(
          "sticky top-0 hidden h-dvh shrink-0 border-r border-border bg-surface transition-[width] duration-200 md:block",
          collapsed ? "w-16" : "w-60",
        )}
      >
        <SidebarContent me={me} collapsed={collapsed} onToggleCollapsed={toggleCollapsed} />
      </aside>

      {/* モバイル: 親指の届く位置に浮かぶフッター */}
      <MobileFooter me={me} />

      <main className="min-w-0 flex-1">
        {/* フッターに隠れないよう、スマホでは下に余白を取る */}
        <div className="mx-auto max-w-5xl px-4 pt-6 pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:px-8 md:py-10">
          {children}
        </div>
      </main>
    </div>
  );
}

/** 左上のロゴ(ゲスト向けの枠でも使う) */
export function BrandMark() {
  return (
    <span
      aria-hidden
      className="flex size-7 shrink-0 items-center justify-center rounded-control bg-accent text-sm font-bold text-accent-fg"
    >
      S
    </span>
  );
}

function SidebarContent({
  me,
  collapsed,
  onToggleCollapsed,
}: {
  me: Me | null;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  const displayName = me ? displayNameOf(me) : null;

  return (
    <div className="flex h-full flex-col">
      <div className={twMerge("flex h-14 items-center gap-2 px-4", collapsed && "justify-center px-0")}>
        <BrandMark />
        {!collapsed && <span className="truncate font-semibold">Slackbot Admin</span>}
      </div>

      <nav aria-label="メイン" className="flex flex-1 flex-col gap-4 px-2 py-2">
        {NAV_SECTIONS.map((section) => (
          <div key={section.label}>
            {/* 折りたたみ中は見出しの代わりに区切り線を出す */}
            {collapsed ? (
              <div aria-hidden className="mx-3 mb-2 border-t border-border" />
            ) : (
              <h2 className={twMerge(sectionLabelClass, "mb-1")}>{section.label}</h2>
            )}
            <ul aria-label={section.label} className="flex flex-col gap-0.5">
              {section.items.map(({ to, label, icon: Icon }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    end
                    title={collapsed ? label : undefined}
                    className={({ isActive }) =>
                      twMerge(
                        navRowClass,
                        "h-9",
                        isActive && activeRowClass,
                        collapsed && "justify-center px-0",
                      )
                    }
                  >
                    <Icon aria-hidden className="size-4 shrink-0" />
                    <span className={collapsed ? "sr-only" : "truncate"}>{label}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="flex flex-col gap-2 border-t border-border p-2">
        <ThemeSwitcher collapsed={collapsed} />
        {me && (
          <div className={twMerge("flex items-center gap-1 px-1 py-1", collapsed && "flex-col")}>
            {/* 自分のアイコンと名前は、自分の個人ページへのリンク */}
            <NavLink
              to={`/users/${me.sub}`}
              title={collapsed ? `${displayName} の個人ページ` : undefined}
              aria-label={collapsed ? `${displayName} の個人ページ` : undefined}
              className={({ isActive }) =>
                twMerge(
                  "flex min-w-0 flex-1 items-center gap-2 rounded-control px-1 py-1 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none",
                  isActive && "bg-accent-soft",
                  collapsed && "justify-center",
                )
              }
            >
              <Avatar src={me.picture} name={displayName} size="sm" />
              {!collapsed && <span className="min-w-0 flex-1 truncate text-[13px]">{displayName}</span>}
            </NavLink>
            {/* ログアウトはサーバー側のルートなので、ルーターを通さず普通のリンクにする */}
            <Link
              href="/auth/logout"
              aria-label="ログアウト"
              className={buttonStyles({ variant: "ghost", size: "icon" })}
            >
              <LogOut aria-hidden className="size-4" />
            </Link>
          </div>
        )}
        <Button
          variant="ghost"
          size="sm"
          onPress={onToggleCollapsed}
          aria-label={collapsed ? "サイドバーを広げる" : "サイドバーを折りたたむ"}
          className={twMerge("justify-start", collapsed && "justify-center px-0")}
        >
          {collapsed ? (
            <PanelLeftOpen aria-hidden className="size-4" />
          ) : (
            <>
              <PanelLeftClose aria-hidden className="size-4" />
              折りたたむ
            </>
          )}
        </Button>
      </div>
    </div>
  );
}

const footerItemClass =
  "flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] text-fg-muted transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none";

function MobileFooter({ me }: { me: Me | null }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const displayName = me ? displayNameOf(me) : null;
  const myPage: NavItem | null = me ? { to: `/users/${me.sub}`, label: "マイページ", icon: UserRound } : null;
  // メニューにまとめた画面にいる間は、アイコンを選択中の色にする
  const menuActive = [myPage, ...BOT_SECTION.items].some((item) => item?.to === pathname);

  // ページを移ったらメニューを閉じる
  useEffect(() => setMenuOpen(false), [pathname]);

  return (
    <nav
      aria-label="メイン"
      className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 flex gap-1 rounded-2xl border border-border bg-surface/90 p-1 shadow-lg backdrop-blur md:hidden"
    >
      {CASINO_SECTION.items.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end
          className={({ isActive }) => twMerge(footerItemClass, isActive && activeClass)}
        >
          <Icon aria-hidden className="size-5" />
          <span className="truncate">{label}</span>
        </NavLink>
      ))}

      <DialogTrigger isOpen={menuOpen} onOpenChange={setMenuOpen}>
        <Button
          variant="ghost"
          aria-label="メニュー(テーマ・マイページ・ボット設定・ログアウト)"
          className={twMerge(footerItemClass, "px-0", menuActive && activeClass)}
        >
          {me ? <Avatar src={me.picture} name={displayName} size="sm" /> : <UserRound aria-hidden className="size-5" />}
          <span className="truncate">メニュー</span>
        </Button>
        <Popover
          placement="top end"
          offset={12}
          className="w-64 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-border bg-surface p-2 shadow-xl outline-none data-[entering]:animate-pop-in data-[exiting]:animate-pop-out"
        >
          <Dialog aria-label="メニュー" className="flex flex-col gap-1 outline-none">
            {me && (
              <div className="flex items-center gap-2 px-2 pt-1 pb-2">
                <Avatar src={me.picture} name={displayName} size="md" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{displayName}</span>
              </div>
            )}
            <ThemeSwitcher collapsed={false} />
            {myPage && (
              <ul className="mt-1 flex flex-col gap-0.5">
                <MenuLink {...myPage} />
              </ul>
            )}
            <h2 className={twMerge(sectionLabelClass, "mt-2")}>{BOT_SECTION.label}</h2>
            <ul aria-label={BOT_SECTION.label} className="flex flex-col gap-0.5">
              {BOT_SECTION.items.map((item) => (
                <MenuLink key={item.to} {...item} />
              ))}
            </ul>
            <div className="mt-1 border-t border-border pt-1">
              {/* ログアウトはサーバー側のルートなので、ルーターを通さず普通のリンクにする */}
              <Link
                href="/auth/logout"
                className={twMerge(navRowClass, "h-11")}
              >
                <LogOut aria-hidden className="size-4" />
                ログアウト
              </Link>
            </div>
          </Dialog>
        </Popover>
      </DialogTrigger>
    </nav>
  );
}

function MenuLink({ to, label, icon: Icon }: NavItem) {
  return (
    <li>
      <NavLink
        to={to}
        end
        className={({ isActive }) =>
          twMerge(navRowClass, "h-11", isActive && activeRowClass)
        }
      >
        <Icon aria-hidden className="size-4 shrink-0" />
        {label}
      </NavLink>
    </li>
  );
}

const THEME_OPTIONS: { id: ThemePreference; label: string; icon: LucideIcon }[] = [
  { id: "light", label: "ライト", icon: Sun },
  { id: "dark", label: "ダーク", icon: Moon },
  { id: "system", label: "OS に合わせる", icon: Monitor },
];

export function ThemeSwitcher({ collapsed }: { collapsed: boolean }) {
  const { preference, setPreference } = useTheme();
  return (
    <ToggleButtonGroup
      aria-label="テーマ"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[preference]}
      onSelectionChange={(keys) => {
        const [next] = keys;
        if (next === "light" || next === "dark" || next === "system") setPreference(next);
      }}
      orientation={collapsed ? "vertical" : "horizontal"}
      className="flex gap-0.5 rounded-control bg-surface-muted p-0.5 data-[orientation=vertical]:flex-col"
    >
      {THEME_OPTIONS.map(({ id, label, icon: Icon }) => (
        <ToggleButton
          key={id}
          id={id}
          aria-label={label}
          className={`${focusRing} flex h-7 ${collapsed ? "w-full" : "flex-1"} cursor-pointer items-center justify-center rounded-[4px] text-fg-muted transition-colors data-[hovered]:text-fg data-[selected]:bg-surface data-[selected]:text-fg data-[selected]:shadow-sm max-md:h-9`}
        >
          <Icon aria-hidden className="size-4" />
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
