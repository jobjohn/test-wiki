import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FolderBreadcrumbs } from "@/components/Breadcrumbs";
import { PageForm } from "@/components/PageForm";
import { requireAccess } from "@/lib/access";
import { getFolder } from "@/lib/folders";
import { parseId } from "@/lib/params";
import { frontMatterTags } from "@/lib/front-matter";
import { getPage, listTagNames } from "@/lib/pages";
import { positionField } from "@/lib/form";

export const metadata: Metadata = { title: "ページを編集" };

export default async function EditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAccess("edit");
  const id = parseId((await params).id);
  const page = getPage(id);
  if (!page) notFound();
  const folder = page.folderId ? getFolder(page.folderId) : undefined;

  return (
    <article className="page max-md:-mb-16 max-md:flex max-md:h-[calc(100svh-var(--header-height)-1.5rem)] max-md:min-h-0 max-md:flex-col">
      {/* タイトルの入力欄が見出しを兼ねるので、見出しは読み上げ用にだけ残す */}
      <h1 className="sr-only">ページを編集</h1>
      <PageForm
        key={page.id}
        pageId={page.id}
        initial={{
          title: page.title,
          body: page.body,
          folderId: page.folderId === null ? "" : String(page.folderId),
          position: positionField(page.position),
          tags: (frontMatterTags(page.body) ?? []).join(", "),
          lockVersion: page.lockVersion,
        }}
        tagSuggestions={listTagNames()}
        cancelHref={`/pages/${page.id}`}
        breadcrumbs={folder ? <FolderBreadcrumbs folder={folder} /> : undefined}
      />
    </article>
  );
}
