"use client";

import { BookOpen } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Flash } from "@/lib/flash";
import { FlashBanner } from "./FlashBanner";
import { Sidebar, type ShellUser, type TreeData } from "./Sidebar";

export type { ShellUser };

export function ShellFrame({
  wikiName,
  user,
  tree,
  flash,
  sidebarOpen = true,
  sidebarWidth,
  children,
}: {
  wikiName: string;
  user: ShellUser | null;
  tree: TreeData | null;
  flash: Flash | null;
  sidebarOpen?: boolean;
  sidebarWidth?: number;
  children: ReactNode;
}) {
  return (
    <TooltipProvider>
      <SidebarProvider defaultOpen={sidebarOpen} defaultWidth={sidebarWidth} className="[--header-height:3.5rem] md:[--header-height:0px]">
        {/* キーボード操作で、サイドバーを飛ばして本文へ移れるようにする（フォーカスしたときだけ見える） */}
        <a
          href="#main-content"
          className="sr-only rounded-md bg-background px-3 py-2 text-sm font-medium shadow-md ring-2 ring-ring focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
        >
          本文へスキップ
        </a>

        <Sidebar wikiName={wikiName} user={user} tree={tree} canEdit={!!user?.canEdit} loggedIn={!!user} />

        <div className="flex min-w-0 flex-1 flex-col">
          {/* 狭い画面ではサイドバーがドロワーになるため、開くための最小限のバーだけ上に残す */}
          <header className="sticky top-0 z-30 flex h-(--header-height) items-center gap-2 border-b bg-background px-3 md:hidden print:hidden">
            <SidebarTrigger className="size-11" />
            <Button variant="ghost" asChild className="min-w-0">
              <Link href="/" aria-label={wikiName}>
                <BookOpen aria-hidden />
                <span className="truncate">{wikiName}</span>
              </Link>
            </Button>
          </header>

          <SidebarInset
            id="main-content"
            tabIndex={-1}
            className="group/main min-w-0 px-4 pt-6 pb-16 outline-none has-data-[full-bleed]:p-0 md:px-10 md:pt-8"
          >
            <FlashBanner flash={flash} />
            <div className="mx-auto w-full max-w-5xl group-has-data-[full-bleed]/main:max-w-none">{children}</div>
          </SidebarInset>
        </div>
      </SidebarProvider>
    </TooltipProvider>
  );
}
