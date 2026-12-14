"use client";

import { Pencil } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { LikeButton } from "./LikeButton";
import { PageActions } from "./PageActions";
import type { PageFormValues } from "./PageForm";
import { PageTitle } from "./PageTitle";

const PageForm = dynamic(() => import("./PageForm").then((m) => m.PageForm), {
  loading: () => <div className="py-8 text-sm text-muted-foreground">エディタを読み込み中...</div>,
});

/** 記事の閲覧と、同じレイアウトのままシームレスに切り替わるインライン編集をまとめる */
export function PageDetail({
  pageId,
  title,
  renderedBody,
  initialForm,
  tagSuggestions,
  editable,
  likes,
  canLike,
  breadcrumbs,
  metaItems,
  tagsNode,
  tocNode,
  backlinksNode,
}: {
  pageId: number;
  title: string;
  renderedBody: ReactNode;
  initialForm: PageFormValues;
  tagSuggestions: string[];
  editable: boolean;
  likes: { count: number; liked: boolean };
  canLike: boolean;
  breadcrumbs?: ReactNode;
  metaItems: ReactNode;
  tagsNode: ReactNode;
  tocNode?: ReactNode;
  backlinksNode?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);

  // 「e」キーで編集モードに入る（入力欄にフォーカス中は反応しない）
  useEffect(() => {
    if (!editable || editing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "e" || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      event.preventDefault();
      setEditing(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [editable, editing]);

  const onBodyDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!editable) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("a, button, input, summary, pre, code")) return;
    setEditing(true);
  };

  if (editing && editable) {
    return (
      <article className="page">
        <PageForm
          variant="inline"
          pageId={pageId}
          initial={initialForm}
          tagSuggestions={tagSuggestions}
          cancelHref={`/pages/${pageId}`}
          breadcrumbs={breadcrumbs}
          meta={metaItems}
          toc={tocNode}
          afterBody={backlinksNode}
          onExit={() => setEditing(false)}
        />
      </article>
    );
  }

  return (
    <article className="page">
      <header className="mb-4 grid gap-2">
        {(breadcrumbs || metaItems) && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <div>{breadcrumbs}</div>
            {metaItems && <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1">{metaItems}</div>}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <PageTitle>{title}</PageTitle>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <LikeButton pageId={pageId} initial={likes} canLike={canLike} />
            {editable && (
              <Button type="button" variant="outline" onClick={() => setEditing(true)} className="max-md:size-11 max-md:px-0">
                <Pencil aria-hidden />
                <span className="max-md:sr-only">編集</span>
              </Button>
            )}
            <PageActions pageId={pageId} title={title} editable={editable} />
          </div>
        </div>
        {tagsNode && <div className="flex flex-wrap items-center">{tagsNode}</div>}
      </header>

      <div className={tocNode ? "md:grid md:grid-cols-[minmax(0,1fr)_15rem] md:gap-8" : undefined}>
        {tocNode && <div className="md:col-start-2 md:row-start-1">{tocNode}</div>}
        <div className={tocNode ? "min-w-0 md:col-start-1 md:row-start-1" : undefined}>
          <div onDoubleClick={onBodyDoubleClick}>{renderedBody}</div>
          {backlinksNode}
        </div>
      </div>
    </article>
  );
}
