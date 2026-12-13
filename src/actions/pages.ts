"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { guardAction } from "@/lib/access";
import { NotFoundError, StaleError, ValidationError } from "@/lib/errors";
import { setFlash } from "@/lib/flash";
import { type FormState, int, optionalId, positionField, str, values } from "@/lib/form";
import { createPage, getPage, restoreRevision, tagList, updatePage, VERSION_BUMPS, type VersionBump } from "@/lib/pages";
import { safePurge, TRASH_RETENTION_DAYS, trashPage } from "@/lib/trash";

const FIELDS = ["title", "body", "folderId", "position", "tags", "summary"];

export async function savePageAction(_prev: FormState, data: FormData): Promise<FormState> {
  const guard = await guardAction("edit");
  if ("error" in guard) return { errors: [guard.error] };

  const id = optionalId(data, "id");
  const stay = str(data, "stay") === "1";
  const input = {
    title: str(data, "title"),
    body: str(data, "body"),
    folderId: optionalId(data, "folderId"),
    position: int(data, "position"),
    tags: str(data, "tags"),
    summary: str(data, "summary"),
    // 知らない値はパッチとして扱う
    bump: VERSION_BUMPS.find((b) => b === str(data, "bump")) ?? ("patch" as VersionBump),
    userId: guard.user.id,
  };

  try {
    if (id === null) {
      const savedId = createPage(input);
      revalidatePath("/", "layout");
      const notice = `ページ「${input.title.trim()}」を作成しました。`;
      if (stay) return { notice, saved: { id: savedId, lockVersion: 0 } };
      await setFlash("notice", notice);
      redirect(`/pages/${savedId}`);
    }
    const currentLockVersion = int(data, "lockVersion", -1);
    const { relinkedPages } = updatePage(id, input, currentLockVersion);
    revalidatePath("/", "layout");
    const notice = relinkedPages
      ? `ページを更新しました。リンクしていた ${relinkedPages} ページのリンクも新しいタイトルに書き換えました。`
      : "ページを更新しました。";
    if (stay) {
      const latest = getPage(id);
      return { notice, saved: { id, lockVersion: latest?.lockVersion ?? currentLockVersion + 1 } };
    }
    await setFlash("notice", notice);
    redirect(`/pages/${id}`);
  } catch (error) {
    if (error instanceof ValidationError) return { errors: error.messages, values: values(data, FIELDS) };
    if (error instanceof NotFoundError) {
      await setFlash("alert", "ページが見つかりません（削除された可能性があります）。");
      redirect("/");
    }
    if (error instanceof StaleError && id !== null) {
      const latest = getPage(id);
      if (!latest) {
        await setFlash("alert", "ページが見つかりません（削除された可能性があります）。");
        redirect("/");
      }
      return {
        errors: ["他のユーザーがこのページを先に更新しました。最新の内容を確認し、あなたの編集内容を反映してから保存してください。"],
        values: values(data, FIELDS),
        conflict: {
          yourBody: input.body,
          latest: {
            title: latest.title,
            body: latest.body,
            tags: tagList(id),
            folderId: latest.folderId === null ? "" : String(latest.folderId),
            position: positionField(latest.position),
            lockVersion: latest.lockVersion,
          },
        },
      };
    }
    throw error;
  }
}

export async function deletePageAction(id: number) {
  const guard = await guardAction("edit");
  if ("error" in guard) {
    await setFlash("alert", guard.error);
    redirect(`/pages/${id}`);
  }
  const page = getPage(id);
  if (page) {
    // 完全には消さず、ゴミ箱へ退避する（期限内なら元に戻せる）
    try {
      trashPage(id, guard.user.id);
      safePurge();
      revalidatePath("/", "layout");
      await setFlash("notice", `ページ「${page.title}」をゴミ箱に移動しました（${TRASH_RETENTION_DAYS} 日後に完全に削除されます）。`);
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
      await setFlash("alert", "ページが見つかりません（既に削除された可能性があります）。");
    }
  }
  redirect(page?.folderId ? `/folders/${page.folderId}` : "/");
}

export async function restoreRevisionAction(pageId: number, number: number) {
  const guard = await guardAction("edit");
  if ("error" in guard) {
    await setFlash("alert", guard.error);
    redirect(`/pages/${pageId}`);
  }
  try {
    const { relinkedPages, version } = restoreRevision(pageId, number, guard.user.id);
    revalidatePath("/", "layout");
    await setFlash(
      "notice",
      relinkedPages ? `v${version} の内容に復元しました。リンクしていた ${relinkedPages} ページのリンクもこのタイトルに書き換えました。` : `v${version} の内容に復元しました。`,
    );
    redirect(`/pages/${pageId}`);
  } catch (error) {
    if (error instanceof ValidationError || error instanceof NotFoundError || error instanceof StaleError) {
      const message =
        error instanceof ValidationError
          ? `復元できませんでした: ${error.messages.join("、")}`
          : error instanceof StaleError
            ? "他のユーザーがこのページを同時に更新したため復元できませんでした。もう一度お試しください。"
            : "版が見つかりません。";
      await setFlash("alert", message);
      redirect(`/pages/${pageId}`);
    }
    throw error;
  }
}

/** サイドバーのドラッグ＆ドロップで、ページを別のフォルダ（null はトップ）へ移す */
export async function movePageAction(id: number, folderId: number | null): Promise<{ error?: string }> {
  const guard = await guardAction("edit");
  if ("error" in guard) return { error: guard.error };
  const page = getPage(id);
  if (!page) return { error: "ページが見つかりません（削除された可能性があります）。" };
  if (page.folderId === folderId) return {};
  try {
    updatePage(
      id,
      { title: page.title, body: page.body, folderId, position: page.position, tags: tagList(id), summary: "フォルダを移動", userId: guard.user.id },
      page.lockVersion,
    );
    revalidatePath("/", "layout");
    return {};
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.messages.join("、") };
    if (error instanceof StaleError) return { error: "ほかの人が同時に更新しました。もう一度試してください。" };
    if (error instanceof NotFoundError) return { error: "ページが見つかりません（削除された可能性があります）。" };
    throw error;
  }
}

/** サイドバーの右クリックメニューから、ページのタイトルだけを変更する */
export async function renamePageAction(id: number, title: string): Promise<{ error?: string; notice?: string }> {
  const guard = await guardAction("edit");
  if ("error" in guard) return { error: guard.error };
  const page = getPage(id);
  if (!page) return { error: "ページが見つかりません（削除された可能性があります）。" };
  const trimmed = title.trim();
  if (trimmed === page.title) return {};
  try {
    const { relinkedPages } = updatePage(
      id,
      { title, body: page.body, folderId: page.folderId, position: page.position, tags: tagList(id), summary: "タイトルを変更", userId: guard.user.id },
      page.lockVersion,
    );
    revalidatePath("/", "layout");
    return {
      notice: relinkedPages
        ? `タイトルを「${trimmed}」に変更しました。リンクしていた ${relinkedPages} ページのリンクも書き換えました。`
        : `タイトルを「${trimmed}」に変更しました。`,
    };
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.messages.join("、") };
    if (error instanceof StaleError) return { error: "ほかの人が同時に更新しました。もう一度試してください。" };
    if (error instanceof NotFoundError) return { error: "ページが見つかりません（削除された可能性があります）。" };
    throw error;
  }
}

/** サイドバーの右クリックメニューから、ページをゴミ箱へ移す（別ページ閲覧中なら遷移しない） */
export async function trashPageAction(id: number): Promise<{ error?: string; notice?: string; fallbackHref?: string }> {
  const guard = await guardAction("edit");
  if ("error" in guard) return { error: guard.error };
  const page = getPage(id);
  if (!page) return { error: "ページが見つかりません（既に削除された可能性があります）。" };
  try {
    trashPage(id, guard.user.id);
    safePurge();
    revalidatePath("/", "layout");
    return {
      notice: `ページ「${page.title}」をゴミ箱に移動しました（${TRASH_RETENTION_DAYS} 日後に完全に削除されます）。`,
      fallbackHref: page.folderId ? `/folders/${page.folderId}` : "/",
    };
  } catch (error) {
    if (error instanceof NotFoundError) return { error: "ページが見つかりません（既に削除された可能性があります）。" };
    throw error;
  }
}
