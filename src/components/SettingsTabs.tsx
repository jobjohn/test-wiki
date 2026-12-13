import { Settings as SettingsIcon, ShieldUser, User as UserIcon } from "lucide-react";
import Link from "next/link";
import { PageTitle } from "@/components/PageTitle";
import { cn } from "@/lib/utils";

export type SettingsTab = "general" | "admin" | "account";

const TABS: { id: SettingsTab; href: string; label: string; icon: typeof SettingsIcon; adminOnly?: boolean }[] = [
  { id: "general", href: "/settings", label: "一般", icon: SettingsIcon, adminOnly: true },
  { id: "admin", href: "/users", label: "管理者", icon: ShieldUser, adminOnly: true },
  { id: "account", href: "/account", label: "アカウント", icon: UserIcon },
];

/** 設定画面の共通ヘッダー。一般・管理者・アカウントの各設定をタブで切り替える */
export function SettingsTabs({ active, isAdmin }: { active: SettingsTab; isAdmin: boolean }) {
  const visible = TABS.filter((tab) => isAdmin || !tab.adminOnly);

  return (
    <div className="grid gap-3">
      <PageTitle icon={SettingsIcon}>設定</PageTitle>
      <nav aria-label="設定の切り替え">
        <div className="inline-flex h-9 w-fit items-center rounded-lg bg-muted p-[3px] text-muted-foreground">
          {visible.map(({ id, href, label, icon: Icon }) => {
            const isActive = id === active;
            return (
              <Link
                key={id}
                href={href}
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
    </div>
  );
}
