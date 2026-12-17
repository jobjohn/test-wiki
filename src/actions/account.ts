"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { guardAction } from "@/lib/access";
import { ValidationError } from "@/lib/errors";
import { setFlash } from "@/lib/flash";
import { type FormState, str } from "@/lib/form";
import { allowAttempt } from "@/lib/rate-limit";
import { currentSessionId } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { changePasswordAsync, checkPasswordAsync, confirmMfa, disableMfa, regenerateBackupCodes, updateProfile, validatePassword } from "@/lib/users";

const PASSWORD_CHECK_LIMIT = 10;
const PASSWORD_CHECK_WINDOW = 3 * 60_000;

export async function updateProfileAction(_prev: FormState, data: FormData): Promise<FormState> {
  const guard = await guardAction("read");
  if ("error" in guard) return { errors: [guard.error] };
  try {
    updateProfile(guard.user.id, { email: str(data, "email"), displayName: str(data, "displayName") });
  } catch (error) {
    if (error instanceof ValidationError)
      return { errors: error.messages, values: { email: str(data, "email"), displayName: str(data, "displayName") } };
    throw error;
  }
  revalidatePath("/", "layout");
  await setFlash("notice", "プロフィールを更新しました。");
  redirect("/account");
}

export async function changePasswordAction(_prev: FormState, data: FormData): Promise<FormState> {
  // 初回ログイン時のパスワード変更画面でも使うため、必須手続きの確認は行わない
  const guard = await guardAction("read", { gate: false });
  if ("error" in guard) return { errors: [guard.error] };
  const { user } = guard;

  if (!allowAttempt(`password:${user.id}`, PASSWORD_CHECK_LIMIT, PASSWORD_CHECK_WINDOW)) {
    return { errors: ["試行回数が多すぎます。しばらく待ってから再度お試しください。"] };
  }
  const current = str(data, "currentPassword");
  const password = str(data, "password");
  const errors: string[] = [];
  if (!(await checkPasswordAsync(user.id, current))) errors.push("現在のパスワードが正しくありません。");
  else {
    if (password === current) errors.push("新しいパスワードは現在のパスワードと異なるものにしてください。");
    errors.push(...validatePassword(password, str(data, "passwordConfirmation")));
  }
  if (errors.length) return { errors };

  await changePasswordAsync(user.id, password, await currentSessionId());
  revalidatePath("/", "layout");
  await setFlash("notice", "パスワードを変更しました。他の端末のログインは解除されました。");
  redirect("/account");
}

/** 認証アプリに表示されたパスコードを確認して二段階認証を有効にする */
export async function enableMfaAction(_prev: FormState, data: FormData): Promise<FormState> {
  const guard = await guardAction("read", { gate: false });
  if ("error" in guard) return { errors: [guard.error] };
  if (!allowAttempt(`mfa-setup:${guard.user.id}`, PASSWORD_CHECK_LIMIT, PASSWORD_CHECK_WINDOW))
    return { errors: ["試行回数が多すぎます。しばらく待ってから再度お試しください。"] };

  const codes = confirmMfa(guard.user.id, str(data, "code"));
  if (!codes) return { errors: ["パスコードが正しくありません。認証アプリに表示されている 6 桁の数字を入力してください。"] };
  revalidatePath("/", "layout");
  return { backupCodes: codes };
}

export async function regenerateBackupCodesAction(_prev: FormState, data: FormData): Promise<FormState> {
  const guard = await guardAction("read");
  if ("error" in guard) return { errors: [guard.error] };
  if (!allowAttempt(`password:${guard.user.id}`, PASSWORD_CHECK_LIMIT, PASSWORD_CHECK_WINDOW)) {
    return { errors: ["試行回数が多すぎます。しばらく待ってから再度お試しください。"] };
  }
  if (!guard.user.mfaEnabled || !(await checkPasswordAsync(guard.user.id, str(data, "password")))) return { errors: ["パスワードが正しくありません。"] };
  const codes = regenerateBackupCodes(guard.user.id);
  revalidatePath("/account");
  return { backupCodes: codes };
}

export async function disableMfaAction(_prev: FormState, data: FormData): Promise<FormState> {
  const guard = await guardAction("read");
  if ("error" in guard) return { errors: [guard.error] };
  if (getSettings().requireMfa) return { errors: ["この Wiki では二段階認証が必須のため無効にできません。"] };
  if (!allowAttempt(`password:${guard.user.id}`, PASSWORD_CHECK_LIMIT, PASSWORD_CHECK_WINDOW)) {
    return { errors: ["試行回数が多すぎます。しばらく待ってから再度お試しください。"] };
  }
  if (!(await checkPasswordAsync(guard.user.id, str(data, "password")))) return { errors: ["パスワードが正しくありません。"] };
  disableMfa(guard.user.id);
  revalidatePath("/account");
  await setFlash("notice", "二段階認証を無効にしました。");
  redirect("/account");
}
