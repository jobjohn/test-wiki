import type { ReactNode } from "react";
import { SettingsTabs } from "@/components/SettingsTabs";
import { requireUser } from "@/lib/access";
import { isAdmin } from "@/lib/users";

/** 一般・管理者・アカウントの各設定タブを共通の枠で包み、タブ切り替え時にヘッダー位置や高さがずれないようにする */
export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const { user } = await requireUser({ gate: false });

  return (
    <div className="mx-auto flex min-h-[calc(100svh-var(--header-height)-6rem)] w-full max-w-4xl flex-col gap-5">
      <SettingsTabs isAdmin={isAdmin(user)} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
