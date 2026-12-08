"use client";

import { Eye, Paperclip, Pencil, Save, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useActionState, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { toast } from "sonner";
import { savePageAction } from "@/actions/pages";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { PAGE_POSITION_PLACEHOLDER, type FormState } from "@/lib/form";
import { clearPageDraft, isPageDirty, readPageDraftOffer, writePageDraft } from "@/lib/page-draft";
import { uploadFile } from "@/lib/upload-client";
import { FormErrors } from "./FormErrors";
import { SubmitButton } from "./SubmitButton";
import { Badge } from "@/components/ui/badge";

function subscribePageDraft() {
  return () => {};
}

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
  folders,
  tagSuggestions,
  cancelHref,
}: {
  pageId: number | null;
  initial: PageFormValues;
  folders: { id: number; label: string }[];
  tagSuggestions: string[];
  cancelHref: string;
}) {
  const skipDraftSave = useRef(false);
  const [state, action, pending] = useActionState(async (prev: FormState, data: FormData) => {
    // 保存に成功したら下書きを消す。失敗したときは、このあとまた書き戻す
    skipDraftSave.current = true;
    try {
      const result = await savePageAction(prev, data);
      if (result.errors?.length || result.conflict) skipDraftSave.current = false;
      else clearPageDraft(localStorage, pageId);
      return result;
    } catch (error) {
      if (isRedirectError(error)) clearPageDraft(localStorage, pageId);
      else skipDraftSave.current = false;
      throw error;
    }
  }, {});
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [folderId, setFolderId] = useState(initial.folderId);
  const [position, setPosition] = useState(initial.position);
  const [tags, setTags] = useState(initial.tags);
  const [summary, setSummary] = useState("");
  const [lockVersion, setLockVersion] = useState(initial.lockVersion);
  const [conflictDismissed, setConflictDismissed] = useState(false);

  const [tab, setTab] = useState<"write" | "preview">("write");
  const [previewHtml, setPreviewHtml] = useState("");
  const [previewState, setPreviewState] = useState<"idle" | "loading" | "error">("idle");
  const [dragOver, setDragOver] = useState(false);

  const formRef = useRef<HTMLFormElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewAbortRef = useRef<AbortController | null>(null);

  useEffect(() => () => previewAbortRef.current?.abort(), []);

  const dirty = isPageDirty({ title, body, folderId, position, tags, summary }, initial);

  // 保存のたびに新しい競合が返ってきたら、閉じた警告をもう一度出す（描画中に前回の値と比べて更新する）
  const [seenConflict, setSeenConflict] = useState(state.conflict);
  if (state.conflict !== seenConflict) {
    setSeenConflict(state.conflict);
    setConflictDismissed(false);
  }

  // 戻ったときに復元できるよう、保存済みの下書きを描画中に読む（サーバー描画では null）
  const storedDraft = useSyncExternalStore(
    subscribePageDraft,
    () => readPageDraftOffer(localStorage, pageId, initial),
    () => null,
  );
  const draftKey = pageId === null ? "new" : String(pageId);
  const [hiddenDraftKey, setHiddenDraftKey] = useState<string | null>(null);
  const draftOffer = hiddenDraftKey === draftKey ? null : storedDraft;

  useEffect(() => {
    if (!dirty || skipDraftSave.current) return;
    const save = () => {
      if (skipDraftSave.current) return;
      try {
        writePageDraft(localStorage, pageId, {
          title,
          body,
          folderId,
          position,
          tags,
          summary,
          savedAt: new Date().toISOString(),
        });
      } catch {
        // 容量不足やプライベートモードでも、編集自体は続ける
      }
    };
    const timer = window.setTimeout(save, 300);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") save();
    };
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [dirty, title, body, folderId, position, tags, summary, pageId]);

  const restoreDraft = () => {
    if (!draftOffer) return;
    setTitle(draftOffer.title);
    setBody(draftOffer.body);
    setFolderId(draftOffer.folderId);
    setPosition(draftOffer.position);
    setTags(draftOffer.tags);
    setSummary(draftOffer.summary);
    setHiddenDraftKey(draftKey);
  };

  const discardDraft = () => {
    try {
      clearPageDraft(localStorage, pageId);
    } catch {
      // 消せなくても、案内は閉じる
    }
    setHiddenDraftKey(draftKey);
  };

  // 未保存の変更がある状態での離脱（タブを閉じる・別ページへの移動）に確認を出す
  useEffect(() => {
    if (!dirty || pending) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const onClick = (event: MouseEvent) => {
      const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.origin !== location.origin || anchor.hasAttribute("download")) return;
      if (!window.confirm("保存していない変更があります。このページを離れますか？")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, pending]);

  // Ctrl / ⌘ + S で保存
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        formRef.current?.requestSubmit();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const insertText = (text: string) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? start;
    setBody((prev) => {
      const before = prev.slice(0, start);
      const prefix = before && !before.endsWith("\n") ? "\n" : "";
      return `${before}${prefix}${text}\n${prev.slice(end)}`;
    });
  };

  const showPreview = async () => {
    previewAbortRef.current?.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;
    setTab("preview");
    setPreviewState("loading");
    try {
      const response = await fetch("/api/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
        credentials: "same-origin",
        signal: controller.signal,
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error ?? response.statusText);
      }
      const json = (await response.json()) as { html: string };
      if (controller.signal.aborted) return;
      setPreviewHtml(json.html);
      setPreviewState("idle");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setPreviewState("error");
    }
  };

  const showWrite = () => {
    previewAbortRef.current?.abort();
    setTab("write");
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const uploadFiles = async (files: File[]) => {
    if (!files.length) return;
    const entries = files.map((file, idx) => ({
      file,
      placeholder: `<!-- ${file.name} をアップロード中... (${idx + 1}) -->`,
    }));
    insertText(entries.map((e) => e.placeholder).join("\n"));
    for (const { file, placeholder } of entries) {
      let replacement = "";
      try {
        const response = await uploadFile(file);
        const json = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(json.error ?? response.statusText);
        replacement = json.markdown;
      } catch (error) {
        toast.error(`${file.name} のアップロードに失敗しました: ${error instanceof Error ? error.message : String(error)}`);
      }
      setBody((prev) => prev.replace(`${placeholder}\n`, replacement ? `${replacement}\n` : "").replace(placeholder, replacement));
    }
  };

  const loadLatest = () => {
    const latest = state.conflict?.latest;
    if (!latest) return;
    setTitle(latest.title);
    setBody(latest.body);
    setTags(latest.tags);
    setFolderId(latest.folderId);
    setPosition(latest.position);
    setLockVersion(latest.lockVersion);
    setConflictDismissed(true);
  };

  return (
    <form ref={formRef} action={action} className="max-md:flex max-md:min-h-0 max-md:flex-1 max-md:flex-col">
      <FieldGroup className="max-md:min-h-0 max-md:flex-1 max-md:overflow-y-auto">
        <FormErrors errors={state.errors} />
        {draftOffer && (
          <Alert>
            <AlertTitle>未保存の下書きがあります</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center gap-2">
              <span>この端末に残っている編集内容を戻せます。</span>
              <Button type="button" onClick={restoreDraft}>
                下書きを復元
              </Button>
              <Button type="button" variant="outline" onClick={discardDraft}>
                破棄
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {state.conflict && !conflictDismissed && (
          <Alert variant="destructive" className="gap-y-2">
            <TriangleAlert aria-hidden />
            <AlertTitle>あなたが保存しようとした本文（コピーして残しておけます）</AlertTitle>
            <AlertDescription className="w-full gap-3">
              <Textarea readOnly rows={8} value={state.conflict.yourBody} onFocus={(e) => e.currentTarget.select()} />
              <Button type="button" variant="outline" onClick={loadLatest}>
                最新の内容を読み込む（この画面の編集内容は置き換わります）
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {pageId !== null && <input type="hidden" name="id" value={pageId} />}
        <input type="hidden" name="lockVersion" value={lockVersion} />

        <Field>
          <FieldLabel htmlFor="title">タイトル</FieldLabel>
          <Input
            id="title"
            name="title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={MAX_TITLE}
            autoFocus={!initial.title}
            placeholder="ページタイトル"
          />
        </Field>

        <div className="grid gap-5 md:grid-cols-[1fr_1fr_11rem]">
          <Field>
            <FieldLabel htmlFor="folderId">フォルダ</FieldLabel>
            <NativeSelect id="folderId" name="folderId" value={folderId} onChange={(e) => setFolderId(e.target.value)}>
              <NativeSelectOption value="">（トップ）</NativeSelectOption>
              {folders.map((f) => (
                <NativeSelectOption key={f.id} value={f.id}>
                  {f.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor="tags">タグ</FieldLabel>
            <Input
              id="tags"
              name="tags"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              list="tag-suggestions"
              placeholder="カンマ・空白区切り（例: 手順書, 開発）"
            />
            <datalist id="tag-suggestions">
              {tagSuggestions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </Field>
          <Field>
            <FieldLabel htmlFor="position">表示順</FieldLabel>
            <Input
              type="number"
              id="position"
              name="position"
              step={1}
              value={position}
              onChange={(e) => setPosition(e.target.value)}
              placeholder={PAGE_POSITION_PLACEHOLDER}
            />
            <FieldDescription>小さい数ほど先に並びます</FieldDescription>
          </Field>
        </div>

        <div className="grid gap-2 max-md:flex max-md:min-h-48 max-md:flex-1 max-md:flex-col">
          <Tabs value={tab} onValueChange={(v) => (v === "preview" ? void showPreview() : showWrite())} className="max-md:min-h-0 max-md:flex-1">
            <div className="flex items-center justify-between gap-2">
              <TabsList>
                <TabsTrigger value="write">
                  <Pencil aria-hidden />
                  編集
                </TabsTrigger>
                <TabsTrigger value="preview">
                  <Eye aria-hidden />
                  プレビュー
                </TabsTrigger>
              </TabsList>
              <Button variant="outline" size="sm" asChild>
                <label className="cursor-pointer">
                  <Paperclip aria-hidden />
                  ファイル添付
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
            </div>

            {/* 送信するため、編集欄は非表示のときも DOM に残す（forceMount） */}
            <TabsContent value="write" forceMount className="data-[state=inactive]:hidden max-md:flex max-md:min-h-0 max-md:flex-1 max-md:flex-col">
              <Textarea
                ref={textareaRef}
                id="body"
                name="body"
                aria-label="本文（Markdown）"
                rows={22}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={"Markdown で記述できます。\n[[ページ名]] で他のページへリンク、画像はドラッグ＆ドロップや貼り付けで添付できます。"}
                className="min-h-[26rem] max-md:min-h-0 max-md:flex-1 max-md:basis-0 max-md:resize-none max-md:field-sizing-fixed"
                onDragOver={(e) => {
                  if ([...e.dataTransfer.types].includes("Files")) {
                    e.preventDefault();
                    setDragOver(true);
                  }
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  setDragOver(false);
                  if (e.dataTransfer.files.length) {
                    e.preventDefault();
                    void uploadFiles([...e.dataTransfer.files]);
                  }
                }}
                onPaste={(e) => {
                  const files = [...e.clipboardData.files];
                  if (files.length) {
                    e.preventDefault();
                    void uploadFiles(files);
                  }
                }}
                onKeyDown={(e) => {
                  const el = e.currentTarget;
                  if (e.key === "Tab" && !e.shiftKey && !e.nativeEvent.isComposing && el.selectionStart === el.selectionEnd) {
                    e.preventDefault();
                    const pos = el.selectionStart;
                    setBody((prev) => `${prev.slice(0, pos)}  ${prev.slice(pos)}`);
                    requestAnimationFrame(() => el.setSelectionRange(pos + 2, pos + 2));
                  }
                }}
              />
            </TabsContent>
            <TabsContent value="preview" forceMount className="data-[state=inactive]:hidden max-md:flex max-md:min-h-0 max-md:flex-1 max-md:flex-col">
              <Card className="min-h-[26rem] max-md:min-h-0 max-md:flex-1 max-md:overflow-y-auto">
                <CardContent>
                  {previewState === "loading" && <p className="text-muted-foreground">プレビューを生成中...</p>}
                  {previewState === "error" && (
                    <Alert variant="destructive">
                      <AlertDescription>プレビューを表示できませんでした。</AlertDescription>
                    </Alert>
                  )}
                  {previewState === "idle" &&
                    (previewHtml ? (
                      <div className="markdown-body" dangerouslySetInnerHTML={{ __html: previewHtml }} />
                    ) : (
                      <p className="text-muted-foreground">（内容がありません）</p>
                    ))}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
          <p className="text-xs text-muted-foreground">
            {dragOver && "ここにドロップすると添付します ・ "}
            Markdown（GitHub 形式）対応 ・ <Badge variant="outline">[[ページ名]]</Badge> / <Badge variant="outline">[[ページ名|表示名]]</Badge> で
            Wiki リンク ・ Ctrl/⌘ + S で保存
          </p>
        </div>

        <Field>
          <FieldLabel htmlFor="summary">変更内容の要約（任意）</FieldLabel>
          <Input
            id="summary"
            name="summary"
            maxLength={200}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="例: 手順を追記"
          />
        </Field>

        {pageId !== null && (
          <Field>
            <FieldLabel htmlFor="bump">版番号の上げ方</FieldLabel>
            <NativeSelect id="bump" name="bump" defaultValue="patch">
              <NativeSelectOption value="patch">パッチ（0.1.0 → 0.1.1）: 誤字や小さな修正</NativeSelectOption>
              <NativeSelectOption value="minor">マイナー（0.1.0 → 0.2.0）: 内容の追加・更新</NativeSelectOption>
              <NativeSelectOption value="major">メジャー（0.1.0 → 1.0.0）: 大きな書き換え</NativeSelectOption>
            </NativeSelect>
          </Field>
        )}

      </FieldGroup>
      <div
        data-testid="save-bar"
        className="flex gap-2 max-md:z-20 max-md:-mx-4 max-md:shrink-0 max-md:border-t max-md:bg-background max-md:px-4 max-md:pt-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        <SubmitButton pendingText="保存中...">
          <Save aria-hidden />
          保存
        </SubmitButton>
        <Button variant="outline" asChild>
          <Link href={cancelHref}>キャンセル</Link>
        </Button>
      </div>
    </form>
  );
}
