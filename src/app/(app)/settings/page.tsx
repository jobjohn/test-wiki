import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SettingsForm } from "@/components/SettingsForm";
import { SettingsTabs } from "@/components/SettingsTabs";
import { requireUser } from "@/lib/access";
import { isAdmin } from "@/lib/users";

export const metadata: Metadata = { title: "設定（一般）" };

export default async function SettingsPage() {
  const { user, settings } = await requireUser({ gate: false });
  if (!isAdmin(user)) redirect("/account");

  return (
    <div className="grid gap-5">
      <SettingsTabs active="general" isAdmin />
      <div className="max-w-3xl">
        <SettingsForm
          publicRead={settings.publicRead}
          requireMfa={settings.requireMfa}
          mcpWriteEnabled={settings.mcpWriteEnabled}
          initial={{
            wikiName: settings.wikiName,
            description: settings.description ?? "",
            colorMode: settings.colorMode,
          }}
        />
      </div>
    </div>
  );
}
