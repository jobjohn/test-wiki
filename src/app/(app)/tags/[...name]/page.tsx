import { FileText, Folder, Tag } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SimpleBreadcrumb } from "@/components/Breadcrumbs";
import { PageList } from "@/components/PageList";
import { PageTitle } from "@/components/PageTitle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { canViewContent, requireAccess } from "@/lib/access";
import { getFolder } from "@/lib/folders";
import { tagHref } from "@/lib/front-matter";
import { findTagByName, pagesForTag, pagesForTagInRootFolder } from "@/lib/pages";
import { first, safeDecode } from "@/lib/params";

type Props = {
  params: Promise<{ name: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const decodeTagName = (segments: string[]) => segments.map(safeDecode).join("/");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await canViewContent()) ? `タグ: ${decodeTagName((await params).name)}` : "タグ" };
}

export default async function TagPage({ params, searchParams }: Props) {
  await requireAccess();
  const tag = findTagByName(decodeTagName((await params).name));
  if (!tag) notFound();

  const folderParam = first((await searchParams).folder);
  const rootFolder = /^\d+$/.test(folderParam) ? getFolder(Number(folderParam)) : undefined;
  const filterByRoot = folderParam === "root" || (rootFolder !== undefined && rootFolder.parentId === null);
  const pages = filterByRoot ? pagesForTagInRootFolder(tag.id, rootFolder ? rootFolder.id : null) : pagesForTag(tag.id);
  const backHref = filterByRoot ? `/tags?folder=${rootFolder ? rootFolder.id : "root"}` : "/tags";

  return (
    <div className="grid gap-4">
      <div>
        <SimpleBreadcrumb items={[{ href: backHref, label: "タグ" }]} />
        <PageTitle icon={Tag}>{tag.name}</PageTitle>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {filterByRoot && (
            <Badge variant="outline">
              {rootFolder ? <Folder aria-hidden /> : <FileText aria-hidden />}
              {rootFolder ? rootFolder.name : "ルート直下"}
            </Badge>
          )}
          <span>{pages.length} ページ</span>
          {filterByRoot && (
            <Button variant="link" size="xs" asChild className="h-auto p-0">
              <Link href={tagHref(tag.name)}>すべてのフォルダを表示</Link>
            </Button>
          )}
        </div>
      </div>
      {pages.length ? (
        <Card>
          <CardContent>
            <PageList pages={pages} />
          </CardContent>
        </Card>
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Tag aria-hidden />
            </EmptyMedia>
            <EmptyTitle>このフォルダにこのタグのページはありません</EmptyTitle>
          </EmptyHeader>
          {filterByRoot && (
            <EmptyContent>
              <Button variant="outline" asChild>
                <Link href={tagHref(tag.name)}>すべてのフォルダを表示</Link>
              </Button>
            </EmptyContent>
          )}
        </Empty>
      )}
    </div>
  );
}
