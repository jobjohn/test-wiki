import { createHash } from "node:crypto";
import { all, get, run, transaction } from "./db";
import { initialAdminCredentials } from "./env";
import { ValidationError } from "./errors";
import { hashPassword, hashPasswordAsync, verifyDummyPassword, verifyDummyPasswordAsync, verifyPassword, verifyPasswordAsync } from "./password";
import { decrypt, encrypt } from "./secret";
import { keyOf, now, squish } from "./text";
import { generateSecret, verifyTotp } from "./totp";

import { ROLES, STATUSES, type Role, type Status } from "./roles";

export { ROLES, STATUSES, type Role, type Status };
export const BACKUP_CODE_COUNT = 10;
const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface User {
  id: number;
  email: string;
  displayName: string | null;
  name: string;
  role: Role;
  status: Status;
  mustChangePassword: boolean;
  mfaEnabled: boolean;
  mfaEnabledAt: string | null;
  remainingBackupCodes: number;
  lastSignInAt: string | null;
}

interface UserRow {
  id: number;
  email: string;
  display_name: string | null;
  password_hash: string;
  role: Role;
  status: Status;
  otp_secret: string | null;
  otp_enabled_at: string | null;
  otp_backup_codes: string;
  last_otp_step: number | null;
  must_change_password: number;
  last_sign_in_at: string | null;
}

function mapUser(row: UserRow): User {
  const codes = JSON.parse(row.otp_backup_codes) as string[];
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    name: row.display_name || row.email.split("@")[0],
    role: row.role,
    status: row.status,
    mustChangePassword: !!row.must_change_password,
    mfaEnabled: !!row.otp_enabled_at && !!row.otp_secret,
    mfaEnabledAt: row.otp_enabled_at,
    remainingBackupCodes: codes.length,
    lastSignInAt: row.last_sign_in_at,
  };
}

const rowById = (id: number) => get<UserRow>("SELECT * FROM users WHERE id = ?", id);

export function getUser(id: number): User | undefined {
  const row = rowById(id);
  return row && mapUser(row);
}

export function findUserByEmail(email: string): User | undefined {
  const row = get<UserRow>("SELECT * FROM users WHERE email_key = ?", keyOf(email));
  return row && mapUser(row);
}

export function listUsers(): User[] {
  return all<UserRow>("SELECT * FROM users ORDER BY status = 'disabled', email_key").map(mapUser);
}

const isActive = (user: Pick<User, "status"> | null | undefined) => user?.status === "active";
/** ページの作成・編集ができるか（有効な一般ユーザーと管理者） */
export const canEdit = (user: Pick<User, "role" | "status"> | null | undefined) => isActive(user);
/** ユーザー管理・Wiki の設定ができるか（有効な管理者） */
export const isAdmin = (user: Pick<User, "role" | "status"> | null | undefined) => isActive(user) && user?.role === "admin";

/** ユーザーが 1 人もいなければ、環境変数で指定された初期管理者を作成する */
export function ensureDefaultAdmin() {
  if (hasUsers()) return;
  const admin = initialAdminCredentials();
  if (admin) createUser({ email: admin.email, displayName: "Wiki 管理者", role: "admin", password: admin.password });
}

export function hasUsers(): boolean {
  return get<{ n: number }>("SELECT COUNT(*) AS n FROM users")!.n > 0;
}

export function validatePassword(password: string, confirmation?: string): string[] {
  const errors: string[] = [];
  if (password.length < 8) errors.push("パスワードは 8 文字以上にしてください");
  if (password.length > 72) errors.push("パスワードは 72 文字以内にしてください");
  if (confirmation !== undefined && password !== confirmation) errors.push("パスワード（確認）が一致しません");
  return errors;
}

function validateProfile(input: { email?: string; displayName?: string | null; role?: string; status?: string }, userId?: number): string[] {
  const errors: string[] = [];
  if (input.email !== undefined) {
    const email = input.email.trim();
    if (!EMAIL_FORMAT.test(email) || email.length > 254) {
      errors.push("メールアドレスの形式が正しくありません");
    } else {
      const taken = get<{ id: number }>("SELECT id FROM users WHERE email_key = ?", keyOf(email));
      if (taken && taken.id !== userId) errors.push("このメールアドレスは既に使われています");
    }
  }
  if (input.displayName && squish(input.displayName).length > 50) errors.push("表示名は 50 文字以内にしてください");
  if (input.role !== undefined && !(input.role in ROLES)) errors.push("ロールが不正です");
  if (input.status !== undefined && !(input.status in STATUSES)) errors.push("ステータスが不正です");
  return errors;
}

export interface NewUser {
  email: string;
  displayName?: string;
  role: Role;
  status?: Status;
  password: string;
  passwordConfirmation?: string;
  mustChangePassword?: boolean;
}

const EMAIL_CLASH = "このメールアドレスは既に使われています";

function withEmailClashAsValidation<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    const sqlite = error as { errcode?: number; message?: string };
    if (sqlite.errcode === 2067 && sqlite.message?.includes("users.email_key")) throw new ValidationError([EMAIL_CLASH]);
    throw error;
  }
}

export function createUser(input: NewUser, precomputedHash?: string): number {
  return withEmailClashAsValidation(() =>
    transaction(() => {
      const errors = [...validateProfile(input), ...validatePassword(input.password, input.passwordConfirmation)];
      if (errors.length) throw new ValidationError(errors);

      const timestamp = now();
      return run(
        `INSERT INTO users (email, email_key, display_name, password_hash, role, status, must_change_password, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        input.email.trim(),
        keyOf(input.email),
        input.displayName ? squish(input.displayName) : null,
        precomputedHash ?? hashPassword(input.password),
        input.role,
        input.status ?? "active",
        input.mustChangePassword ? 1 : 0,
        timestamp,
        timestamp,
      ).lastInsertRowid;
    }),
  );
}

/** 非同期ハッシュ化でイベントループと DB ロックを止めずにユーザーを作成する */
export async function createUserAsync(input: NewUser): Promise<number> {
  const errors = [...validateProfile(input), ...validatePassword(input.password, input.passwordConfirmation)];
  if (errors.length) throw new ValidationError(errors);
  const hashed = await hashPasswordAsync(input.password);
  return createUser(input, hashed);
}

export const IMPORT_MAX_ROWS = 200;

/** RFC 4180 形式の CSV を行と列に分ける（ダブルクォート・改行入りの値・BOM に対応） */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^\u{FEFF}/u, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

/**
 * CSV（1 行目は見出し: email, displayName, role, password）からユーザーをまとめて作る。
 * 1 行でも不備があれば何も作らない。作ったユーザーには次回ログイン時のパスワード変更を求める
 */
export function importUsersCsv(text: string): number {
  const [header, ...rows] = parseCsv(text);
  const cols = (header ?? []).map((h) => h.trim());
  const missing = ["email", "password"].filter((k) => !cols.includes(k));
  if (missing.length) throw new ValidationError(`1 行目の見出しに ${missing.join("・")} の列がありません`);
  if (!rows.length) throw new ValidationError("登録するユーザーがいません");
  if (rows.length > IMPORT_MAX_ROWS) throw new ValidationError(`一度に登録できるのは ${IMPORT_MAX_ROWS} 人までです`);

  const roleByName = new Map<string, Role>(Object.entries(ROLES).flatMap(([key, label]) => [[key, key as Role], [label, key as Role]]));
  return transaction(() => {
    const errors: string[] = [];
    rows.forEach((cells, index) => {
      const cell = (name: string) => (cells[cols.indexOf(name)] ?? "").trim();
      const roleName = cell("role") || "general";
      try {
        createUser({
          email: cell("email"),
          displayName: cell("displayName"),
          role: (roleByName.get(roleName) ?? roleName) as Role,
          password: cells[cols.indexOf("password")] ?? "",
          mustChangePassword: true,
        });
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error;
        errors.push(...error.messages.map((m) => `${index + 2} 行目: ${m}`));
      }
    });
    if (errors.length) throw new ValidationError(errors);
    return rows.length;
  });
}

const CSV_HASH_CONCURRENCY = 4;

async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * CSV からユーザーをまとめて作る（非同期版）。
 * 全行の検証とパスワードハッシュ化（並列度制限付き非同期 scrypt）をトランザクション開始前に済ませ、
 * SQLite の書き込みロック保持時間を最小限にする。
 */
export async function importUsersCsvAsync(text: string): Promise<number> {
  const [header, ...rows] = parseCsv(text);
  const cols = (header ?? []).map((h) => h.trim());
  const missing = ["email", "password"].filter((k) => !cols.includes(k));
  if (missing.length) throw new ValidationError(`1 行目の見出しに ${missing.join("・")} の列がありません`);
  if (!rows.length) throw new ValidationError("登録するユーザーがいません");
  if (rows.length > IMPORT_MAX_ROWS) throw new ValidationError(`一度に登録できるのは ${IMPORT_MAX_ROWS} 人までです`);

  const roleByName = new Map<string, Role>(Object.entries(ROLES).flatMap(([key, label]) => [[key, key as Role], [label, key as Role]]));
  const parsed: NewUser[] = [];
  const errors: string[] = [];
  const seenEmails = new Set<string>();

  rows.forEach((cells, index) => {
    const cell = (name: string) => (cells[cols.indexOf(name)] ?? "").trim();
    const roleName = cell("role") || "general";
    const entry: NewUser = {
      email: cell("email"),
      displayName: cell("displayName"),
      role: (roleByName.get(roleName) ?? roleName) as Role,
      password: cells[cols.indexOf("password")] ?? "",
      mustChangePassword: true,
    };
    const rowErrors = [...validateProfile(entry), ...validatePassword(entry.password)];
    const emailKey = keyOf(entry.email);
    if (emailKey && seenEmails.has(emailKey)) {
      if (!rowErrors.includes(EMAIL_CLASH)) rowErrors.push(EMAIL_CLASH);
    } else if (emailKey) {
      seenEmails.add(emailKey);
    }
    if (rowErrors.length) errors.push(...rowErrors.map((m) => `${index + 2} 行目: ${m}`));
    parsed.push(entry);
  });
  if (errors.length) throw new ValidationError(errors);

  const hashes = await mapWithConcurrency(parsed, CSV_HASH_CONCURRENCY, (entry) => hashPasswordAsync(entry.password));

  return transaction(() => {
    const txErrors: string[] = [];
    parsed.forEach((entry, index) => {
      try {
        createUser(entry, hashes[index]);
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error;
        txErrors.push(...error.messages.map((m) => `${index + 2} 行目: ${m}`));
      }
    });
    if (txErrors.length) throw new ValidationError(txErrors);
    return parsed.length;
  });
}

/** 自分以外の、有効な管理者の数 */
function adminCountExcluding(id: number): number {
  return get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active' AND id != ?", id)!.n;
}

export interface UserUpdate {
  email: string;
  displayName?: string;
  role: Role;
  status: Status;
  password?: string;
  passwordConfirmation?: string;
  mustChangePassword?: boolean;
}

export function updateUser(id: number, input: UserUpdate, precomputedHash?: string) {
  withEmailClashAsValidation(() =>
    transaction(() => {
      const existing = rowById(id);
      if (!existing) throw new ValidationError("ユーザーが見つかりません");
      const errors = validateProfile(input, id);
      if (input.password) errors.push(...validatePassword(input.password, input.passwordConfirmation));
      const wasActiveAdmin = existing.role === "admin" && existing.status === "active";
      const staysActiveAdmin = input.role === "admin" && input.status === "active";
      if (wasActiveAdmin && !staysActiveAdmin && adminCountExcluding(id) === 0) {
        errors.push("ロールまたはステータスを変更できません（有効な管理者が 1 人もいなくなります）");
      }
      if (errors.length) throw new ValidationError(errors);

      run(
        `UPDATE users SET email = ?, email_key = ?, display_name = ?, role = ?, status = ?, must_change_password = ?, updated_at = ? WHERE id = ?`,
        input.email.trim(),
        keyOf(input.email),
        input.displayName ? squish(input.displayName) : null,
        input.role,
        input.status,
        input.mustChangePassword ? 1 : 0,
        now(),
        id,
      );
      // 無効にしたら、ログイン中の端末からもログアウトさせる
      if (input.status === "disabled") run("DELETE FROM sessions WHERE user_id = ?", id);
      if (input.password) {
        run("UPDATE users SET password_hash = ? WHERE id = ?", precomputedHash ?? hashPassword(input.password), id);
        run("DELETE FROM sessions WHERE user_id = ?", id);
      }
    }),
  );
}

/** 非同期ハッシュ化でイベントループと DB ロックを止めずにユーザーを更新する */
export async function updateUserAsync(id: number, input: UserUpdate): Promise<void> {
  let hashed: string | undefined;
  if (input.password) {
    const errors = validatePassword(input.password, input.passwordConfirmation);
    if (!errors.length) hashed = await hashPasswordAsync(input.password);
  }
  updateUser(id, input, hashed);
}

/** 本人によるプロフィール（メールアドレス・表示名）の変更 */
export function updateProfile(id: number, input: { email: string; displayName: string }) {
  withEmailClashAsValidation(() =>
    transaction(() => {
      const errors = validateProfile(input, id);
      if (errors.length) throw new ValidationError(errors);
      run(
        "UPDATE users SET email = ?, email_key = ?, display_name = ?, updated_at = ? WHERE id = ?",
        input.email.trim(),
        keyOf(input.email),
        input.displayName ? squish(input.displayName) : null,
        now(),
        id,
      );
    }),
  );
}

export function deleteUser(id: number) {
  transaction(() => {
    const existing = rowById(id);
    if (!existing) return;
    if (existing.role === "admin" && existing.status === "active" && adminCountExcluding(id) === 0) {
      throw new ValidationError("最後の有効な管理者は削除できません");
    }
    run("DELETE FROM users WHERE id = ?", id);
  });
}

/**
 * メールアドレスとパスワードを照合する（存在しないユーザーでも処理時間を揃える）。
 * 無効なユーザーは、パスワードが正しくてもログインさせない。
 */
export function authenticate(email: string, password: string): { user: User } | { error: "invalid" | "disabled" } {
  const row = get<UserRow>("SELECT * FROM users WHERE email_key = ?", keyOf(email));
  if (!row) {
    verifyDummyPassword(password);
    return { error: "invalid" };
  }
  if (!verifyPassword(password, row.password_hash)) return { error: "invalid" };
  if (row.status !== "active") return { error: "disabled" };
  return { user: mapUser(row) };
}

/** 非同期版の認証（ログイン経路でイベントループを止めない） */
export async function authenticateAsync(email: string, password: string): Promise<{ user: User } | { error: "invalid" | "disabled" }> {
  const row = get<UserRow>("SELECT * FROM users WHERE email_key = ?", keyOf(email));
  if (!row) {
    await verifyDummyPasswordAsync(password);
    return { error: "invalid" };
  }
  if (!(await verifyPasswordAsync(password, row.password_hash))) return { error: "invalid" };
  if (row.status !== "active") return { error: "disabled" };
  return { user: mapUser(row) };
}

export function checkPassword(id: number, password: string): boolean {
  const row = rowById(id);
  return !!row && verifyPassword(password, row.password_hash);
}

export async function checkPasswordAsync(id: number, password: string): Promise<boolean> {
  const row = rowById(id);
  return !!row && (await verifyPasswordAsync(password, row.password_hash));
}

/** パスワードを変更し、変更した端末以外のログインを無効化する */
export function changePassword(id: number, newPassword: string, keepSessionId?: string, precomputedHash?: string) {
  transaction(() => {
    run(
      "UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?",
      precomputedHash ?? hashPassword(newPassword),
      now(),
      id,
    );
    run("DELETE FROM sessions WHERE user_id = ? AND id != ?", id, keepSessionId ?? "");
  });
}

export async function changePasswordAsync(id: number, newPassword: string, keepSessionId?: string): Promise<void> {
  const hashed = await hashPasswordAsync(newPassword);
  changePassword(id, newPassword, keepSessionId, hashed);
}

export function touchSignIn(id: number) {
  run("UPDATE users SET last_sign_in_at = ? WHERE id = ?", now(), id);
}

// ---- 二段階認証（認証アプリのパスコード） ----

const digestCode = (code: string) => createHash("sha256").update(normalizeCode(code).toLowerCase()).digest("hex");
export const normalizeCode = (code: string) => code.replace(/[\s-]/g, "");

function generateBackupCodes(): string[] {
  return Array.from({ length: BACKUP_CODE_COUNT }, () => {
    const chars = "abcdefghjkmnpqrstuvwxyz23456789";
    const bytes = crypto.getRandomValues(new Uint8Array(10));
    const raw = Array.from(bytes, (b) => chars[b % chars.length]).join("");
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

/** 設定中（未確認）の MFA シークレット。なければ作成して保存する（確認が済むまで MFA は有効にならない） */
export function pendingMfaSecret(id: number): string {
  const row = rowById(id);
  if (!row) throw new ValidationError("ユーザーが見つかりません");
  if (row.otp_secret && !row.otp_enabled_at) return decrypt(row.otp_secret);
  const secret = generateSecret();
  run("UPDATE users SET otp_secret = ?, otp_enabled_at = NULL, updated_at = ? WHERE id = ?", encrypt(secret), now(), id);
  return secret;
}

/** 認証アプリのパスコードを確認できたら MFA を有効化し、表示用のバックアップコードを返す（不一致は null） */
export function confirmMfa(id: number, code: string): string[] | null {
  const row = rowById(id);
  if (!row?.otp_secret || row.otp_enabled_at) return null;
  const step = verifyTotp(decrypt(row.otp_secret), normalizeCode(code));
  if (step === null) return null;
  return enableMfa(id, decrypt(row.otp_secret), step);
}

/** シークレットを保存して MFA を有効化し、表示用のバックアップコードを返す */
export function enableMfa(id: number, secret: string, usedStep: number | null = null): string[] {
  const codes = generateBackupCodes();
  run(
    `UPDATE users SET otp_secret = ?, otp_enabled_at = ?, last_otp_step = ?, otp_backup_codes = ?, updated_at = ? WHERE id = ?`,
    encrypt(secret),
    now(),
    usedStep,
    JSON.stringify(codes.map(digestCode)),
    now(),
    id,
  );
  return codes;
}

export function disableMfa(id: number) {
  run(
    "UPDATE users SET otp_secret = NULL, otp_enabled_at = NULL, otp_backup_codes = '[]', last_otp_step = NULL, updated_at = ? WHERE id = ?",
    now(),
    id,
  );
}

export function regenerateBackupCodes(id: number): string[] {
  const codes = generateBackupCodes();
  run("UPDATE users SET otp_backup_codes = ?, updated_at = ? WHERE id = ?", JSON.stringify(codes.map(digestCode)), now(), id);
  return codes;
}

/** パスコードまたはバックアップコードを検証する（同じパスコードの再利用・バックアップコードの再使用は拒否） */
export function verifyMfaCode(id: number, input: string): boolean {
  const row = rowById(id);
  if (!row?.otp_secret || !row.otp_enabled_at) return false;

  const code = normalizeCode(input);
  if (/^\d{6}$/.test(code)) {
    const step = verifyTotp(decrypt(row.otp_secret), code, row.last_otp_step ?? -1);
    if (step === null) return false;
    // 同時に同じコードが使われても片方だけが成功するよう、更新の可否で判定する
    return run("UPDATE users SET last_otp_step = ? WHERE id = ? AND (last_otp_step IS NULL OR last_otp_step < ?)", step, id, step).changes === 1;
  }

  const digest = digestCode(code);
  const codes = JSON.parse(row.otp_backup_codes) as string[];
  if (!codes.includes(digest)) return false;
  return (
    run(
      "UPDATE users SET otp_backup_codes = ? WHERE id = ? AND otp_backup_codes = ?",
      JSON.stringify(codes.filter((c) => c !== digest)),
      id,
      row.otp_backup_codes,
    ).changes === 1
  );
}
