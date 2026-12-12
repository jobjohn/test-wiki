import type { Metadata } from "next";
import { PageForm } from "@/components/PageForm";
import { requireAccess } from "@/lib/access";
import { getFolder } from "@/lib/folders";
import { first } from "@/lib/params";
import { listTagNames } from "@/lib/pages";

export const metadata: Metadata = { title: "新規ページ" };

export default async function NewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAccess("edit");
  const query = await searchParams;
  const folderId = /^\d+$/.test(first(query.folder_id)) && getFolder(Number(first(query.folder_id))) ? first(query.folder_id) : "";
  const title = first(query.title).slice(0, 200);

  return (
    <div className="flex flex-col gap-5 max-md:-mb-16 max-md:h-[calc(100svh-var(--header-height)-1.5rem)] max-md:min-h-0">
      {/* タイトルの入力欄が見出しを兼ねるので、見出しは読み上げ用にだけ残す */}
      <h1 className="sr-only">新規ページ作成</h1>
      <PageForm
        pageId={null}
        initial={{ title, body: "", folderId, position: "", tags: "", lockVersion: 0 }}
        tagSuggestions={listTagNames()}
        cancelHref={folderId ? `/folders/${folderId}` : "/"}
      />
    </div>
  );
}
