import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { ShellFrame } from "@/components/ShellFrame";
import { isSatisfiedUser } from "@/lib/access";
import { readFlash } from "@/lib/flash";
import { listFolders } from "@/lib/folders";
import { listPageOutlines } from "@/lib/pages";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { canEdit, isAdmin, ROLES } from "@/lib/users";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const settings = getSettings();
  const [user, jar, flash] = await Promise.all([getCurrentUser(), cookies(), readFlash()]);
  const satisfied = isSatisfiedUser(user, settings);

  // 見せてよい人にだけサイドバーの内容（ページ名）を渡す（必須手続き未完了のユーザーには出さない）
  const tree = satisfied || settings.publicRead ? { folders: listFolders(), pages: listPageOutlines() } : null;

  // サイドバーの開閉と幅（src/components/ui/sidebar.tsx が保存する Cookie。幅の範囲はそちらで丸める）
  const sidebarWidth = Number(jar.get("sidebar_width")?.value) || undefined;

  return (
    <ShellFrame
      sidebarOpen={jar.get("sidebar_state")?.value !== "false"}
      sidebarWidth={sidebarWidth}
      wikiName={settings.wikiName}
      user={
        user && {
          name: user.name,
          email: user.email,
          roleName: ROLES[user.role],
          isAdmin: satisfied && isAdmin(user),
          canEdit: satisfied && canEdit(user),
        }
      }
      tree={tree}
      flash={flash}
    >
      {children}
    </ShellFrame>
  );
}
