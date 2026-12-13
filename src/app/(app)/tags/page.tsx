import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Tags as TagsIcon } from "lucide-react";
import type { Metadata } from "next";
import { PageTitle } from "@/components/PageTitle";
import { TagExplorer } from "@/components/TagExplorer";
import { requireAccess } from "@/lib/access";
import { tagGraph, tagGraphsByRootFolder } from "@/lib/pages";
import { first } from "@/lib/params";

export const metadata: Metadata = { title: "タグ" };

export default async function TagsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAccess();
  const groups = tagGraphsByRootFolder();
  if (!groups.length) {
    return (
      <div className="grid gap-5">
        <PageTitle icon={TagsIcon}>タグ</PageTitle>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <TagsIcon aria-hidden />
            </EmptyMedia>
            <EmptyTitle>タグはまだありません</EmptyTitle>
            <EmptyDescription>ページ編集画面でタグを付けられます。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    );
  }

  const initialFolder = first((await searchParams).folder) || undefined;
  return <TagExplorer groups={groups} allGraph={tagGraph()} initialFolder={initialFolder} />;
}
