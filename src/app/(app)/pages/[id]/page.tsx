import { Clock, History, Link as LinkIcon, User } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FolderBreadcrumbs } from "@/components/Breadcrumbs";
import { Markdown } from "@/components/Markdown";
import { PageDetail } from "@/components/PageDetail";
import { Tags } from "@/components/Tags";
import { Toc } from "@/components/Toc";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { canViewContent, requireAccess } from "@/lib/access";
import { positionField } from "@/lib/form";
import { formatDateTime } from "@/lib/format";
import { frontMatterTags } from "@/lib/front-matter";
import { getFolder } from "@/lib/folders";
import { pageLikes } from "@/lib/page-likes";
import { renderMarkdown } from "@/lib/markdown";
import { parseId } from "@/lib/params";
import { backlinksFor, getPage, latestRevision, listTagNames, tagsForPage } from "@/lib/pages";
import { extractToc } from "@/lib/toc";
import { canEdit } from "@/lib/users";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const page = /^\d+$/.test(id) && (await canViewContent()) ? getPage(Number(id)) : undefined;
  return { title: page?.title ?? "ページ" };
}

export default async function PageView({ params }: Props) {
  const { user } = await requireAccess();
  const page = getPage(parseId((await params).id));
  if (!page) notFound();

  const folder = page.folderId ? getFolder(page.folderId) : undefined;
  const revision = latestRevision(page.id);
  const backlinks = backlinksFor(page);
  const editable = canEdit(user);
  const html = page.body.trim() ? renderMarkdown(page.body) : "";
  const toc = extractToc(html);
  const tags = tagsForPage(page.id);

  const metaItems = (
    <>
      <span className="inline-flex items-center gap-1">
        <Clock className="size-3.5" aria-hidden /> 最終更新 {formatDateTime(page.updatedAt)}
      </span>
      {revision && (
        <span className="inline-flex items-center gap-1">
          <History className="size-3.5" aria-hidden /> v{revision.version}
        </span>
      )}
      {revision?.userName && (
        <span className="inline-flex items-center gap-1">
          <User className="size-3.5" aria-hidden /> {revision.userName}
        </span>
      )}
    </>
  );

  const backlinksNode = backlinks.length > 0 && (
    <section className="mt-10">
      <Separator className="mb-3" />
      <h2 className="mb-2 flex items-center gap-1.5">
        <LinkIcon className="size-4" aria-hidden /> このページへのリンク
      </h2>
      <ul className="grid gap-1">
        {backlinks.map((link) => (
          <li key={link.id}>
            <Button variant="link" asChild className="h-auto p-0">
              <Link href={`/pages/${link.id}`}>{link.title}</Link>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <PageDetail
      key={page.id}
      pageId={page.id}
      title={page.title}
      renderedBody={html ? <Markdown html={html} /> : <p className="text-muted-foreground">本文はまだありません。</p>}
      initialForm={{
        title: page.title,
        body: page.body,
        folderId: page.folderId === null ? "" : String(page.folderId),
        position: positionField(page.position),
        tags: (frontMatterTags(page.body) ?? []).join(", "),
        lockVersion: page.lockVersion,
      }}
      tagSuggestions={editable ? listTagNames() : []}
      editable={editable}
      likes={pageLikes(page.id, user?.id ?? null)}
      canLike={user !== null}
      breadcrumbs={folder ? <FolderBreadcrumbs folder={folder} className="mb-0" /> : undefined}
      metaItems={metaItems}
      tagsNode={tags.length > 0 ? <Tags tags={tags} /> : undefined}
      tocNode={toc.length >= 3 ? <Toc items={toc} /> : undefined}
      backlinksNode={backlinksNode}
    />
  );
}
