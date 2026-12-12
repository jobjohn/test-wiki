"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { guardAction } from "@/lib/access";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { setFlash } from "@/lib/flash";
import { type FormState, int, optionalId, str, values } from "@/lib/form";
import { createFolder, dissolveFolder, getFolder, updateFolder } from "@/lib/folders";

export async function saveFolderAction(_prev: FormState, data: FormData): Promise<FormState> {
  const guard = await guardAction("edit");
  if ("error" in guard) return { errors: [guard.error] };

  const id = optionalId(data, "id");
  const input = { name: str(data, "name"), parentId: optionalId(data, "parentId"), position: int(data, "position") };
  try {
    let savedId: number;
    if (id === null) savedId = createFolder(input);
    else {
      updateFolder(id, input);
      savedId = id;
    }
    revalidatePath("/", "layout");
    await setFlash("notice", id === null ? `フォルダ「${input.name.trim()}」を作成しました。` : "フォルダを更新しました。");
    redirect(`/folders/${savedId}`);
  } catch (error) {
    if (error instanceof ValidationError) return { errors: error.messages, values: values(data, ["name", "parentId", "position"]) };
    if (error instanceof NotFoundError) {
      await setFlash("alert", "フォルダが見つかりません（削除された可能性があります）。");
      redirect("/");
    }
    throw error;
  }
}

/** フォルダを削除し、中身は 1 つ上の階層へ移す */
export async function deleteFolderAction(id: number) {
  const guard = await guardAction("edit");
  const folder = getFolder(id);
  if ("error" in guard || !folder) {
    await setFlash("alert", "error" in guard ? guard.error : "フォルダが見つかりません。");
    redirect("/");
  }
  try {
    dissolveFolder(id);
    revalidatePath("/", "layout");
    const parent = folder.parentId ? getFolder(folder.parentId) : undefined;
    await setFlash("notice", `フォルダ「${folder.name}」を削除しました（中身は${parent ? `「${parent.name}」` : "トップ"}へ移動）。`);
    redirect(parent ? `/folders/${parent.id}` : "/");
  } catch (error) {
    if (error instanceof ValidationError) {
      await setFlash("alert", `削除できませんでした: ${error.messages.join("、")}`);
      redirect(`/folders/${id}`);
    }
    throw error;
  }
}

/** サイドバーのドラッグ＆ドロップで、フォルダを別のフォルダ（null はトップ）の中へ移す */
export async function moveFolderAction(id: number, parentId: number | null): Promise<{ error?: string }> {
  const guard = await guardAction("edit");
  if ("error" in guard) return { error: guard.error };
  const folder = getFolder(id);
  if (!folder) return { error: "フォルダが見つかりません（削除された可能性があります）。" };
  if (folder.parentId === parentId) return {};
  try {
    // 自分の中への移動や、移動先での名前の重複は updateFolder の検証で断る
    updateFolder(id, { name: folder.name, parentId, position: folder.position });
    revalidatePath("/", "layout");
    return {};
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.messages.join("、") };
    if (error instanceof NotFoundError) return { error: "フォルダが見つかりません（削除された可能性があります）。" };
    throw error;
  }
}
