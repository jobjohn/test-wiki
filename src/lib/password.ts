import { randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";

const N = 16384;
const R = 8;
const P = 1;
const KEY_LENGTH = 32;

function scryptAsync(password: string, salt: Buffer, keylen: number, options: { N: number; r: number; p: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, options, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

function formatHash(salt: Buffer, hash: Buffer): string {
  return ["scrypt", N, R, P, salt.toString("base64"), hash.toString("base64")].join("$");
}

function parseStored(stored: string): { salt: Buffer; expected: Buffer; params: { N: number; r: number; p: number } } | null {
  const [scheme, n, r, p, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return null;
  const params = { N: Number(n), r: Number(r), p: Number(p) };
  if (!Number.isFinite(params.N) || !Number.isFinite(params.r) || !Number.isFinite(params.p)) return null;
  return { salt: Buffer.from(salt, "base64"), expected: Buffer.from(hash, "base64"), params };
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, KEY_LENGTH, { N, r: R, p: P });
  return formatHash(salt, hash);
}

/** イベントループを止めない非同期版のパスワードハッシュ化 */
export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, KEY_LENGTH, { N, r: R, p: P });
  return formatHash(salt, hash);
}

export function verifyPassword(password: string, stored: string): boolean {
  const parsed = parseStored(stored);
  if (!parsed) return false;
  const actual = scryptSync(password, parsed.salt, parsed.expected.length, parsed.params);
  return timingSafeEqual(actual, parsed.expected);
}

/** イベントループを止めない非同期版のパスワード照合 */
export async function verifyPasswordAsync(password: string, stored: string): Promise<boolean> {
  const parsed = parseStored(stored);
  if (!parsed) return false;
  const actual = await scryptAsync(password, parsed.salt, parsed.expected.length, parsed.params);
  return timingSafeEqual(actual, parsed.expected);
}

// 存在しないユーザーでも同じ時間がかかるようにするためのダミー（初回利用時に生成）
let dummyHash: string | null = null;
const getDummyHash = () => (dummyHash ??= hashPassword("dummy-password-for-timing"));

export function verifyDummyPassword(password: string): false {
  verifyPassword(password, getDummyHash());
  return false;
}

export async function verifyDummyPasswordAsync(password: string): Promise<false> {
  await verifyPasswordAsync(password, getDummyHash());
  return false;
}
