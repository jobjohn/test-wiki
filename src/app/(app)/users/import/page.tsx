import { FileUp } from "lucide-react";
import type { Metadata } from "next";
import { PageTitle } from "@/components/PageTitle";
import { UserImportForm } from "@/components/UserImportForm";
import { requireAccess } from "@/lib/access";
import { IMPORT_MAX_ROWS } from "@/lib/users";

export const metadata: Metadata = { title: "ユーザーを CSV で一括登録" };

export default async function ImportUsersPage() {
  await requireAccess("admin");
  return (
    <div className="grid max-w-2xl gap-5">
      <PageTitle icon={FileUp}>ユーザーを CSV で一括登録</PageTitle>
      <UserImportForm maxRows={IMPORT_MAX_ROWS} />
    </div>
  );
}
