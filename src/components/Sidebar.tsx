"use client";

import {
  BookOpen,
  Bookmark,
  ChevronRight,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  History,
  House,
  Kanban,
  LogIn,
  Paperclip,
  Pencil,
  Search,
  Settings,
  Tags,
  TextCursorInput,
  Trash2,
} from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState, type ComponentProps, type DragEvent, type FormEvent } from "react";
import { toast } from "sonner";
import { moveFolderAction } from "@/actions/folders";
import { movePageAction, renamePageAction, trashPageAction } from "@/actions/pages";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import {
  Sidebar as SidebarRoot,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserMenu } from "./UserMenu";

export interface ShellUser {
  name: string;
  email: string;
  roleName: string;
  isAdmin: boolean;
  canEdit: boolean;
}

export interface TreeData {
  folders: { id: number; name: string; parentId: number | null }[];
  pages: { id: number; title: string; folderId: number | null }[];
}

function SidebarSearch() {
  const params = useSearchParams();
  const pathname = usePathname();
  const { open, setOpen, isMobile, setOpenMobile, state } = useSidebar();
  const inputRef = useRef<HTMLInputElement>(null);

  // 「/」キーで検索ボックスへ移動（サイドバーが閉じていれば開いてからフォーカスする）
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.closest("input, textarea, select, [contenteditable]");
      const dialogOpen = document.querySelector('[role="dialog"], [role="alertdialog"]');
      if (event.key === "/" && !typing && !dialogOpen && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        if (isMobile) {
          setOpenMobile(true);
          window.setTimeout(() => inputRef.current?.focus(), 50);
        } else if (!open) {
          setOpen(true);
          requestAnimationFrame(() => inputRef.current?.focus());
        } else {
          inputRef.current?.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isMobile, open, setOpen, setOpenMobile]);

  return (
    <>
      <Form action="/search" role="search" onSubmit={() => setOpenMobile(false)} className="group-data-[collapsible=icon]:hidden">
        <InputGroup className="bg-background">
          <InputGroupAddon>
            <Search aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            ref={inputRef}
            type="search"
            name="q"
            key={pathname === "/search" ? params.get("q") : "q"}
            defaultValue={pathname === "/search" ? (params.get("q") ?? "") : ""}
            placeholder="検索"
            aria-label="Wiki を検索"
          />
          <InputGroupAddon align="inline-end" className="max-md:hidden">
            <Kbd>/</Kbd>
          </InputGroupAddon>
        </InputGroup>
        <input type="hidden" name="go" value="1" />
      </Form>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Wiki を検索"
            className="hidden size-8 group-data-[collapsible=icon]:inline-flex"
            onClick={() => {
              setOpen(true);
              requestAnimationFrame(() => inputRef.current?.focus());
            }}
          >
            <Search aria-hidden />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="right" hidden={state !== "collapsed" || isMobile}>
          検索 (/)
        </TooltipContent>
      </Tooltip>
    </>
  );
}

type DragItem = { kind: "page" | "folder"; id: number };

// 作成ボタンを押したときの手応え（押している間だけ縮んで、色が付く）
const PRESS = "duration-100 active:scale-90 active:bg-sidebar-accent active:text-sidebar-accent-foreground";

const NAV = [
  { href: "/", label: "ホーム", icon: House, match: (p: string) => p === "/" },
  { href: "/changes", label: "最近の更新", icon: History, match: (p: string) => p.startsWith("/changes") },
  { href: "/tags", label: "タグ", icon: Tags, match: (p: string) => p.startsWith("/tags") },
  { href: "/uploads", label: "ファイル", icon: Paperclip, match: (p: string) => p.startsWith("/uploads") },
  // リンク集はログインしたユーザーだけに見せる
  { href: "/bookmarks", label: "リンク集", icon: Bookmark, match: (p: string) => p.startsWith("/bookmarks"), loggedInOnly: true },
  { href: "/boards", label: "タスクボード", icon: Kanban, match: (p: string) => p === "/boards" || p.startsWith("/boards/"), loggedInOnly: true },
  // ゴミ箱は編集できるユーザーだけに見せる
  { href: "/trash", label: "ゴミ箱", icon: Trash2, match: (p: string) => p.startsWith("/trash"), editOnly: true },
];

/** サイドバー（ナビゲーションと、フォルダ・ページのツリー）。PC では右端のドラッグで幅を変え、閉じるとアイコン表示になる。スマートフォンではシートとして開く */
export function Sidebar({
  wikiName,
  user,
  tree,
  canEdit,
  loggedIn = canEdit,
  ...props
}: {
  wikiName?: string;
  user?: ShellUser | null;
  tree: TreeData | null;
  canEdit: boolean;
  loggedIn?: boolean;
} & ComponentProps<typeof SidebarRoot>) {
  const pathname = usePathname();
  const router = useRouter();
  const { setOpenMobile, state, isMobile } = useSidebar();
  // 別の画面へ移動したら、スマートフォンのメニューを閉じる
  useEffect(() => setOpenMobile(false), [pathname, setOpenMobile]);

  // ページ右クリックメニューからの「タイトル変更」「削除」用ダイアログ状態
  const [renameTarget, setRenameTarget] = useState<{ id: number; title: string } | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renamePending, setRenamePending] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; title: string } | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const openRename = (page: { id: number; title: string }) => {
    setRenameTarget(page);
    setRenameValue(page.title);
    setRenameError(null);
  };

  const submitRename = async (event: FormEvent) => {
    event.preventDefault();
    if (!renameTarget || renamePending) return;
    setRenamePending(true);
    setRenameError(null);
    try {
      const result = await renamePageAction(renameTarget.id, renameValue);
      if (result.error) {
        setRenameError(result.error);
      } else {
        setRenameTarget(null);
        if (result.notice) toast.success(result.notice);
      }
    } catch {
      setRenameError("タイトルを変更できませんでした。通信状況を確認してもう一度お試しください。");
    } finally {
      setRenamePending(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deletePending) return;
    const target = deleteTarget;
    setDeletePending(true);
    try {
      const result = await trashPageAction(target.id);
      if (result.error) {
        toast.error(result.error);
      } else {
        setDeleteTarget(null);
        if (result.notice) toast.success(result.notice);
        if (current.pageId === target.id) router.push(result.fallbackHref ?? "/");
      }
    } catch {
      toast.error("ページを削除できませんでした。通信状況を確認してもう一度お試しください。");
    } finally {
      setDeletePending(false);
    }
  };

  const { folderChildren, pagesByFolder, parentOf, pageFolderOf } = useMemo(() => {
    const folderChildren = new Map<number | null, TreeData["folders"]>();
    const pagesByFolder = new Map<number | null, TreeData["pages"]>();
    const parentOf = new Map<number, number | null>();
    const pageFolderOf = new Map<number, number | null>();
    for (const f of tree?.folders ?? []) {
      const list = folderChildren.get(f.parentId);
      if (list) list.push(f);
      else folderChildren.set(f.parentId, [f]);
      parentOf.set(f.id, f.parentId);
    }
    for (const p of tree?.pages ?? []) {
      const list = pagesByFolder.get(p.folderId);
      if (list) list.push(p);
      else pagesByFolder.set(p.folderId, [p]);
      pageFolderOf.set(p.id, p.folderId);
    }
    return { folderChildren, pagesByFolder, parentOf, pageFolderOf };
  }, [tree]);

  // 現在開いているページ / フォルダ（新規作成画面の /pages/new などは含めない）
  const currentPageId = /^\/pages\/(\d+)(\/|$)/.exec(pathname)?.[1];
  const currentFolderId = /^\/folders\/(\d+)(\/|$)/.exec(pathname)?.[1];
  const current = useMemo(() => {
    const pageId = currentPageId ? Number(currentPageId) : null;
    const folderId = currentFolderId ? Number(currentFolderId) : null;
    const startFolder = folderId ?? (pageId !== null ? (pageFolderOf.get(pageId) ?? null) : null);
    const ancestors: number[] = [];
    for (let id = startFolder, guard = 0; id !== null && guard < 100; id = parentOf.get(id) ?? null, guard++) ancestors.push(id);
    return { pageId, folderId, activeFolderId: startFolder, ancestors };
  }, [currentPageId, currentFolderId, pageFolderOf, parentOf]);

  const [expanded, setExpanded] = useState<Set<number>>(() => new Set(current.ancestors));
  // 別のページへ移動したら、そのページを含むフォルダを開く（手動で閉じたフォルダが再検証で勝手に開き直さないよう、遷移先キーで比較する）
  const routeKey = `${current.pageId ?? ""}:${current.folderId ?? ""}`;
  const [seenRouteKey, setSeenRouteKey] = useState(routeKey);
  if (routeKey !== seenRouteKey) {
    setSeenRouteKey(routeKey);
    if (!current.ancestors.every((id) => expanded.has(id))) setExpanded(new Set([...expanded, ...current.ancestors]));
  }

  const setOpen = (id: number, open: boolean) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });

  // ---- ドラッグ＆ドロップでの移動（編集できるユーザーだけ。移動先 null はトップ） ----
  // クリック時のわずかな指ズレで誤移動しないよう、一定距離以上動かしてからドロップ先を有効にする（一度超えたらそのドラッグ中は有効を維持する）
  const MIN_DRAG_DISTANCE = 12;
  const [dragging, setDragging] = useState<DragItem | null>(null);
  const [dropTarget, setDropTarget] = useState<number | null | undefined>(undefined);
  const dragOriginRef = useRef<{ x: number; y: number } | null>(null);
  const dragActivatedRef = useRef(false);
  const movingRef = useRef(false);

  const hasDraggedEnough = (e: DragEvent) => {
    if (dragActivatedRef.current) return true;
    const origin = dragOriginRef.current;
    if (!origin) return true;
    if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) >= MIN_DRAG_DISTANCE) {
      dragActivatedRef.current = true;
      return true;
    }
    return false;
  };

  const canDrop = (item: DragItem | null, target: number | null) => {
    if (!item) return false;
    if (item.kind === "page") return (pageFolderOf.get(item.id) ?? null) !== target;
    if ((parentOf.get(item.id) ?? null) === target) return false;
    // 自分自身やサブフォルダの中へは入れられない
    for (let id = target, guard = 0; id !== null && guard < 100; id = parentOf.get(id) ?? null, guard++) if (id === item.id) return false;
    return true;
  };

  const endDrag = () => {
    setDragging(null);
    setDropTarget(undefined);
    dragOriginRef.current = null;
    dragActivatedRef.current = false;
  };

  const move = async (item: DragItem, target: number | null) => {
    if (movingRef.current) return;
    movingRef.current = true;
    try {
      const result = item.kind === "page" ? await movePageAction(item.id, target) : await moveFolderAction(item.id, target);
      if (result.error) toast.error(`移動できませんでした: ${result.error}`);
      else if (target !== null) setOpen(target, true);
    } catch {
      toast.error("移動できませんでした。通信状況を確認してもう一度お試しください。");
    } finally {
      movingRef.current = false;
    }
  };

  const dragProps = (item: DragItem) =>
    canEdit
      ? {
          draggable: true,
          onDragStart: (e: DragEvent) => {
            e.stopPropagation();
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("application/x-wiki-drag", `${item.kind}:${item.id}`);
            dragOriginRef.current = { x: e.clientX, y: e.clientY };
            dragActivatedRef.current = false;
            setDragging(item);
          },
          onDragEnd: endDrag,
        }
      : {};

  const dropProps = (target: number | null) =>
    canEdit
      ? {
          "data-drop-target": dropTarget === target || undefined,
          onDragOver: (e: DragEvent) => {
            if (!canDrop(dragging, target) || !hasDraggedEnough(e)) {
              setDropTarget((t) => (t === target ? undefined : t));
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = "move";
            setDropTarget(target);
          },
          onDragLeave: (e: DragEvent) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget((t) => (t === target ? undefined : t));
          },
          onDrop: (e: DragEvent) => {
            if (!canDrop(dragging, target) || !hasDraggedEnough(e)) {
              endDrag();
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            const item = dragging!;
            endDrag();
            void move(item, target);
          },
        }
      : {};

  const renderItems = (parentId: number | null) => (
    <>
      {(folderChildren.get(parentId) ?? []).map((folder) => {
        const open = expanded.has(folder.id);
        const active = current.folderId === folder.id;
        return (
          <Collapsible key={`f${folder.id}`} asChild open={open} onOpenChange={(value) => setOpen(folder.id, value)}>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={active}
                {...dropProps(folder.id)}
                className="data-drop-target:bg-sidebar-accent data-drop-target:ring-2 data-drop-target:ring-sidebar-ring"
              >
                <Link href={`/folders/${folder.id}`} aria-current={active ? "page" : undefined} {...dragProps({ kind: "folder", id: folder.id })}>
                  {open ? <FolderOpen aria-hidden /> : <Folder aria-hidden />}
                  <span>{folder.name}</span>
                </Link>
              </SidebarMenuButton>
              <CollapsibleTrigger asChild>
                <SidebarMenuAction className="data-[state=open]:rotate-90" aria-label={`${folder.name}を${open ? "閉じる" : "開く"}`}>
                  <ChevronRight aria-hidden />
                </SidebarMenuAction>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <SidebarMenuSub className="mr-0 pr-0">{renderItems(folder.id)}</SidebarMenuSub>
              </CollapsibleContent>
            </SidebarMenuItem>
          </Collapsible>
        );
      })}
      {(pagesByFolder.get(parentId) ?? []).map((page) => {
        const active = current.pageId === page.id;
        const button = (
          <SidebarMenuButton asChild isActive={active}>
            <Link href={`/pages/${page.id}`} aria-current={active ? "page" : undefined} {...dragProps({ kind: "page", id: page.id })}>
              <FileText aria-hidden />
              <span>{page.title}</span>
            </Link>
          </SidebarMenuButton>
        );
        return (
          <SidebarMenuItem key={`p${page.id}`}>
            {canEdit ? (
              <ContextMenu>
                <ContextMenuTrigger asChild>{button}</ContextMenuTrigger>
                <ContextMenuContent>
                  <ContextMenuItem
                    onSelect={() => {
                      setOpenMobile(false);
                      router.push(`/pages/${page.id}/edit`);
                    }}
                  >
                    <Pencil aria-hidden />
                    編集
                  </ContextMenuItem>
                  <ContextMenuItem onSelect={() => openRename(page)}>
                    <TextCursorInput aria-hidden />
                    タイトル変更
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem variant="destructive" onSelect={() => setDeleteTarget(page)}>
                    <Trash2 aria-hidden />
                    削除
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            ) : (
              button
            )}
          </SidebarMenuItem>
        );
      })}
    </>
  );

  const hasContent = (folderChildren.get(null)?.length ?? 0) + (pagesByFolder.get(null)?.length ?? 0) > 0;

  return (
    <SidebarRoot collapsible="icon" {...props}>
      {wikiName !== undefined && (
        <SidebarHeader className="border-b border-sidebar-border">
          <div className="flex items-center justify-between gap-1 group-data-[collapsible=icon]:flex-col">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  asChild
                  className="min-w-0 justify-start px-2 font-semibold group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
                >
                  <Link href="/" aria-label={wikiName}>
                    <BookOpen className="shrink-0" aria-hidden />
                    <span className="truncate group-data-[collapsible=icon]:hidden">{wikiName}</span>
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right" hidden={state !== "collapsed" || isMobile}>
                {wikiName}
              </TooltipContent>
            </Tooltip>
            <SidebarTrigger className="size-8 shrink-0 max-md:size-11" />
          </div>

          <Suspense fallback={<div className="h-8 group-data-[collapsible=icon]:hidden" />}>
            <SidebarSearch />
          </Suspense>
        </SidebarHeader>
      )}
      <nav aria-label="サイドバー" className="flex min-h-0 flex-1 flex-col">
        <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV.filter((item) => (canEdit || !("editOnly" in item)) && (loggedIn || !("loggedInOnly" in item))).map(({ href, label, icon: Icon, match }) => (
                <SidebarMenuItem key={href}>
                  <SidebarMenuButton asChild isActive={match(pathname)} tooltip={label}>
                    <Link href={href} aria-current={match(pathname) ? "page" : undefined}>
                      <Icon aria-hidden />
                      <span>{label}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* アイコン表示ではツリーを隠す（フォルダ・ページのアイコンだけでは区別がつかない） */}
        <SidebarGroup className="group-data-[collapsible=icon]:hidden">
          <SidebarGroupLabel
            {...dropProps(null)}
            data-drop-hint={canDrop(dragging, null) || undefined}
            className="rounded-md data-drop-hint:ring-1 data-drop-hint:ring-sidebar-ring/60 data-drop-target:bg-sidebar-accent data-drop-target:ring-2 data-drop-target:ring-sidebar-ring"
          >
            ページ
          </SidebarGroupLabel>
          {canEdit && (() => {
            const activeFolderName = current.activeFolderId !== null ? tree?.folders.find((f) => f.id === current.activeFolderId)?.name : null;
            const newFolderHref = current.activeFolderId !== null ? `/folders/new?parent_id=${current.activeFolderId}` : "/folders/new";
            const newPageHref = current.activeFolderId !== null ? `/pages/new?folder_id=${current.activeFolderId}` : "/pages/new";
            return (
              <>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <SidebarGroupAction asChild className={`max-md:right-14 md:right-10 ${PRESS}`}>
                      <Link href={newFolderHref} aria-label="新しいフォルダ">
                        <FolderPlus aria-hidden />
                      </Link>
                    </SidebarGroupAction>
                  </TooltipTrigger>
                  <TooltipContent>{activeFolderName ? `「${activeFolderName}」に新しいフォルダ` : "新しいフォルダ"}</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <SidebarGroupAction asChild className={PRESS}>
                      <Link href={newPageHref} aria-label="新しいページ">
                        <FilePlus aria-hidden />
                      </Link>
                    </SidebarGroupAction>
                  </TooltipTrigger>
                  <TooltipContent>{activeFolderName ? `「${activeFolderName}」に新しいページ` : "新しいページ"}</TooltipContent>
                </Tooltip>
              </>
            );
          })()}
          <SidebarGroupContent>
            {hasContent ? (
              <SidebarMenu>{renderItems(null)}</SidebarMenu>
            ) : (
              <p className="px-2 text-sm text-muted-foreground">まだページがありません。</p>
            )}
          </SidebarGroupContent>
        </SidebarGroup>
        </SidebarContent>
      </nav>
      {user !== undefined && (
        <SidebarFooter className="border-t border-sidebar-border">
          {user ? (
            (() => {
              const isSettings = pathname.startsWith("/settings") || pathname.startsWith("/account") || pathname.startsWith("/users");
              return (
                <div className="flex items-center gap-1 group-data-[collapsible=icon]:flex-col">
                  <UserMenu sidebar name={user.name} email={user.email} roleName={user.roleName} />
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button variant={isSettings ? "secondary" : "ghost"} size="icon" asChild className="size-8 shrink-0 max-md:size-11">
                        <Link href={user.isAdmin ? "/settings" : "/account"} aria-label="設定" aria-current={isSettings ? "page" : undefined}>
                          <Settings aria-hidden />
                        </Link>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side={state === "collapsed" && !isMobile ? "right" : "top"}>設定</TooltipContent>
                  </Tooltip>
                </div>
              );
            })()
          ) : (
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton asChild tooltip="ログイン" className="max-md:min-h-11">
                  <Link href="/login">
                    <LogIn aria-hidden />
                    <span>ログイン</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          )}
        </SidebarFooter>
      )}
      <SidebarRail />
      <Dialog open={renameTarget !== null} onOpenChange={(open) => !open && !renamePending && setRenameTarget(null)}>
        <DialogContent>
          <form onSubmit={(e) => void submitRename(e)} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>タイトルを変更</DialogTitle>
              <DialogDescription>新しいページタイトルを入力してください。他ページからの Wiki リンクも合わせて更新されます。</DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor="sidebar-rename-title">タイトル</FieldLabel>
              <Input
                id="sidebar-rename-title"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                required
                maxLength={200}
                autoFocus
                aria-invalid={!!renameError}
                aria-describedby={renameError ? "sidebar-rename-error" : undefined}
                onFocus={(e) => e.currentTarget.select()}
              />
              {renameError && (
                <p id="sidebar-rename-error" role="alert" className="text-xs text-destructive">
                  {renameError}
                </p>
              )}
            </Field>
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={renamePending}>
                  キャンセル
                </Button>
              </DialogClose>
              <Button type="submit" disabled={renamePending}>
                {renamePending ? "変更中..." : "変更する"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && !deletePending && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ページをゴミ箱に移動しますか？</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget && `ページ「${deleteTarget.title}」をゴミ箱に移動します。変更履歴も一緒に移り、30 日以内ならゴミ箱から元に戻せます。`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletePending}>キャンセル</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deletePending}
              onClick={(event) => {
                event.preventDefault();
                void confirmDelete();
              }}
            >
              {deletePending ? "移動中..." : "削除する"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SidebarRoot>
  );
}
