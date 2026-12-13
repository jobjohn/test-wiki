import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Tag, Tags as TagsIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageTitle } from "@/components/PageTitle";
import { TagGraph } from "@/components/TagGraph";
import { Badge } from "@/components/ui/badge";
import { requireAccess } from "@/lib/access";
import { tagHref } from "@/lib/front-matter";
import { listTagsWithCounts, tagGraph } from "@/lib/pages";

export const metadata: Metadata = { title: "タグ" };

export default async function TagsPage() {
  await requireAccess();
  const tags = listTagsWithCounts();
  if (!tags.length) {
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

  return (
    <div data-full-bleed="" className="relative h-[calc(100svh-var(--header-height))] w-full overflow-hidden">
      <TagGraph data={tagGraph()} className="h-full min-h-0 rounded-none border-0 bg-transparent" />

      <div className="pointer-events-none absolute top-4 left-4 z-10 md:top-6 md:left-8">
        <PageTitle icon={TagsIcon}>タグ</PageTitle>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 p-4 md:px-8 md:pb-6">
        <div className="flex max-h-32 flex-wrap gap-2 overflow-y-auto">
          {tags.map((tag) => (
            <Badge key={tag.id} variant="highlight" asChild className="pointer-events-auto shadow-xs backdrop-blur-sm">
              <Link href={tagHref(tag.name)}>
                <Tag aria-hidden />
                {tag.name} {tag.count}
              </Link>
            </Badge>
          ))}
        </div>
      </div>
    </div>
  );
}
