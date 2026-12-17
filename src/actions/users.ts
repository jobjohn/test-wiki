"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { guardAction } from "@/lib/access";
import { ValidationError } from "@/lib/errors";
import { setFlash } from "@/lib/flash";
import { bool, type FormState, optionalId, str, values } from "@/lib/form";
import { createUserAsync, deleteUser, disableMfa, getUser, importUsersCsvAsync, type Role, type Status, updateUserAsync } from "@/lib/users";

const FIELDS = ["email", "displayName", "role", "status", "mustChangePassword"];

export async function saveUserAction(_prev: FormState, data: FormData): Promise<FormState> {
  const guard = await guardAction("admin");
  if ("error" in guard) return { errors: [guard.error] };

  const id = optionalId(data, "id");
  const input = {
    email: str(data, "email"),
    displayName: str(data, "displayName"),
    role: str(data, "role") as Role,
    status: (str(data, "status") || "active") as Status,
    password: str(data, "password"),
    passwordConfirmation: str(data, "passwordConfirmation"),
    mustChangePassword: bool(data, "mustChangePassword"),
  };
  try {
    if (id === guard.user.id && input.status !== "active") throw new ValidationError("自分自身を無効にすることはできません");
    if (id === null) await createUserAsync(input);
    else await updateUserAsync(id, input);
  } catch (error) {
    if (error instanceof ValidationError) return { errors: error.messages, values: values(data, FIELDS) };
    throw error;
  }
  revalidatePath("/", "layout");
  await setFlash("notice", `ユーザー「${input.email.trim()}」を${id === null ? "作成" : "更新"}しました。`);
  redirect("/users");
}

export async function importUsersAction(_prev: FormState, data: FormData): Promise<FormState> {
  const guard = await guardAction("admin");
  if ("error" in guard) return { errors: [guard.error] };

  const file = data.get("file");
  if (!(file instanceof File) || file.size === 0) return { errors: ["CSV ファイルを選んでください"] };
  let count: number;
  try {
    count = await importUsersCsvAsync(await file.text());
  } catch (error) {
    if (error instanceof ValidationError) return { errors: error.messages };
    throw error;
  }
  revalidatePath("/", "layout");
  await setFlash("notice", `ユーザーを ${count} 人登録しました。`);
  redirect("/users");
}

export async function deleteUserAction(id: number) {
  const guard = await guardAction("admin");
  if ("error" in guard) {
    await setFlash("alert", guard.error);
    redirect("/users");
  }
  const target = getUser(id);
  try {
    if (!target) throw new ValidationError("ユーザーが見つかりません。");
    if (target.id === guard.user.id) throw new ValidationError("自分自身は削除できません。");
    deleteUser(id);
    revalidatePath("/", "layout");
    await setFlash("notice", `ユーザー「${target.email}」を削除しました。`);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    await setFlash("alert", error.messages.join("、"));
  }
  redirect("/users");
}

export async function resetUserMfaAction(id: number) {
  const guard = await guardAction("admin");
  if ("error" in guard) {
    await setFlash("alert", guard.error);
    redirect("/users");
  }
  if (!Number.isInteger(id) || !getUser(id)) {
    await setFlash("alert", "ユーザーが見つかりません。");
    redirect("/users");
  }
  disableMfa(id);
  revalidatePath("/users");
  await setFlash("notice", "二段階認証をリセットしました。");
  redirect(`/users/${id}/edit`);
}
