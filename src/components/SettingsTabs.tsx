"use client";

import { Settings as SettingsIcon, ShieldUser, User as UserIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PageTitle } from "@/components/PageTitle";
import { cn } from "@/lib/utils";

export type SettingsTab = "general" | "admin" | "account";

const TABS: { id: SettingsTab; href: string; label: string; icon: typeof SettingsIcon; adminOnly?: boolean }[] = [
  { id: "general", href: "/settings", label: "一般", icon: SettingsIcon, adminOnly: true },
  { id: "admin", href: "/users", label: "管理者", icon: ShieldUser, adminOnly: true },
  { id: "account", href: "/account", label: "アカウント", icon: UserIcon },
];

function tabFromPath(pathname: string): SettingsTab {
  if (pathname.startsWith("/users")) return "admin";
  if (pathname.startsWith("/account")) return "account";
  return "general";
}

/** 設定画面の共通ヘッダー。一般・管理者・アカウントの各設定をタブで切り替える */
export function SettingsTabs({ active, isAdmin }: { active?: SettingsTab; isAdmin: boolean }) {
  const pathname = usePathname();
  const current = active ?? tabFromPath(pathname);
  const visible = TABS.filter((tab) => isAdmin || !tab.adminOnly);

  return (
    <div className="grid shrink-0 gap-3">
      <PageTitle icon={SettingsIcon}>設定</PageTitle>
      {visible.length > 1 && (
        <nav aria-label="設定の切り替え">
          <div className="inline-flex h-9 max-w-full items-center overflow-x-auto rounded-lg bg-muted p-[3px] text-muted-foreground max-md:h-11">
            {visible.map(({ id, href, label, icon: Icon }) => {
              const isActive = id === current;
              return (
                <Link
                  key={id}
                  href={href}
                  scroll={false}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "inline-flex h-[calc(100%-1px)] items-center justify-center gap-1.5 rounded-md border border-transparent px-3 py-1 text-sm font-medium whitespace-nowrap transition-all focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none [&_svg]:size-4 [&_svg]:shrink-0",
                    isActive
                      ? "bg-background text-foreground shadow-sm dark:border-input dark:bg-input/30"
                      : "text-foreground/60 hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground",
                  )}
                >
                  <Icon aria-hidden />
                  {label}
                </Link>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
