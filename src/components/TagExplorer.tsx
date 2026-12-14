"use client";

import { ChevronDown, FileText, Folder, Layers, Tag, Tags as TagsIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { PageTitle } from "@/components/PageTitle";
import type { TagGraphData } from "@/components/TagGraph";

const TagGraph = dynamic(() => import("@/components/TagGraph").then((m) => m.TagGraph), { ssr: false });
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { tagHref } from "@/lib/front-matter";

export interface TagExplorerGroup {
  folderId: number | null;
  folderName: string;
  tags: { id: number; name: string; count: number }[];
  graph: TagGraphData;
}

const STORAGE_KEY = "wiki:tags:last-folder";
const storageListeners = new Set<() => void>();

function subscribeStorage(listener: () => void) {
  storageListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    storageListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function readStoredFolder(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredFolder(key: string) {
  try {
    window.localStorage.setItem(STORAGE_KEY, key);
  } catch {
    /* プライベートブラウジングなど localStorage が使えない環境は無視 */
  }
  for (const listener of storageListeners) listener();
}

const keyOfGroup = (folderId: number | null) => (folderId === null ? "root" : String(folderId));
const tagLink = (tagName: string, folderId: number | null) => `${tagHref(tagName)}?folder=${keyOfGroup(folderId)}`;

/** ルートフォルダ単位で 3D タググラフとタグ一覧を切り替えて表示する */
export function TagExplorer({
  groups,
  allGraph,
  initialFolder,
}: {
  groups: TagExplorerGroup[];
  allGraph: TagGraphData;
  initialFolder?: string;
}) {
  const isValidKey = (key: string | null | undefined): key is string =>
    !!key && ((key === "all" && groups.length > 1) || groups.some((g) => keyOfGroup(g.folderId) === key));

  const stored = useSyncExternalStore(subscribeStorage, readStoredFolder, () => null);
  const [picked, setPicked] = useState<string | null>(() => (isValidKey(initialFolder) ? initialFolder : null));
  const [seenInitialFolder, setSeenInitialFolder] = useState(initialFolder);
  if (initialFolder !== seenInitialFolder) {
    setSeenInitialFolder(initialFolder);
    setPicked(isValidKey(initialFolder) ? initialFolder : null);
  }

  // URL クエリ（?folder=...）で明示的に開いた場合も最後に開いたルートフォルダとして記憶する
  useEffect(() => {
    if (!initialFolder) return;
    const valid = (initialFolder === "all" && groups.length > 1) || groups.some((g) => keyOfGroup(g.folderId) === initialFolder);
    if (valid) writeStoredFolder(initialFolder);
  }, [initialFolder, groups]);

  const selected =
    (isValidKey(picked) ? picked : null) ??
    (isValidKey(stored) ? stored : null) ??
    (groups.length ? keyOfGroup(groups[0].folderId) : "all");

  const activeGroup = selected === "all" ? null : (groups.find((g) => keyOfGroup(g.folderId) === selected) ?? groups[0] ?? null);
  const activeGraph = activeGroup ? activeGroup.graph : allGraph;
  const ActiveIcon = activeGroup ? (activeGroup.folderId === null ? FileText : Folder) : Layers;

  const select = (key: string) => {
    setPicked(key);
    writeStoredFolder(key);
    const url = new URL(window.location.href);
    url.searchParams.set("folder", key);
    window.history.replaceState(null, "", url.pathname + url.search);
  };

  return (
    <div data-full-bleed="" className="relative h-[calc(100svh-var(--header-height))] w-full overflow-hidden">
      <TagGraph data={activeGraph} className="h-full min-h-0 rounded-none border-0 bg-transparent" />

      <div className="pointer-events-none absolute top-4 right-4 left-4 z-10 flex flex-wrap items-center gap-3 md:top-6 md:right-8 md:left-8">
        <PageTitle icon={TagsIcon}>タグ</PageTitle>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="sm" className="pointer-events-auto bg-background/80 shadow-xs backdrop-blur-sm">
              <span className="sr-only">ルートフォルダ: </span>
              <ActiveIcon aria-hidden />
              <span className="max-w-44 truncate">{activeGroup ? activeGroup.folderName : "すべて"}</span>
              {activeGroup && <span className="text-xs text-muted-foreground">{activeGroup.tags.length}</span>}
              <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-72 w-60 overflow-y-auto">
            <DropdownMenuLabel>ルートフォルダ</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup value={selected} onValueChange={select}>
              {groups.map((group) => {
                const key = keyOfGroup(group.folderId);
                const Icon = group.folderId === null ? FileText : Folder;
                return (
                  <DropdownMenuRadioItem key={key} value={key}>
                    <Icon aria-hidden />
                    <span className="flex-1 truncate">{group.folderName}</span>
                    <span className="text-xs text-muted-foreground">{group.tags.length}</span>
                  </DropdownMenuRadioItem>
                );
              })}
              {groups.length > 1 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuRadioItem value="all">
                    <Layers aria-hidden />
                    <span className="flex-1">すべて</span>
                  </DropdownMenuRadioItem>
                </>
              )}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 p-4 md:px-8 md:pb-6">
        {activeGroup ? (
          <div className="pointer-events-auto flex max-h-36 flex-wrap gap-2 overflow-y-auto">
            {activeGroup.tags.map((tag) => (
              <Badge key={tag.id} variant="highlight" asChild className="shadow-xs backdrop-blur-sm">
                <Link href={tagLink(tag.name, activeGroup.folderId)}>
                  <Tag aria-hidden />
                  {tag.name} {tag.count}
                </Link>
              </Badge>
            ))}
          </div>
        ) : (
          <div className="pointer-events-auto grid max-h-44 gap-2 overflow-y-auto">
            {groups.map((group) => {
              const Icon = group.folderId === null ? FileText : Folder;
              return (
                <div key={keyOfGroup(group.folderId)} className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-md bg-background/80 px-2 py-0.5 text-xs font-medium text-muted-foreground shadow-xs backdrop-blur-sm">
                    <Icon className="size-3 shrink-0" aria-hidden />
                    {group.folderName}
                  </span>
                  {group.tags.map((tag) => (
                    <Badge key={tag.id} variant="highlight" asChild className="shadow-xs backdrop-blur-sm">
                      <Link href={tagLink(tag.name, group.folderId)}>
                        <Tag aria-hidden />
                        {tag.name} {tag.count}
                      </Link>
                    </Badge>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
