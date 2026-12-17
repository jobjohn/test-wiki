import { Bookmark, FileText, Plus, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BookmarkDialog } from "@/components/BookmarkDialog";
import { BookmarkFilters } from "@/components/BookmarkFilters";
import { BookmarkList } from "@/components/BookmarkList";
import { CrawledLinkList } from "@/components/CrawledLinkList";
import { PageTitle } from "@/components/PageTitle";
import { Pagination } from "@/components/Pagination";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { requireUser } from "@/lib/access";
import { isBookmarkSort } from "@/lib/bookmark-utils";
import { countBookmarks, listBookmarks, listBookmarkTags, listCrawledLinks } from "@/lib/bookmarks";
import { listTagNames } from "@/lib/pages";
import { first } from "@/lib/params";
import { keyOf } from "@/lib/text";
import { canEdit } from "@/lib/users";

export const metadata: Metadata = { title: "リンク集" };
const PER_PAGE = 30;

export default async function BookmarksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // リンク集は「ログインなしで閲覧を許可」の設定にかかわらず、ログインした人だけが使える
  const { user } = await requireUser();
  const query = await searchParams;
  const q = first(query.q).trim().slice(0, 200);
  const tag = first(query.tag).trim().slice(0, 50);
  const sortParam = first(query.sort);
  const sort = isBookmarkSort(sortParam) ? sortParam : "new";
  const pageNumber = Math.max(Number.parseInt(first(query.page), 10) || 1, 1);
  const crawledPage = Math.max(Number.parseInt(first(query.crawledPage), 10) || 1, 1);

  const { bookmarks, total } = listBookmarks({ query: q, tag, sort, limit: PER_PAGE, offset: (pageNumber - 1) * PER_PAGE });
  const crawled = listCrawledLinks({ query: q, tag, sort, limit: PER_PAGE, offset: (crawledPage - 1) * PER_PAGE });
  const filtered = !!(q || tag);
  const registeredTotalAll = filtered ? countBookmarks() : total;
  const hasAny = registeredTotalAll > 0 || crawled.totalAll > 0;
  const hasResults = bookmarks.length > 0 || crawled.links.length > 0 || (pageNumber > 1 && total > 0) || (crawledPage > 1 && crawled.total > 0);
  const editable = canEdit(user);
  const tagSuggestions = listTagNames();

  // 絞り込み用タグは、登録済みリンクとページ内リンクの両方から重複なく集める
  const filterTagMap = new Map<number, { id: number; name: string }>();
  for (const t of listBookmarkTags()) filterTagMap.set(t.id, { id: t.id, name: t.name });
  for (const t of crawled.tags) filterTagMap.set(t.id, { id: t.id, name: t.name });
  const filterTags = [...filterTagMap.values()].sort((a, b) => keyOf(a.name).localeCompare(keyOf(b.name)));

  const params: Record<string, string> = {};
  if (q) params.q = q;
  if (tag) params.tag = tag;
  if (sort !== "new") params.sort = sort;
  const qs = new URLSearchParams({
    ...params,
    ...(pageNumber > 1 ? { page: String(pageNumber) } : {}),
    ...(crawledPage > 1 ? { crawledPage: String(crawledPage) } : {}),
  }).toString();
  const returnTo = qs ? `/bookmarks?${qs}` : "/bookmarks";
  const bookmarkPaginationParams = crawledPage > 1 ? { ...params, crawledPage: String(crawledPage) } : params;
  const crawledPaginationParams = pageNumber > 1 ? { ...params, page: String(pageNumber) } : params;

  const addButton = (
    <BookmarkDialog
      tagSuggestions={tagSuggestions}
      trigger={
        <Button>
          <Plus aria-hidden />
          リンクを追加
        </Button>
      }
    />
  );

  return (
    <div className="grid gap-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="grid gap-1">
          <PageTitle icon={Bookmark}>リンク集</PageTitle>
          <p className="text-sm text-muted-foreground">チームで共有するWebサイト・技術資料と、ページ内の外部リンクをまとめて表示します</p>
        </div>
        {editable && hasAny && addButton}
      </header>

      {!hasAny ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Bookmark aria-hidden />
            </EmptyMedia>
            <EmptyTitle>リンクがありません</EmptyTitle>
            <EmptyDescription>リンクを登録するか、Wiki ページに Markdown リンクを記載するとここに表示されます</EmptyDescription>
          </EmptyHeader>
          {editable && <EmptyContent>{addButton}</EmptyContent>}
        </Empty>
      ) : (
        <BookmarkFilters q={q} tag={tag} sort={sort} tags={filterTags}>
          {hasResults ? (
            <div className="grid gap-6">
              {(bookmarks.length > 0 || (pageNumber > 1 && total > 0)) && (
                <section className="grid gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="flex items-center gap-1.5 text-sm font-semibold">
                      <Bookmark className="size-4 text-muted-foreground" aria-hidden />
                      登録済みリンク
                      <span className="font-normal text-muted-foreground">（{filtered ? `${total} 件一致` : `${total} 件`}）</span>
                    </h2>
                  </div>
                  {bookmarks.length > 0 ? (
                    <Card className="py-2">
                      <CardContent className="px-4">
                        <BookmarkList bookmarks={bookmarks} tagSuggestions={tagSuggestions} returnTo={returnTo} editable={editable} />
                      </CardContent>
                    </Card>
                  ) : (
                    <p className="text-sm text-muted-foreground">このページにはリンクがありません。</p>
                  )}
                  <Pagination basePath="/bookmarks" params={bookmarkPaginationParams} page={pageNumber} hasNext={total > pageNumber * PER_PAGE} />
                </section>
              )}

              {(crawled.links.length > 0 || (crawledPage > 1 && crawled.total > 0)) && (
                <section className="grid gap-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="flex items-center gap-1.5 text-sm font-semibold">
                      <FileText className="size-4 text-muted-foreground" aria-hidden />
                      ページ内のリンク
                      <span className="font-normal text-muted-foreground">
                        （{filtered ? `${crawled.total} 件一致` : `${crawled.total} 件`}）
                      </span>
                    </h2>
                    <span className="text-xs text-muted-foreground">Markdown ページに記載された外部リンクを自動収集しています</span>
                  </div>
                  {crawled.links.length > 0 ? (
                    <Card className="py-2">
                      <CardContent className="px-4">
                        <CrawledLinkList links={crawled.links} tagSuggestions={tagSuggestions} editable={editable} />
                      </CardContent>
                    </Card>
                  ) : (
                    <p className="text-sm text-muted-foreground">このページにはリンクがありません。</p>
                  )}
                  <Pagination
                    basePath="/bookmarks"
                    params={crawledPaginationParams}
                    page={crawledPage}
                    hasNext={crawled.total > crawledPage * PER_PAGE}
                    pageParam="crawledPage"
                  />
                </section>
              )}
            </div>
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <SearchX aria-hidden />
                </EmptyMedia>
                <EmptyTitle>一致するリンクがありません</EmptyTitle>
                <EmptyDescription>キーワードやタグを変えて、もう一度お試しください。</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" asChild>
                  <Link href="/bookmarks">検索条件を解除</Link>
                </Button>
              </EmptyContent>
            </Empty>
          )}
        </BookmarkFilters>
      )}
    </div>
  );
}
