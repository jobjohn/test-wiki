import { BookmarkPlus, ExternalLink, FileText, Tag as TagIcon } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemSeparator, ItemTitle } from "@/components/ui/item";
import { displayDomain } from "@/lib/bookmark-utils";
import { BookmarkDialog } from "./BookmarkDialog";
import { Favicon } from "./Favicon";

export interface CrawledLinkListItem {
  url: string;
  normalizedUrl: string;
  title: string;
  pages: { id: number; title: string }[];
  tags: { id: number; name: string }[];
}

/** Markdown ページから自動収集した外部リンクの一覧。ワンクリックで正式なリンク集へ登録もできる */
export function CrawledLinkList({
  links,
  tagSuggestions,
  editable,
}: {
  links: CrawledLinkListItem[];
  tagSuggestions: string[];
  editable: boolean;
}) {
  return (
    <ItemGroup>
      {links.map((link, i) => (
        <Fragment key={link.normalizedUrl}>
          {i > 0 && <ItemSeparator />}
          <Item role="listitem" size="sm" className="items-start px-0">
            <ItemMedia variant="icon">
              <Favicon src={null} />
            </ItemMedia>
            <ItemContent className="min-w-0">
              <ItemTitle className="flex-wrap">
                <Button variant="link" asChild className="h-auto p-0 whitespace-normal">
                  <a href={link.url} target="_blank" rel="noopener noreferrer">
                    {link.title}
                  </a>
                </Button>
                {link.tags.length > 0 && (
                  <span className="inline-flex flex-wrap gap-1.5">
                    {link.tags.map((tag) => (
                      <Badge key={tag.id} variant="highlight" asChild>
                        <Link href={`/bookmarks?tag=${encodeURIComponent(tag.name)}`}>
                          <TagIcon aria-hidden />
                          {tag.name}
                        </Link>
                      </Badge>
                    ))}
                  </span>
                )}
              </ItemTitle>
              <ItemDescription className="break-all">{displayDomain(link.url)}</ItemDescription>
              <ItemDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>記載ページ:</span>
                {link.pages.map((page) => (
                  <Link key={page.id} href={`/pages/${page.id}`} className="inline-flex items-center gap-1 underline-offset-4 hover:text-foreground hover:underline">
                    <FileText className="size-3 shrink-0" aria-hidden />
                    {page.title}
                  </Link>
                ))}
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button variant="ghost" size="icon-sm" asChild>
                <a href={link.url} target="_blank" rel="noopener noreferrer" aria-label={`「${link.title}」を新しいタブで開く`}>
                  <ExternalLink aria-hidden />
                </a>
              </Button>
              {editable && (
                <BookmarkDialog
                  initial={{
                    id: null,
                    url: link.url,
                    title: link.title,
                    descriptionMd: "",
                    tags: link.tags.map((t) => t.name),
                    faviconUrl: null,
                  }}
                  tagSuggestions={tagSuggestions}
                  trigger={
                    <Button variant="outline" size="icon-sm" aria-label={`「${link.title}」をリンク集に登録`} title="リンク集に登録">
                      <BookmarkPlus aria-hidden />
                    </Button>
                  }
                />
              )}
            </ItemActions>
          </Item>
        </Fragment>
      ))}
    </ItemGroup>
  );
}
