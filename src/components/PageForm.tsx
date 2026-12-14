"use client";

import { Info, Paperclip, Save, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { savePageAction } from "@/actions/pages";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { PAGE_POSITION_PLACEHOLDER, type FormState } from "@/lib/form";
import { isPageDirty, type PageDraftBaseline } from "@/lib/page-draft";
import { frontMatterTags, joinFrontMatter, setFrontMatterTags, splitFrontMatter, stripFrontMatter } from "@/lib/front-matter";
import { uploadFile } from "@/lib/upload-client";
import { cn } from "@/lib/utils";
import { FormErrors } from "./FormErrors";
import { MarkdownEditor, type MarkdownEditorHandle } from "./MarkdownEditor";
import { TagPicker } from "./TagPicker";

export interface PageFormValues {
  title: string;
  body: string;
  folderId: string;
  position: string;
  tags: string;
  lockVersion: number;
}

const MAX_TITLE = 200;

export function PageForm({
  pageId,
  initial,
  tagSuggestions,
  cancelHref,
  variant = "standalone",
  breadcrumbs,
  meta,
  toc,
  afterBody,
  onExit,
}: {
  pageId: number | null;
  initial: PageFormValues;
  tagSuggestions: string[];
  cancelHref: string;
  /** "inline" は記事閲覧画面（/pages/[id]）のレイアウトをそのまま引き継いでシームレスに編集する */
  variant?: "standalone" | "inline";
  breadcrumbs?: ReactNode;
  meta?: ReactNode;
  toc?: ReactNode;
  afterBody?: ReactNode;
  onExit?: () => void;
}) {
  const inline = variant === "inline";
  const [currentPageId, setCurrentPageId] = useState(pageId);
  const [baseline, setBaseline] = useState<PageDraftBaseline>({
    title: initial.title,
    body: initial.body,
    folderId: initial.folderId,
    position: initial.position,
    tags: initial.tags,
  });
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [folderId, setFolderId] = useState(initial.folderId);
  const [position, setPosition] = useState(initial.position);
  // タグは本文先頭の front matter（Obsidian 互換 YAML）が正。エディタ本文には生の YAML を出さず、上のタグ欄で扱う
  const tagNames = frontMatterTags(body) ?? [];
  const tags = tagNames.join(", ");
  const editorBody = stripFrontMatter(body);
  const onEditorChange = (nextContent: string) => {
    setBody((prev) => {
      if (splitFrontMatter(nextContent).yaml !== null) return nextContent;
      const { yaml } = splitFrontMatter(prev);
      return joinFrontMatter(yaml, nextContent);
    });
  };
  const [summary, setSummary] = useState("");
  const [bump, setBump] = useState("patch");
  // 要約・表示順・版番号は保存のときにダイアログで聞く（「保存」ボタンも Ctrl / ⌘ + S も同じ流れ）
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  // 未保存の変更がある状態で離脱しようとしたときの行き先（入っている間は確認ダイアログを出す）
  const [pendingExit, setPendingExit] = useState<{ kind: "href"; href: string } | { kind: "exit" } | null>(null);
  const router = useRouter();
  const allowLeaveRef = useRef(false);
  const [lockVersion, setLockVersion] = useState(initial.lockVersion);
  const [conflictDismissed, setConflictDismissed] = useState(false);
  const [state, action, pending] = useActionState(async (prev: FormState, data: FormData) => {
    const submitted: PageDraftBaseline & { summary: string } = {
      title: String(data.get("title") ?? ""),
      body: String(data.get("body") ?? ""),
      folderId: String(data.get("folderId") ?? ""),
      position: String(data.get("position") ?? ""),
      tags: String(data.get("tags") ?? ""),
      summary: String(data.get("summary") ?? ""),
    };
    const result = await savePageAction(prev, data);
    if (!result.errors?.length && !result.conflict && result.saved) {
      setCurrentPageId(result.saved.id);
      setLockVersion(result.saved.lockVersion);
      setBaseline({
        title: submitted.title,
        body: submitted.body,
        folderId: submitted.folderId,
        position: submitted.position,
        tags: submitted.tags,
      });
      setSummary((prevSummary) => (prevSummary === submitted.summary ? "" : prevSummary));
      if (result.notice) toast.success(result.notice);
      onExit?.();
    }
    return result;
  }, {});

  const [dragOver, setDragOver] = useState(false);
  const [hintOpen, setHintOpen] = useState(false);
  const [uploadingCount, setUploadingCount] = useState(0);
  const uploading = uploadingCount > 0;

  const formRef = useRef<HTMLFormElement>(null);
  const staySubmitRef = useRef<HTMLButtonElement>(null);
  const editorRef = useRef<MarkdownEditorHandle>(null);

  // 閲覧画面からインライン編集に入ったときは、すぐ本文を書き始められるようフォーカスを移す
  useEffect(() => {
    if (!inline || !initial.title) return;
    const frame = requestAnimationFrame(() => editorRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [inline, initial.title]);

  const dirty = isPageDirty({ title, body, folderId, position, tags, summary }, baseline);

  // 保存のたびに新しい競合が返ってきたら、閉じた警告をもう一度出す（描画中に前回の値と比べて更新する）
  const [seenConflict, setSeenConflict] = useState(state.conflict);
  if (state.conflict !== seenConflict) {
    setSeenConflict(state.conflict);
    setConflictDismissed(false);
  }

  // 未保存の変更がある状態での離脱（タブを閉じる・別ページへの移動）に確認を出す
  useEffect(() => {
    if (!dirty || pending) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (allowLeaveRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const onClick = (event: MouseEvent) => {
      if (allowLeaveRef.current) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.origin !== location.origin || anchor.hasAttribute("download")) return;
      if (anchor.pathname === location.pathname && anchor.search === location.search) return;
      event.preventDefault();
      event.stopPropagation();
      setPendingExit({ kind: "href", href: `${anchor.pathname}${anchor.search}${anchor.hash}` });
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, pending]);

  const requestExit = () => {
    if (!onExit) return;
    if (dirty && !pending) setPendingExit({ kind: "exit" });
    else onExit();
  };

  const confirmLeave = () => {
    if (!pendingExit) return;
    const target = pendingExit;
    setPendingExit(null);
    if (target.kind === "exit") {
      onExit?.();
      return;
    }
    allowLeaveRef.current = true;
    router.push(target.href);
  };

  const openSaveDialog = () => {
    if (uploading) {
      toast.error("ファイルのアップロードが完了してから保存してください。");
      return;
    }
    // タイトル未入力などは、ダイアログを開く前にその場で知らせる
    if (formRef.current?.reportValidity()) setSaveDialogOpen(true);
  };

  // 保存してもこの画面に留まり、続けて編集できる
  const confirmSave = () => {
    if (uploading) {
      toast.error("ファイルのアップロードが完了してから保存してください。");
      return;
    }
    setSaveDialogOpen(false);
    formRef.current?.requestSubmit(staySubmitRef.current);
  };

  // Ctrl / ⌘ + S は「保存」ボタンと同じ（ダイアログを開く。開いているときは保存する）
  const saveHandlersRef = useRef({ pending, saveDialogOpen, openSaveDialog, confirmSave });
  useEffect(() => {
    saveHandlersRef.current = { pending, saveDialogOpen, openSaveDialog, confirmSave };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        const { pending: isPending, saveDialogOpen: isOpen, openSaveDialog: open, confirmSave: save } = saveHandlersRef.current;
        if (event.repeat || isPending) return;
        if (isOpen) save();
        else open();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const uploadFiles = async (files: File[]) => {
    if (!files.length) return;
    setUploadingCount((c) => c + files.length);
    // 続けて貼り付けると同じ名前（image.png など）になるので、目印は毎回違うものにする
    const batch = Date.now().toString(36);
    const entries = files.map((file, idx) => ({
      file,
      placeholder: `<!-- ${file.name} をアップロード中... (${batch}-${idx + 1}) -->`,
    }));
    editorRef.current?.insertBlock(entries.map((e) => e.placeholder).join("\n"));
    for (const { file, placeholder } of entries) {
      let replacement = "";
      try {
        const response = await uploadFile(file);
        const json = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(json.error ?? response.statusText);
        replacement = json.markdown;
      } catch (error) {
        toast.error(`${file.name} のアップロードに失敗しました: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        setUploadingCount((c) => Math.max(0, c - 1));
      }
      setBody((prev) =>
        prev.replace(`${placeholder}\n`, () => (replacement ? `${replacement}\n` : "")).replace(placeholder, () => replacement),
      );
    }
  };

  const loadLatest = () => {
    const latest = state.conflict?.latest;
    if (!latest) return;
    setTitle(latest.title);
    setBody(latest.body);
    setFolderId(latest.folderId);
    setPosition(latest.position);
    setSummary("");
    setLockVersion(latest.lockVersion);
    setBaseline({
      title: latest.title,
      body: latest.body,
      folderId: latest.folderId,
      position: latest.position,
      tags: (frontMatterTags(latest.body) ?? []).join(", "),
    });
    setConflictDismissed(true);
  };

  const actionButtons = (
    <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
      <TooltipProvider>
        <Tooltip open={hintOpen} onOpenChange={setHintOpen}>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="書き方のヒント"
              className="shrink-0 text-muted-foreground max-md:size-11"
              onClick={() => setHintOpen((o) => !o)}
            >
              <Info aria-hidden />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="end" className="grid max-w-xs gap-1 py-2 text-left leading-relaxed">
            <p>Markdown（GitHub 形式）対応</p>
            <p>[[ページ名]] / [[ページ名|表示名]] で Wiki リンク</p>
            <p>画像はドラッグ＆ドロップや貼り付けで添付</p>
            <p>Ctrl/⌘ + S で保存</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <Button variant="outline" asChild className="shrink-0 max-md:size-11 max-md:px-0">
        <label className="cursor-pointer" title="ファイル添付">
          <Paperclip aria-hidden />
          <span className="max-md:sr-only">ファイル添付</span>
          <input
            type="file"
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              void uploadFiles(files);
            }}
          />
        </label>
      </Button>
      {onExit ? (
        dirty || pending ? (
          <>
            <Button
              type="button"
              className="shrink-0 max-md:size-11 max-md:px-0"
              disabled={pending || uploading}
              aria-busy={pending || uploading}
              onClick={openSaveDialog}
            >
              {pending || uploading ? <Spinner aria-hidden /> : <Save aria-hidden />}
              <span className="max-md:sr-only">{pending ? "保存中..." : uploading ? "アップロード中..." : "保存"}</span>
            </Button>
            <Button type="button" variant="outline" className="shrink-0 max-md:size-11 max-md:px-0" disabled={pending} onClick={requestExit}>
              <X className="md:hidden" aria-hidden />
              <span className="max-md:sr-only">キャンセル</span>
            </Button>
          </>
        ) : (
          <Button type="button" variant="outline" className="shrink-0 max-md:size-11 max-md:px-0" onClick={requestExit}>
            <X className="md:hidden" aria-hidden />
            <span className="max-md:sr-only">閲覧に戻る</span>
          </Button>
        )
      ) : (
        <>
          <Button
            type="button"
            className="shrink-0 max-md:size-11 max-md:px-0"
            disabled={pending || uploading}
            aria-busy={pending || uploading}
            onClick={openSaveDialog}
          >
            {pending || uploading ? <Spinner aria-hidden /> : <Save aria-hidden />}
            <span className="max-md:sr-only">{pending ? "保存中..." : uploading ? "アップロード中..." : "保存"}</span>
          </Button>
          <Button variant="outline" className="shrink-0 max-md:size-11 max-md:px-0" asChild>
            <Link href={currentPageId !== null ? `/pages/${currentPageId}` : cancelHref}>
              <X className="md:hidden" aria-hidden />
              <span className="max-md:sr-only">キャンセル</span>
            </Link>
          </Button>
        </>
      )}
    </div>
  );

  const feedbackBanners = (
    <>
      {!(state.conflict && conflictDismissed) && <FormErrors errors={state.errors} />}
      {state.conflict && !conflictDismissed && (
        <Alert variant="destructive" className="shrink-0 gap-y-2">
          <TriangleAlert aria-hidden />
          <AlertTitle>あなたが保存しようとした本文（コピーして残しておけます）</AlertTitle>
          <AlertDescription className="w-full gap-3">
            <Textarea
              readOnly
              rows={8}
              aria-label="あなたが保存しようとした本文"
              value={state.conflict.yourBody}
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button type="button" variant="outline" onClick={loadLatest}>
              最新の内容を読み込む（この画面の編集内容は置き換わります）
            </Button>
          </AlertDescription>
        </Alert>
      )}
    </>
  );

  return (
    <form
      ref={formRef}
      action={action}
      className={inline ? "grid" : "grid max-md:flex max-md:min-h-0 max-md:flex-1 max-md:flex-col"}
      onKeyDown={(e) => {
        // 入力欄での Enter で誤って保存（ページ遷移）されないようにする（変換確定の Enter は妨げない）
        if (e.key === "Enter" && !e.nativeEvent.isComposing && e.target instanceof HTMLInputElement) {
          e.preventDefault();
        }
      }}
    >
      {currentPageId !== null && <input type="hidden" name="id" value={currentPageId} />}
      <input type="hidden" name="lockVersion" value={lockVersion} />
      {/* フォルダはここでは選ばない（新規作成時は作成ボタンのフォルダ、移動はサイドバーのドラッグ＆ドロップ） */}
      <input type="hidden" name="folderId" value={folderId} />

      {inline && <h1 className="sr-only">{title || "ページを編集"}</h1>}
      <header data-testid="editor-header" className="mb-4 grid shrink-0 gap-2">
        {(breadcrumbs || meta) && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <div>{breadcrumbs}</div>
            {meta && <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1">{meta}</div>}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-[12rem] flex-1">
            <Input
              id="title"
              name="title"
              aria-label="タイトル"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={MAX_TITLE}
              autoFocus={!initial.title}
              placeholder="新しいページ"
              className="h-auto w-full rounded-none border-0 border-b border-transparent bg-transparent px-0 py-0 text-2xl leading-tight font-bold tracking-tight shadow-none hover:border-border focus-visible:border-ring focus-visible:ring-0 md:text-2xl dark:bg-transparent"
            />
          </div>
          {actionButtons}
        </div>
        <div className="pt-0.5">
          <FieldLabel htmlFor="tags" className="sr-only">
            タグ
          </FieldLabel>
          <TagPicker
            id="tags"
            name="tags"
            value={tagNames}
            onChange={(next) => setBody((b) => setFrontMatterTags(b, next))}
            suggestions={tagSuggestions}
            compact
          />
        </div>
      </header>

      <div
        className={cn(
          toc ? "md:grid md:grid-cols-[minmax(0,1fr)_15rem] md:gap-8" : undefined,
          !inline && "max-md:flex max-md:min-h-0 max-md:flex-1 max-md:flex-col",
        )}
      >
        {toc && <div className="md:col-start-2 md:row-start-1">{toc}</div>}
        <div
          className={cn(
            "grid min-w-0 gap-3",
            toc && "md:col-start-1 md:row-start-1",
            !inline && "max-md:flex max-md:min-h-0 max-md:flex-1 max-md:flex-col",
          )}
        >
          {feedbackBanners}
          <input type="hidden" name="body" value={body} />
          <MarkdownEditor
            ref={editorRef}
            id="body"
            ariaLabel="本文（Markdown）"
            value={editorBody}
            onChange={onEditorChange}
            onFiles={(files) => void uploadFiles(files)}
            onDragActive={setDragOver}
            placeholder={"Markdown で記述できます。[[ページ名]] で他のページへリンク、画像はドラッグ＆ドロップや貼り付け（Ctrl/⌘ + V）で添付できます。"}
            className={cn(
              "min-h-[45vh] rounded-md bg-transparent text-[15px] [&_.cm-content]:p-0 [&_.cm-line]:px-0 [&_.cm-lp-hr]:after:inset-x-0 md:[&_.cm-scroller]:overflow-visible",
              !inline && "max-md:min-h-0 max-md:flex-1 max-md:basis-0 max-md:overflow-hidden",
              dragOver && "ring-2 ring-primary/50",
            )}
          />
          {afterBody}
        </div>
      </div>
      <input type="hidden" name="summary" value={summary} />
      <input type="hidden" name="position" value={position} />
      {currentPageId !== null && <input type="hidden" name="bump" value={bump} />}
      <Dialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>保存</DialogTitle>
            <DialogDescription>必要なら変更内容の要約や表示順を指定できます。</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="summary">変更内容の要約（任意）</FieldLabel>
            <Input
              id="summary"
              maxLength={200}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="例: 手順を追記"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="position">表示順</FieldLabel>
            <Input
              type="number"
              id="position"
              step={1}
              value={position}
              onChange={(e) => setPosition(e.target.value)}
              placeholder={PAGE_POSITION_PLACEHOLDER}
            />
            <FieldDescription>小さい数ほど先に並びます</FieldDescription>
          </Field>
          {currentPageId !== null && (
            <Field>
              <FieldLabel htmlFor="bump">版番号の上げ方</FieldLabel>
              <NativeSelect id="bump" value={bump} onChange={(e) => setBump(e.target.value)}>
                <NativeSelectOption value="patch">パッチ（0.1.0 → 0.1.1）: 誤字や小さな修正</NativeSelectOption>
                <NativeSelectOption value="minor">マイナー（0.1.0 → 0.2.0）: 内容の追加・更新</NativeSelectOption>
                <NativeSelectOption value="major">メジャー（0.1.0 → 1.0.0）: 大きな書き換え</NativeSelectOption>
              </NativeSelect>
            </Field>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                キャンセル
              </Button>
            </DialogClose>
            <Button type="button" onClick={confirmSave}>
              <Save aria-hidden />
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={pendingExit !== null} onOpenChange={(open) => !open && setPendingExit(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>保存していない変更があります</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingExit?.kind === "exit"
                ? "このまま閲覧モードに戻りますか？保存していない変更は破棄されます。"
                : "このままページを離れますか？保存していない変更は破棄されます。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>編集を続ける</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmLeave}>
              {pendingExit?.kind === "exit" ? "閲覧に戻る" : "ページを離れる"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <button ref={staySubmitRef} type="submit" name="stay" value="1" hidden aria-hidden="true" tabIndex={-1} />
    </form>
  );
}
